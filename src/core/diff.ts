import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { resolveBinary, runText } from './proc';
import type { FileDiff } from './types';

const MAX_DIFF_BYTES = 200_000;
const MAX_FILES_PER_TURN = 15;
const MAX_NON_GIT_FILES = 500;
const MAX_NON_GIT_BYTES = 100_000;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'dist-test', 'build', '.next', 'out']);

export interface TurnBaseline {
  cwd: string;
  git?: {
    bin: string;
    root: string;
    headOid?: string;
    /** Snapshot of files that were already dirty/untracked before this turn began. */
    beforeDirty: Map<string, string | null | undefined>;
  };
  /** Fallback snapshot when `cwd` is not inside a git repository. */
  nonGit?: Map<string, string>;
}

function normalizeSlash(p: string): string {
  return p.replace(/\\/g, '/');
}

function normalizeText(buf: Buffer, maxBytes = MAX_DIFF_BYTES): string | undefined {
  if (buf.length > maxBytes || buf.includes(0)) return undefined;
  return buf.toString('utf8').replace(/\r\n/g, '\n');
}

function readTextFile(absPath: string, maxBytes = MAX_DIFF_BYTES): string | null | undefined {
  try {
    const st = statSync(absPath);
    if (!st.isFile() || st.size > maxBytes) return undefined;
    return normalizeText(readFileSync(absPath), maxBytes);
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
    return undefined;
  }
}

function toRelInside(root: string, candidate: string): string | undefined {
  const abs = isAbsolute(candidate) ? resolve(candidate) : resolve(root, candidate);
  const rel = relative(root, abs);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return undefined;
  return normalizeSlash(rel);
}

/**
 * Parses `git status --porcelain=v1 -z -uall` output into normalized repo-relative paths.
 * Handles rename/copy entries (`R`/`C`), which consume two NUL-terminated tokens.
 */
function parsePorcelainZ(raw: string): string[] {
  const tokens = raw.split('\0');
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.length < 4) continue;
    const x = tok[0];
    const y = tok[1];
    const path = tok.slice(3);
    if (path) out.push(normalizeSlash(path));
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      const oldPath = tokens[++i];
      if (oldPath) out.push(normalizeSlash(oldPath));
    }
  }
  return out;
}

/** Runs `git` and captures raw stdout buffer without `shell: true`. */
function runGitBuffer(bin: string, args: string[], cwd: string, timeoutMs = 10_000): Promise<Buffer | undefined> {
  return new Promise((done) => {
    let settled = false;
    const chunks: Buffer[] = [];
    let total = 0;
    const child = spawn(bin, args, { cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const finish = (buf: Buffer | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done(buf);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(undefined);
    }, timeoutMs);
    child.stdout.on('data', (d: Buffer) => {
      total += d.length;
      if (total > MAX_DIFF_BYTES) {
        child.kill();
        finish(undefined);
        return;
      }
      chunks.push(d);
    });
    child.on('error', () => finish(undefined));
    child.on('close', (code) => finish(code === 0 ? Buffer.concat(chunks) : undefined));
  });
}

function walkFiles(root: string, maxFiles = MAX_NON_GIT_FILES, maxBytes = MAX_NON_GIT_BYTES): Map<string, string> {
  const out = new Map<string, string>();
  const visit = (dir: string) => {
    if (out.size >= maxFiles) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.size >= maxFiles) return;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) visit(join(dir, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      const abs = join(dir, entry.name);
      const text = readTextFile(abs, maxBytes);
      if (typeof text === 'string') {
        const rel = normalizeSlash(relative(root, abs));
        out.set(rel, text);
      }
    }
  };
  visit(root);
  return out;
}

function splitLines(s: string): string[] {
  const trimmed = s.endsWith('\n') ? s.slice(0, -1) : s;
  return trimmed === '' ? [] : trimmed.split('\n');
}

/** Counts added and removed lines between two normalized texts using trimmed LCS. */
export function countDiffLines(before: string, after: string): { added: number; removed: number } {
  const x = splitLines(before);
  const y = splitLines(after);
  let p = 0;
  let e = 0;
  while (p < x.length && p < y.length && x[p] === y[p]) p++;
  while (e < x.length - p && e < y.length - p && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const A = x.slice(p, x.length - e);
  const B = y.slice(p, y.length - e);
  const n = A.length;
  const m = B.length;
  if (n === 0 || m === 0 || n * m > 2.5e6) {
    return { removed: n, added: m };
  }
  const w = m + 1;
  const L = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      L[i * w + j] = A[i] === B[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    }
  }
  const common = L[0];
  return { removed: n - common, added: m - common };
}

