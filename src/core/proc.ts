import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { access, constants, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { t } from '../i18n';
import { createInterface } from 'node:readline';

export interface Logger {
  info(msg: string): void;
  error(msg: string): void;
}

export const nullLogger: Logger = { info: () => {}, error: () => {} };

export interface JsonlRun {
  code: number | null;
  stderr: string;
  aborted: boolean;
}

export interface SpawnSpec {
  cmd: string;
  args: string[];
}

const SAFE_CMD_ARG = /^[\w./:@=+,-]*$/;
const MAX_SHIM_BYTES = 64 * 1024;

/** Windows executable extensions in search order (`.exe` prioritized over `.cmd`/`.bat`). */
export function windowsExts(pathext = process.env.PATHEXT): string[] {
  const raw = (pathext || '.EXE;.CMD;.BAT;.COM')
    .split(';')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .map((e) => (e.startsWith('.') ? e : `.${e}`));
  const unique = [...new Set(raw)];
  if (!unique.includes('.exe')) return unique;
  return ['.exe', ...unique.filter((e) => e !== '.exe')];
}

function splitCmdTokens(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/"([^"]*)"|(\S+)/g)) {
    out.push(m[1] ?? m[2]);
  }
  return out;
}

function findNodeBinary(dir: string): string {
  const localNode = join(dir, 'node.exe');
  if (existsSync(localNode)) return localNode;
  if (basename(process.execPath).toLowerCase() === 'node.exe') return process.execPath;
  for (const d of (process.env.PATH ?? '').split(delimiter)) {
    if (!d) continue;
    const candidate = join(d, 'node.exe');
    if (existsSync(candidate)) return candidate;
  }
  return 'node';
}

function expandDp0(token: string, dir: string): string {
  return token.replace(/%~?dp0%?[\\/]?/gi, `${dir}\\`);
}

/**
 * Unwraps standard npm/pnpm/yarn `.cmd`/`.bat` shims so we can spawn `node.exe` or the target `.exe`
 * directly without `cmd.exe` (immune to shell injection and cmd.exe's 8,191-char limit).
 */
export function resolveCmdShim(cmdPath: string): SpawnSpec | undefined {
  let content: string;
  try {
    content = readFileSync(cmdPath, 'utf8').slice(0, MAX_SHIM_BYTES);
  } catch {
    return undefined;
  }
  const dir = dirname(cmdPath);
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !/%\*/.test(line)) continue;

    // npm/pnpm node shim, possibly chained after `endLocal & ... &`.
    const nodeMatch = /(?:^|[&|]\s*)(?:"%_prog%"|"%~?dp0%?[\\/]?node\.exe"|node(?:\.exe)?)\s+(.*?)\s+%\*\s*$/i.exec(line);
    if (nodeMatch) {
      const tokens = splitCmdTokens(nodeMatch[1]);
      const scriptIdx = tokens.findIndex((tok) => /\.(?:js|cjs|mjs)$/i.test(tok));
      if (scriptIdx >= 0) {
        const expanded = expandDp0(tokens[scriptIdx], dir);
        const scriptPath = isAbsolute(expanded) ? expanded : resolve(dir, expanded);
        if (existsSync(scriptPath)) {
          const outArgs = tokens.map((tok, i) => (i === scriptIdx ? scriptPath : expandDp0(tok, dir)));
          return { cmd: findNodeBinary(dir), args: outArgs };
        }
      }
    }

    // Direct .exe wrapper shim (e.g. `"%~dp0\tool.exe" --flag %*`).
    const exeMatch = /^(?:"((?:%~?dp0%?)[\\/]?[^"]+\.exe)"|((?:%~?dp0%?)[\\/]?[^\s"]+\.exe))(?:\s+(.*?))?\s+%\*\s*$/i.exec(line);
    if (exeMatch) {
      const exeToken = exeMatch[1] ?? exeMatch[2];
      const exePath = resolve(dir, expandDp0(exeToken, dir));
      if (existsSync(exePath)) {
        const staticArgs = exeMatch[3] ? splitCmdTokens(exeMatch[3]).map((tok) => expandDp0(tok, dir)) : [];
        return { cmd: exePath, args: staticArgs };
      }
    }
  }
  return undefined;
}

