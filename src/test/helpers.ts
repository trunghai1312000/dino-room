import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const IS_WIN = process.platform === 'win32';
const FIXTURES_DIR = resolve(__dirname, '../src/test/fixtures');

// Quota queries (`-p /usage`, `codex app-server`) get no answer from the stand-ins below,
// and don't count as runs.
const SKIP_QUOTA = 'case "$1 $2" in "-p /usage" | app-server*) exit 0 ;; esac';
const VERSION = 'if [ "$1" = "--version" ]; then echo "0.0.0-fake"; exit 0; fi';
/** Replays "$f"; a fixture "x.jsonl" may come with "x.stderr" (printed to stderr) and "x.exit" (the exit code). */
const REPLAY = 'cat "$f"; s="${f%.jsonl}"; [ -f "$s.stderr" ] && cat "$s.stderr" >&2; [ -f "$s.exit" ] && exit "$(cat "$s.exit")"; exit 0';

function writeWinShim(dir: string, scriptBody: string): string {
  const js = join(dir, 'cli.js');
  const cmd = join(dir, 'cli.cmd');
  writeFileSync(js, scriptBody, 'utf8');
  writeFileSync(cmd, '@echo off\r\nnode "%~dp0\\cli.js" %*\r\n', 'utf8');
  return cmd;
}

function replayJsSnippet(): string {
  return [
    'const replay = (fixture, replacePair) => {',
    '  const full = path.join(FIXTURES, fixture);',
    '  let content = fs.readFileSync(full, "utf8");',
    '  if (replacePair) content = content.split(replacePair[0]).join(replacePair[1]);',
    '  process.stdout.write(content);',
    '  const stem = full.replace(/\\.jsonl$/, "");',
    '  if (fs.existsSync(stem + ".stderr")) process.stderr.write(fs.readFileSync(stem + ".stderr"));',
    '  if (fs.existsSync(stem + ".exit")) process.exit(Number(fs.readFileSync(stem + ".exit", "utf8").trim()) || 0);',
    '  process.exit(0);',
    '};',
  ].join('\n');
}

/** A stand-in CLI that ignores its arguments and replays a recorded stream from fixtures/. */
export function fakeCli(fixture: string, opts?: { replace?: [string, string] }): string {
  const dir = mkdtempSync(join(tmpdir(), 'dinoroom-fake-'));
  if (IS_WIN) {
    return writeWinShim(
      dir,
      [
        'const fs = require("node:fs");',
        'const path = require("node:path");',
        `const FIXTURES = ${JSON.stringify(FIXTURES_DIR)};`,
        'const args = process.argv.slice(2);',
        'if (args[0] === "--version") { console.log("0.0.0-fake"); process.exit(0); }',
        'if ((args[0] === "-p" && args[1] === "/usage") || (args[0] && args[0].startsWith("app-server"))) process.exit(0);',
        replayJsSnippet(),
        'process.stdin.resume();',
        `process.stdin.on("end", () => replay(${JSON.stringify(fixture)}, ${JSON.stringify(opts?.replace ?? null)}));`,
        '',
      ].join('\n'),
    );
  }
  const bin = join(dir, 'cli');
  const full = resolve(FIXTURES_DIR, fixture);
  if (opts?.replace) {
    const [from, to] = opts.replace;
    const nodeReplay = `node -e 'const fs=require("fs");let c=fs.readFileSync(process.argv[1],"utf8");process.stdout.write(c.split(process.argv[2]).join(process.argv[3]));' "$f" ${JSON.stringify(from)} ${JSON.stringify(to)}`;
    writeFileSync(
      bin,
      `#!/bin/sh\n${VERSION}\n${SKIP_QUOTA}\ncat > /dev/null\nf="${full}"\n${nodeReplay}\ns="\${f%.jsonl}"\n[ -f "$s.stderr" ] && cat "$s.stderr" >&2\n[ -f "$s.exit" ] && exit "$(cat "$s.exit")"\nexit 0\n`,
    );
  } else {
    writeFileSync(bin, `#!/bin/sh\n${VERSION}\n${SKIP_QUOTA}\ncat > /dev/null\nf="${full}"\n${REPLAY}\n`);
  }
  chmodSync(bin, 0o755);
  return bin;
}

/** A stand-in CLI that answers anything, quota queries included, with a recorded reply (stdin unread). */
export function fakeReplyCli(fixture: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'dinoroom-fake-'));
  if (IS_WIN) {
    return writeWinShim(
      dir,
      [
        'const fs = require("node:fs");',
        'const path = require("node:path");',
        `process.stdout.write(fs.readFileSync(${JSON.stringify(resolve(FIXTURES_DIR, fixture))}));`,
        '',
      ].join('\n'),
    );
  }
  const bin = join(dir, 'cli');
  writeFileSync(bin, `#!/bin/sh\ncat "${resolve(FIXTURES_DIR, fixture)}"\n`);
  chmodSync(bin, 0o755);
  return bin;
}

/** Like fakeCli, but each run replays the next fixture (the last one repeats). `--version` doesn't count. */
export function fakeCliSeq(fixtures: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'dinoroom-fake-'));
  if (IS_WIN) {
    return writeWinShim(
      dir,
      [
        'const fs = require("node:fs");',
        'const path = require("node:path");',
        `const FIXTURES = ${JSON.stringify(FIXTURES_DIR)};`,
        `const COUNT_FILE = ${JSON.stringify(join(dir, 'count'))};`,
        `const LIST = ${JSON.stringify(fixtures)};`,
        'const args = process.argv.slice(2);',
        'if (args[0] === "--version") { console.log("0.0.0-fake"); process.exit(0); }',
        'if ((args[0] === "-p" && args[1] === "/usage") || (args[0] && args[0].startsWith("app-server"))) process.exit(0);',
        replayJsSnippet(),
        'process.stdin.resume();',
        'process.stdin.on("end", () => {',
        '  let n = 0;',
        '  try { n = Number(fs.readFileSync(COUNT_FILE, "utf8").trim()) || 0; } catch {}',
        '  fs.writeFileSync(COUNT_FILE, String(n + 1));',
        '  replay(LIST[Math.min(n, LIST.length - 1)], null);',
        '});',
        '',
      ].join('\n'),
    );
  }
  const bin = join(dir, 'cli');
  const cases = fixtures.map((f, i) => `  ${i === fixtures.length - 1 ? '*' : i}) f="${resolve(FIXTURES_DIR, f)}" ;;`).join('\n');
  writeFileSync(
    bin,
    [
      '#!/bin/sh',
      VERSION,
      SKIP_QUOTA,
      'cat > /dev/null',
      `n=$(cat "${dir}/count" 2>/dev/null || echo 0)`,
      `echo $((n + 1)) > "${dir}/count"`,
      'case $n in',
      cases,
      'esac',
      REPLAY,
      '',
    ].join('\n'),
  );
  chmodSync(bin, 0o755);
  return bin;
}