/**
 * Captures the workspace state right before an agent turn runs so post-turn diffs
 * show only edits made during that turn and never leak pre-existing dirty changes.
 */
export async function captureTurnBaseline(cwd: string): Promise<TurnBaseline> {
  const git = await resolveBinary('git');
  if (git) {
    try {
      const top = (await runText(git, ['-C', cwd, 'rev-parse', '--show-toplevel'], 10_000)).trim();
      if (top) {
        const root = resolve(top);
        const headOid = await runText(git, ['-C', root, 'rev-parse', 'HEAD'], 10_000)
          .then((s) => s.trim() || undefined)
          .catch(() => undefined);
        const statusBuf = await runGitBuffer(git, ['-C', root, 'status', '--porcelain=v1', '-z', '-uall'], root);
        const beforeDirty = new Map<string, string | null | undefined>();
        if (statusBuf) {
          for (const rel of parsePorcelainZ(statusBuf.toString('utf8'))) {
            if (!beforeDirty.has(rel)) {
              beforeDirty.set(rel, readTextFile(join(root, rel)));
            }
          }
        }
        return { cwd, git: { bin: git, root, headOid, beforeDirty } };
      }
    } catch {
      // Not a git repository; fall back to bounded directory snapshot.
    }
  }
  return { cwd, nonGit: walkFiles(cwd) };
}

/**
 * Collects line-level diffs for files actually changed since `baseline` was captured.
 */
export async function collectTurnDiffs(baseline: TurnBaseline, extraPaths: string[] = []): Promise<FileDiff[]> {
  if (baseline.git) {
    const { bin, root, headOid, beforeDirty } = baseline.git;
    const candidates = new Set<string>(beforeDirty.keys());

    const statusBuf = await runGitBuffer(bin, ['-C', root, 'status', '--porcelain=v1', '-z', '-uall'], root);
    if (statusBuf) {
      for (const rel of parsePorcelainZ(statusBuf.toString('utf8'))) candidates.add(rel);
    }

    if (headOid) {
      const curHead = await runText(bin, ['-C', root, 'rev-parse', 'HEAD'], 10_000)
        .then((s) => s.trim() || undefined)
        .catch(() => undefined);
      if (curHead && curHead !== headOid) {
        const changedBuf = await runGitBuffer(bin, ['-C', root, 'diff', '--name-only', '-z', `${headOid}..${curHead}`], root);
        if (changedBuf) {
          for (const tok of changedBuf.toString('utf8').split('\0')) {
            if (tok) candidates.add(normalizeSlash(tok));
          }
        }
      }
    }

    for (const raw of extraPaths) {
      const rel = toRelInside(root, raw);
      if (rel) candidates.add(rel);
    }

    const diffs: FileDiff[] = [];
    for (const rel of [...candidates].sort()) {
      if (diffs.length >= MAX_FILES_PER_TURN) break;
      let before: string;
      if (beforeDirty.has(rel)) {
        const snap = beforeDirty.get(rel);
        if (snap === undefined) continue;
        before = snap ?? '';
      } else if (headOid) {
        const buf = await runGitBuffer(bin, ['-C', root, 'show', `${headOid}:${rel}`], root);
        if (buf === undefined) before = '';
        else {
          const text = normalizeText(buf);
          if (text === undefined) continue;
          before = text;
        }
      } else {
        before = '';
      }

      const afterSnap = readTextFile(join(root, rel));
      if (afterSnap === undefined) continue;
      const after = afterSnap ?? '';
      if (before === after) continue;

      const { added, removed } = countDiffLines(before, after);
      diffs.push({ path: rel, before, after, added, removed });
    }
    return diffs;
  }

  const prev = baseline.nonGit ?? new Map<string, string>();
  const curr = walkFiles(baseline.cwd);
  const candidates = new Set<string>([...prev.keys(), ...curr.keys()]);
  for (const raw of extraPaths) {
    const rel = toRelInside(baseline.cwd, raw);
    if (rel) candidates.add(rel);
  }

  const diffs: FileDiff[] = [];
  for (const rel of [...candidates].sort()) {
    if (diffs.length >= MAX_FILES_PER_TURN) break;
    const before = prev.get(rel) ?? '';
    const afterVal = curr.has(rel) ? curr.get(rel)! : readTextFile(join(baseline.cwd, rel), MAX_NON_GIT_BYTES);
    if (afterVal === undefined) continue;
    const after = afterVal ?? '';
    if (before === after) continue;
    const { added, removed } = countDiffLines(before, after);
    diffs.push({ path: rel, before, after, added, removed });
  }
  return diffs;
}