/**
 * Prepares a command + args for `spawn(..., { shell: false })`.
 * Never enables `shell: true`: on Windows `.cmd`/`.bat` shims are unwrapped to direct executables,
 * and unwrappable batch scripts only accept strictly safe flag arguments.
 */
export function prepareSpawn(cmd: string, args: string[], platform = process.platform): SpawnSpec {
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(cmd)) return { cmd, args };
  const shim = resolveCmdShim(cmd);
  if (shim) return { cmd: shim.cmd, args: [...shim.args, ...args] };
  for (const a of args) {
    if (!SAFE_CMD_ARG.test(a)) {
      throw new Error(`Refusing to pass unsafe arguments to batch wrapper "${cmd}" (no direct executable or Node script found)`);
    }
  }
  return { cmd: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', cmd, ...args] };
}

/** Kills a spawned process and its descendants. */
export function killProcessTree(pid: number, sig: NodeJS.Signals = 'SIGTERM', onFallback?: () => void): void {
  if (process.platform === 'win32') {
    let fellBack = false;
    const fallback = () => {
      if (fellBack) return;
      fellBack = true;
      if (onFallback) onFallback();
      else {
        try {
          process.kill(pid, sig);
        } catch {
          /* already gone */
        }
      }
    };
    try {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      killer.on('error', fallback);
      killer.on('close', (code) => {
        if (code !== 0) fallback();
      });
      killer.unref?.();
    } catch {
      fallback();
    }
    return;
  }
  try {
    process.kill(-pid, sig);
  } catch {
    /* already gone */
  }
}

/**
 * Spawns a CLI, feeds `stdin`, and calls `onLine` for every stdout line.
 * Aborting kills the whole process tree so tool subprocesses die too.
 */
export function runJsonl(
  cmd: string,
  args: string[],
  /** `holdStdin`: write stdin but keep it open (servers that quit on EOF); end the run via `signal`. */
  opts: { cwd: string; stdin?: string; holdStdin?: boolean; signal: AbortSignal; env?: NodeJS.ProcessEnv; log?: Logger },
  onLine: (line: string) => void,
): Promise<JsonlRun> {
  const log = opts.log ?? nullLogger;
  log.info(`$ ${cmd} ${args.map(quoteForLog).join(' ')}  (cwd: ${opts.cwd})`);

  return new Promise((resolveRun) => {
    if (opts.signal.aborted) return resolveRun({ code: null, stderr: '', aborted: true });

    let spec: SpawnSpec;
    try {
      spec = prepareSpawn(cmd, args);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error(msg);
      return resolveRun({ code: null, stderr: msg, aborted: false });
    }

    const child = spawn(spec.cmd, spec.args, {
      cwd: opts.cwd,
      env: { ...process.env, ...opts.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });

    let stderr = '';
    let aborted = false;
    let settled = false;

    const kill = (sig: NodeJS.Signals) => {
      if (child.exitCode !== null || child.pid === undefined) return;
      killProcessTree(child.pid, sig, () => {
        try {
          child.kill(sig);
        } catch {
          /* already gone */
        }
      });
    };
    const onAbort = () => {
      aborted = true;
      kill('SIGTERM');
      if (process.platform !== 'win32') setTimeout(() => kill('SIGKILL'), 3000).unref();
    };
    opts.signal.addEventListener('abort', onAbort, { once: true });

    const rl = createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      try {
        onLine(line);
      } catch (e) {
        log.error(`line handler failed: ${String(e)}`);
      }
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
      if (stderr.length > 20_000) stderr = stderr.slice(-20_000);
    });

    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      opts.signal.removeEventListener('abort', onAbort);
      rl.close();
      if (stderr.trim()) log.info(`[stderr] ${stderr.trim().slice(-2000)}`);
      resolveRun({ code, stderr, aborted });
    };
    child.on('error', (err: NodeJS.ErrnoException) => {
      // spawn reports a missing cwd as ENOENT of the binary, which sends people hunting the wrong problem.
      const missingCwd = err.code === 'ENOENT' && !existsSync(opts.cwd);
      stderr += `\n${missingCwd ? t().cli.missingCwd(opts.cwd) : err.message}`;
      finish(null);
    });
    child.on('close', (code) => finish(code));

    child.stdin.on('error', () => {});
    if (opts.holdStdin) child.stdin.write(opts.stdin ?? '');
    else child.stdin.end(opts.stdin ?? '');
  });
}

/** Runs a command and returns trimmed stdout (`--version` checks, quota queries). */
export async function runText(cmd: string, args: string[], timeoutMs = 10_000): Promise<string> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  let out = '';
  try {
    const res = await runJsonl(cmd, args, { cwd: homedir(), signal: ac.signal }, (l) => (out += l + '\n'));
    if (res.code !== 0) throw new Error(res.stderr.trim() || `exit code ${res.code}`);
    return out.trim();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves a binary name to an absolute path. Editors launched from the desktop
 * often miss shell PATH entries like ~/.local/bin, so common dirs are checked too.
 */
export async function resolveBinary(nameOrPath: string): Promise<string | undefined> {
  const win = process.platform === 'win32';
  const exts = win ? windowsExts() : [];
  const hasPathSep = isAbsolute(nameOrPath) || /[\\/]/.test(nameOrPath);
  if (hasPathSep) {
    if (win) {
      const lower = nameOrPath.toLowerCase();
      if (!exts.some((e) => lower.endsWith(e))) {
        // Check PATHEXT (.exe, .cmd, .bat...) BEFORE extensionless POSIX shims side-by-side in npm bin.
        for (const ext of exts) {
          const candidate = `${nameOrPath}${ext}`;
          if (await isExecutable(candidate)) return candidate;
        }
      }
    }
    return (await isExecutable(nameOrPath)) ? nameOrPath : undefined;
  }

  const home = homedir();
  const rawDirs: (string | undefined)[] = [
    ...(process.env.PATH ?? '').split(delimiter),
    join(home, '.local', 'bin'),
    join(home, 'bin'),
    join(home, '.npm-global', 'bin'),
    join(home, '.bun', 'bin'),
    join(home, '.cargo', 'bin'),
  ];
  if (win) {
    rawDirs.push(
      process.env.APPDATA ? join(process.env.APPDATA, 'npm') : undefined,
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity', 'bin') : undefined,
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity IDE', 'bin') : undefined,
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links') : undefined,
      join(home, '.claude', 'local'),
      join(home, '.codex', 'bin'),
    );
  } else {
    rawDirs.push('/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', process.env.NVM_BIN);
  }
  const dirs = [...new Set(rawDirs.filter((d): d is string => !!d))];
  const hasExplicitExt = /\.[^.\\/]+$/.test(nameOrPath);

  for (const dir of dirs) {
    if (win) {
      if (hasExplicitExt) {
        const direct = join(dir, nameOrPath);
        if (await isExecutable(direct)) return direct;
      } else {
        // Check PATHEXT (.exe, .cmd, .bat...) BEFORE extensionless POSIX shims side-by-side in npm bin.
        for (const ext of exts) {
          const candidate = join(dir, `${nameOrPath}${ext}`);
          if (await isExecutable(candidate)) return candidate;
        }
        const direct = join(dir, nameOrPath);
        if (await isExecutable(direct)) return direct;
      }
    } else {
      const candidate = join(dir, nameOrPath);
      if (await isExecutable(candidate)) return candidate;
    }
  }
  return undefined;
}

async function isExecutable(p: string, platform = process.platform): Promise<boolean> {
  try {
    const s = await stat(p);
    if (!s.isFile()) return false;
    if (platform !== 'win32') await access(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function quoteForLog(a: string): string {
  const short = a.length > 160 ? `${a.slice(0, 160)}…(${a.length} chars)` : a;
  return /[\s"'$`\\]/.test(short) ? JSON.stringify(short) : short;
}

export function tryParseJson(line: string): any {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

export function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
