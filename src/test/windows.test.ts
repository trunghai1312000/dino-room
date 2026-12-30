import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { READONLY_COMMANDS, READONLY_TOOLS, buildClaudeInput } from '../core/agents/claude';
import { buildCodexImageArgs } from '../core/agents/codex';
import { WIN32_MAX_ARGV_CHARS, buildAgyInvocation, collectAgyImageDirs, parseAgyModels, resolveAgyModel, shouldPassAgyEffort } from '../core/agents/gemini';
import { captureTurnBaseline, collectTurnDiffs } from '../core/diff';
import { parseMentions } from '../core/orchestrator';
import { prepareSpawn, resolveBinary, resolveCmdShim, runJsonl, windowsExts } from '../core/proc';
import { applyUserTitle, defaultSystemPromptTemplate, prompts, renderTeamBrief } from '../core/prompts';
import { Router, heuristicAssessment, type RouterConfig } from '../core/router';
import { EFFORT_PREF_OPTIONS, type AgentView, type ChatMessage, type ImageAttachment, type ViewState } from '../core/types';
import { DEFAULT_PREFS } from '../host/controller';
import { ConversationStore, MAX_IMAGES_PER_MESSAGE, MAX_IMAGE_BYTES } from '../host/store';
import { TELEGRAM_FEATURE } from '../host/telegram/feature';
import { locale, resolveLocale, setLocale, t } from '../i18n';
import { Composer } from '../webview/components/Composer';
import { MessageView } from '../webview/components/MessageView';
import { PromptEditor } from '../webview/components/PromptEditor';
import { deriveStatusStrip } from '../webview/components/StatusStrip';
import { clampPopupLeft, compactQuota, limitLevel } from '../webview/util';
import { activate } from '../extension';
import * as vscode from './vscode-mock';

const IS_WIN = process.platform === 'win32';

function makeTemp(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

test('windowsExts: puts .exe first and deduplicates PATHEXT', () => {
  assert.deepEqual(windowsExts('.COM;.CMD;.EXE;.BAT;.cmd'), ['.exe', '.com', '.cmd', '.bat']);
  assert.deepEqual(windowsExts(''), ['.exe', '.cmd', '.bat', '.com']);
});

test('resolveBinary: Windows PATHEXT precedence, extensionless npm shims, and ignoring directories', { skip: !IS_WIN }, async () => {
  const dir = makeTemp('dinoroom-bin-');
  const origPath = process.env.PATH;
  const origPathExt = process.env.PATHEXT;
  try {
    process.env.PATH = `${dir}${delimiter}${origPath ?? ''}`;
    process.env.PATHEXT = '.COM;.CMD;.EXE;.BAT';

    // Directory with matching name must be ignored.
    mkdirSync(join(dir, 'dircli'));
    assert.equal(await resolveBinary('dircli'), undefined);

    // npm installs extensionless POSIX shim alongside `.cmd`: `.cmd` must win.
    writeFileSync(join(dir, 'shimcli'), '#!/bin/sh\necho posix\n');
    writeFileSync(join(dir, 'shimcli.cmd'), '@echo off\r\necho win\r\n');
    assert.equal(await resolveBinary('shimcli'), join(dir, 'shimcli.cmd'));

    // Explicit path without extension also resolves to `.cmd`.
    assert.equal(await resolveBinary(join(dir, 'shimcli')), join(dir, 'shimcli.cmd'));

    // `.exe` must win over `.cmd` even when `.CMD` appeared earlier in PATHEXT.
    writeFileSync(join(dir, 'bothcli.cmd'), '@echo off\r\necho cmd\r\n');
    writeFileSync(join(dir, 'bothcli.exe'), '');
    assert.equal(await resolveBinary('bothcli'), join(dir, 'bothcli.exe'));
  } finally {
    process.env.PATH = origPath;
    process.env.PATHEXT = origPathExt;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('spawn/runJsonl: passes shell metacharacters verbatim to .exe without shell interpretation', { skip: !IS_WIN }, async () => {
  const dir = makeTemp('dinoroom-exec-');
  const marker = join(dir, 'pwned.txt');
  const payload = `a & echo PWNED > "${marker}" | %OS% "q"\nline2`;
  try {
    let stdout = '';
    const res = await runJsonl(
      process.execPath,
      ['-e', 'console.log(JSON.stringify(process.argv.slice(1)))', payload],
      { cwd: dir, signal: new AbortController().signal },
      (line) => (stdout += line),
    );
    assert.equal(res.code, 0, res.stderr);
    assert.equal(existsSync(marker), false, 'shell metacharacters must not execute');
    assert.deepEqual(JSON.parse(stdout), [payload]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prepareSpawn/runJsonl: unwraps npm .cmd shim to node.exe and blocks shell injection', { skip: !IS_WIN }, async () => {
  const dir = makeTemp('dinoroom-shim-');
  const pkgBin = join(dir, 'node_modules', 'fake-cli', 'bin');
  mkdirSync(pkgBin, { recursive: true });
  const jsFile = join(pkgBin, 'cli.js');
  writeFileSync(jsFile, 'console.log(JSON.stringify(process.argv.slice(2)));\n');

  const cmdFile = join(dir, 'fake-cli.cmd');
  writeFileSync(
    cmdFile,
    [
      '@ECHO off',
      'GOTO start',
      ':find_dp0',
      'SET dp0=%~dp0',
      'EXIT /b',
      ':start',
      'SETLOCAL',
      'CALL :find_dp0',
      'IF EXIST "%dp0%\\node.exe" (SET "_prog=%dp0%\\node.exe") ELSE (SET "_prog=node")',
      'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\fake-cli\\bin\\cli.js" %*',
      '',
    ].join('\r\n'),
  );

  const marker = join(dir, 'shim-pwned.txt');
  const payload = `hello & echo PWNED > "${marker}" | %USERNAME%\nnext`;
  try {
    const shim = resolveCmdShim(cmdFile);
    assert.ok(shim, 'should detect npm node shim');
    assert.equal(shim.args[0].toLowerCase(), jsFile.toLowerCase());

    const spec = prepareSpawn(cmdFile, [payload], 'win32');
    assert.equal(spec.cmd, process.execPath);
    assert.deepEqual(spec.args, [jsFile, payload]);

    let stdout = '';
    const res = await runJsonl(cmdFile, [payload], { cwd: dir, signal: new AbortController().signal }, (line) => (stdout += line));
    assert.equal(res.code, 0, res.stderr);
    assert.equal(existsSync(marker), false, 'metacharacters must not execute through cmd.exe');
    assert.deepEqual(JSON.parse(stdout), [payload]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prepareSpawn/runJsonl: unwrappable .bat refuses unsafe args and allows simple flags', { skip: !IS_WIN }, async () => {
  const dir = makeTemp('dinoroom-bat-');
  const batFile = join(dir, 'generic.bat');
  const marker = join(dir, 'bat-pwned.txt');
  writeFileSync(batFile, '@echo off\r\necho %*\r\n');
  try {
    const unsafe = await runJsonl(
      batFile,
      [`--flag & echo PWNED > "${marker}"`],
      { cwd: dir, signal: new AbortController().signal },
      () => {},
    );
    assert.equal(unsafe.code, null);
    assert.match(unsafe.stderr, /Refusing to pass unsafe arguments/);
    assert.equal(existsSync(marker), false);

    let stdout = '';
    const safe = await runJsonl(batFile, ['--version'], { cwd: dir, signal: new AbortController().signal }, (line) => (stdout += line));
    assert.equal(safe.code, 0, safe.stderr);
    assert.equal(stdout.trim(), '--version');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runJsonl: aborting kills parent and grandchild processes on Windows', { skip: !IS_WIN }, async () => {
  const dir = makeTemp('dinoroom-kill-');
  const childScript = join(dir, 'child.js');
  const parentScript = join(dir, 'parent.js');
  writeFileSync(childScript, 'setInterval(() => {}, 60_000);\n');
  writeFileSync(
    parentScript,
    [
      "const { spawn } = require('node:child_process');",
      `const child = spawn(process.execPath, [${JSON.stringify(childScript)}], { stdio: 'ignore' });`,
      'console.log(JSON.stringify({ childPid: child.pid }));',
      'setInterval(() => {}, 60_000);',
      '',
    ].join('\n'),
  );

  const ac = new AbortController();
  let childPid: number | undefined;
  try {
    const run = runJsonl(process.execPath, [parentScript], { cwd: dir, signal: ac.signal }, (line) => {
      const parsed = JSON.parse(line);
      if (typeof parsed.childPid === 'number') {
        childPid = parsed.childPid;
        ac.abort();
      }
    });
    const res = await run;
    assert.equal(res.aborted, true);
    assert.ok(childPid, 'grandchild PID should have been reported');

    const deadline = Date.now() + 5000;
    while (isAlive(childPid) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(isAlive(childPid), false, `grandchild process ${childPid} should be terminated`);
  } finally {
    if (childPid && isAlive(childPid)) {
      try {
        process.kill(childPid, 'SIGKILL');
      } catch {
        /* ignore */
      }
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAgyInvocation: moves long Windows prompts to stdin under CreateProcessW limit', () => {
  const flags = ['--output-format', 'stream-json', '--mode', 'plan'];
  const short = buildAgyInvocation('short prompt', flags, 'conv-1', 'win32');
  assert.equal(short.stdin, undefined);
  assert.deepEqual(short.args, ['-p', 'short prompt', ...flags, '--conversation', 'conv-1']);

  const longPrompt = 'x'.repeat(WIN32_MAX_ARGV_CHARS + 2000);
  const long = buildAgyInvocation(longPrompt, flags, 'conv-1', 'win32');
  assert.equal(long.stdin, longPrompt);
  const argvLen = long.args.reduce((n, a) => n + a.length + 3, 0);
  assert.ok(argvLen < 500, `argv should stay compact, got ${argvLen} chars`);
  assert.ok(long.args.includes('--conversation'));

  // Non-Windows keeps prompt in argv.
  const unix = buildAgyInvocation(longPrompt, flags, undefined, 'linux');
  assert.equal(unix.stdin, undefined);
  assert.equal(unix.args[1], longPrompt);
});

test('Dot 1 hardening: application scope on agent paths, no find in Claude read-only, safe defaults, no-workspace guard', async () => {
  const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8'));
  const props = pkg.contributes.configuration.properties;
  for (const key of ['dinoroom.agents.claude.path', 'dinoroom.agents.codex.path', 'dinoroom.agents.gemini.path']) {
    assert.equal(props[key].scope, 'application', `${key} must be application-scoped`);
  }

  assert.equal(READONLY_COMMANDS.includes('find'), false, 'find must be removed from Claude READONLY_COMMANDS');
  assert.equal(READONLY_TOOLS.includes('Bash(find:*)'), false, 'Bash(find:*) must not be allowed in Claude read-only');

  assert.equal(DEFAULT_PREFS.autonomy, 'readonly');
  assert.equal(DEFAULT_PREFS.autopilot, false);

  const dir = makeTemp('dinoroom-noworkspace-');
  const marker = join(dir, 'ran.txt');
  const script = join(dir, 'agent.js');
  const cmdFile = join(dir, 'agent.cmd');
  writeFileSync(
    script,
    [
      'const args = process.argv.slice(2);',
      "if (args.includes('--version')) { console.log('1.0.0'); process.exit(0); }",
      "if (args.includes('models') || args.includes('/usage')) { process.exit(0); }",
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran');`,
      '',
    ].join('\n'),
  );
  // Use standard npm shim format so resolveCmdShim unwraps it if it were ever invoked.
  writeFileSync(cmdFile, '@ECHO off\r\nnode "%~dp0\\agent.js" %*\r\n');

  const origWs = vscode.mock.workspaceDir;
  const origSettings = vscode.mock.settings;
  const origTrusted = vscode.mock.trusted;
  const context: any = {
    subscriptions: [],
    extensionUri: vscode.Uri.file(resolve(__dirname, '..')),
    globalStorageUri: vscode.Uri.file(join(dir, 'global')),
    storageUri: vscode.Uri.file(join(dir, 'workspace')),
    globalState: vscode.memento(),
    workspaceState: vscode.memento(),
    secrets: vscode.secretStorage(),
  };

  try {
    vscode.mock.workspaceDir = '';
    vscode.mock.trusted = true;
    vscode.mock.settings = {
      'dinoroom.agents.claude.path': cmdFile,
      'dinoroom.agents.codex.path': cmdFile,
      'dinoroom.agents.gemini.path': cmdFile,
      'dinoroom.routing.classifier': 'heuristic',
    };
    activate(context);
    const webview = vscode.fakeWebview();
    vscode.mock.viewProviders.get('dinoroom.chat').resolveWebviewView({ webview, onDidDispose: () => {} });
    const last = () => webview.posted.filter((m) => m.type === 'state').at(-1)?.state as ViewState | undefined;

    webview.send({ type: 'ready' });
    await new Promise((r) => setTimeout(r, 150));
    webview.send({ type: 'send', text: 'do something', prefs: { mode: 'auto', profile: 'balanced', autonomy: 'auto', autopilot: false } });
    await new Promise((r) => setTimeout(r, 200));

    assert.equal(last()?.workspace, undefined);
    assert.equal(last()?.running, false);
    assert.equal(last()?.conversation.messages.length, 0);
    assert.equal(existsSync(marker), false, 'agent must never run when no workspace is open');
  } finally {
    for (const d of context.subscriptions) d.dispose?.();
    vscode.mock.workspaceDir = origWs;
    vscode.mock.settings = origSettings;
    vscode.mock.trusted = origTrusted;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Dot 1.5 branding: DinoRoom metadata, 128x128 PNG icon, verbatim SVG, preserved LICENSE and internal IDs', () => {
  const root = resolve(__dirname, '..');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'dinoroom');
  assert.equal(pkg.displayName, 'DinoRoom');
  assert.equal(pkg.publisher, 'dinosaur13');
  const controllerSrc = readFileSync(join(root, 'src', 'host', 'controller.ts'), 'utf8');
  assert.ok(controllerSrc.includes('@ext:dinosaur13.dinoroom'), 'controller must open settings for dinosaur13.dinoroom');
  assert.equal(controllerSrc.includes('@ext:dinoroom.dinoroom'), false, 'stale @ext:dinoroom.dinoroom must be removed');
  assert.equal(pkg.contributes.viewsContainers.activitybar[0].title, 'DinoRoom');
  assert.equal(pkg.contributes.viewsContainers.activitybar[0].id, 'dinoroom');
  assert.equal(pkg.contributes.views.dinoroom[0].name, 'DinoRoom');
  assert.equal(pkg.contributes.views.dinoroom[0].id, 'dinoroom.chat');
  assert.equal(pkg.contributes.configuration.title, 'DinoRoom');
  for (const cmd of pkg.contributes.commands) {
    assert.equal(cmd.category, 'DinoRoom');
  }

  // Verify media/icon.png is valid 128x128 PNG.
  const png = readFileSync(join(root, 'media', 'icon.png'));
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(png.readUInt32BE(16), 128);
  assert.equal(png.readUInt32BE(20), 128);

  // Verify media/icon.svg is verbatim copy of branding/dinoroom-activity.svg (metadata preserved).
  const srcSvg = readFileSync(join(root, 'branding', 'dinoroom-activity.svg'));
  const dstSvg = readFileSync(join(root, 'media', 'icon.svg'));
  assert.equal(Buffer.compare(srcSvg, dstSvg), 0, 'media/icon.svg must match branding/dinoroom-activity.svg byte-for-byte');
  assert.ok(dstSvg.toString('utf8').includes('c2pa:manifest'), 'SVG metadata must be preserved');

  // Verify original LICENSE is preserved.
  const license = readFileSync(join(root, 'LICENSE'), 'utf8');
  assert.match(license, /MIT License/);
  assert.match(license, /Copyright/);
});

test('Dot 2 Telegram disabled: hidden UI/commands/settings, zero fetch/polling/lock even if previously connected, ROADMAP updated', async () => {
  assert.equal(TELEGRAM_FEATURE, false);

  const root = resolve(__dirname, '..');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const propKeys = Object.keys(pkg.contributes.configuration.properties);
  assert.equal(
    propKeys.some((k) => k.startsWith('dinoroom.telegram.')),
    false,
    'telegram settings must be hidden from configuration.properties',
  );
  const palette = pkg.contributes.menus.commandPalette as { command: string; when: string }[];
  assert.ok(palette.some((e) => e.command === 'dinoroom.telegram.connect' && e.when === 'false'));
  assert.ok(palette.some((e) => e.command === 'dinoroom.telegram.disconnect' && e.when === 'false'));
  const viewTitle = pkg.contributes.menus['view/title'] as { command: string; when: string }[];
  const tgBtn = viewTitle.find((e) => e.command === 'dinoroom.telegram.connect');
  assert.ok(tgBtn && tgBtn.when.includes('false'));

  const roadmap = readFileSync(join(root, 'ROADMAP.md'), 'utf8');
  assert.ok(roadmap.includes('Telegram: bật lại ở bản sau, cần xem lại việc nâng Full access từ xa'));

  const dir = makeTemp('dinoroom-tg-off-');
  const globalDir = join(dir, 'global');
  const wsDir = join(dir, 'ws');
  mkdirSync(wsDir, { recursive: true });
  const origFetch = globalThis.fetch;
  const origWs = vscode.mock.workspaceDir;
  const origSettings = vscode.mock.settings;
  let fetchCalls = 0;

  const secrets = vscode.secretStorage();
  const fakeDisabledToken = ['123456789', ':', 'AA', 'FakeTokenForDisabledTest_', 'abcdefg'].join('');
  await secrets.store('dinoroom.telegram.token', fakeDisabledToken);
  const globalState = vscode.memento();
  await globalState.update('dinoroom.telegram.chat', 42);
  await globalState.update('dinoroom.telegram.bot', 'dinoroom_old_bot');

  const context: any = {
    subscriptions: [],
    extensionUri: vscode.Uri.file(root),
    globalStorageUri: vscode.Uri.file(globalDir),
    storageUri: vscode.Uri.file(join(dir, 'workspace')),
    globalState,
    workspaceState: vscode.memento(),
    secrets,
  };

  try {
    globalThis.fetch = (async () => {
      fetchCalls++;
      throw new Error('fetch must not be called when TELEGRAM_FEATURE is false');
    }) as typeof fetch;
    vscode.mock.workspaceDir = wsDir;
    vscode.mock.commands.clear();
    vscode.mock.settings = {
      'dinoroom.agents.claude.enabled': false,
      'dinoroom.agents.codex.enabled': false,
      'dinoroom.agents.gemini.enabled': false,
    };

    activate(context);
    const webview = vscode.fakeWebview();
    vscode.mock.viewProviders.get('dinoroom.chat').resolveWebviewView({ webview, onDidDispose: () => {} });
    webview.send({ type: 'ready' });
    await new Promise((r) => setTimeout(r, 150));

    const last = webview.posted.filter((m) => m.type === 'state').at(-1)?.state as ViewState | undefined;
    assert.equal(fetchCalls, 0, 'no network/polling calls allowed when Telegram is disabled');
    assert.equal(last?.telegram.state, 'off');
    assert.equal(vscode.mock.commands.has('dinoroom.telegram.connect'), false);
    assert.equal(vscode.mock.commands.has('dinoroom.telegram.disconnect'), false);
    assert.equal(existsSync(join(globalDir, 'telegram.lock')), false, 'must not create telegram.lock');
  } finally {
    for (const d of context.subscriptions) d.dispose?.();
    globalThis.fetch = origFetch;
    vscode.mock.workspaceDir = origWs;
    vscode.mock.settings = origSettings;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Dot 3 i18n, aliases, compact quota, and CSS theme tokens', () => {
  const root = resolve(__dirname, '..');
  const prevLocale = locale();
  try {
    // Vietnamese locale resolution & strings.
    assert.equal(resolveLocale('vi', 'en-US'), 'vi');
    assert.equal(resolveLocale('auto', 'vi-VN'), 'vi');
    assert.equal(resolveLocale('auto', 'en-US'), 'en');
    setLocale('vi');
    assert.equal(t().limits.meterWeek, 'tuần');
    assert.equal(t().limits.meterFiveHours, '5h');
    assert.match(prompts().teamBrief('Claude', 'Codex, Gemini', 'd:\\proj'), /DinoRoom/);
    assert.match(t().composer.autonomy.readonly.label, /Chỉ đọc/);

    // package.json & package.nls.vi.json completeness.
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    assert.ok(pkg.contributes.configuration.properties['dinoroom.language'].enum.includes('vi'));
    const nlsEn = JSON.parse(readFileSync(join(root, 'package.nls.json'), 'utf8'));
    const nlsVi = JSON.parse(readFileSync(join(root, 'package.nls.vi.json'), 'utf8'));
    for (const k of Object.keys(nlsEn)) {
      assert.ok(k in nlsVi && typeof nlsVi[k] === 'string' && nlsVi[k].length > 0, `missing package.nls.vi.json key: ${k}`);
    }

    // Vietnamese heuristic routing.
    const a = heuristicAssessment('sửa lỗi giao diện và chia việc cho cả đội');
    assert.equal(a.needsChanges, true);
    assert.equal(a.team, true);
    assert.equal(a.domain, 'frontend');
    assert.equal(heuristicAssessment('không nghiêm trọng lắm').tier === 'critical', false);

    // @tatca and @alll aliases.
    assert.equal(parseMentions('@tatca cho ý kiến').all, true);
    assert.equal(parseMentions('@alll review giúp').all, true);

    // Compact quota display & < 20% threshold.
    const labels = { fiveHours: '5h', week: 'tuần' };
    assert.deepEqual(compactQuota(undefined, labels), { text: '?' });
    assert.deepEqual(compactQuota({ updatedAt: 1 }, labels), { text: '?' });
    assert.deepEqual(compactQuota({ fiveHour: null, weekly: null, updatedAt: 1 }, labels), { text: '?' });
    assert.deepEqual(compactQuota({ fiveHour: { usedPercent: 58 }, weekly: { usedPercent: 30 }, updatedAt: 1 }, labels), {
      text: '5h 42%',
      level: 'ok',
    });
    assert.deepEqual(compactQuota({ fiveHour: { usedPercent: 58 }, weekly: { usedPercent: 82 }, updatedAt: 1 }, labels), {
      text: 'tuần 18%',
      level: 'high',
    });
    assert.deepEqual(compactQuota({ fiveHour: { usedPercent: 80 }, updatedAt: 1 }, labels), {
      text: '5h 20%',
      level: 'warn',
    });
    assert.equal(limitLevel(81), 'high');
    assert.equal(limitLevel(80), 'warn');

    // CSS theme token audit & reduced motion selector fix.
    const css = readFileSync(join(root, 'src', 'webview', 'styles.css'), 'utf8');
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, 'styles.css must not contain raw hex colors');
    assert.equal(/rgba?\(/i.test(css), false, 'styles.css must not contain raw rgb/rgba colors');
    assert.ok(css.includes('.agent-card.busy .avatar'), 'reduced-motion must target .agent-card.busy .avatar');
    assert.equal(css.includes('.agent-pill.busy'), false, 'stale .agent-pill.busy selector should be removed');
  } finally {
    setLocale(prevLocale);
  }
});

test('Dot 4: zero harness references in code, Vietnamese default, and SenUI tool-steps compliance', () => {
  const { readdirSync, statSync } = require('node:fs') as typeof import('node:fs');
  const root = resolve(__dirname, '..');

  // 1. Zero `harness` references in package.json, src (excluding fixtures), and preview.
  const hits: string[] = [];
  const scan = (p: string) => {
    const s = statSync(p);
    if (s.isDirectory()) {
      if (p.endsWith(`${join('test', 'fixtures')}`)) return;
      for (const name of readdirSync(p)) scan(join(p, name));
      return;
    }
    if (p.endsWith('windows.test.ts')) return;
    const text = readFileSync(p, 'utf8');
    if (/harness/i.test(text)) hits.push(p.slice(root.length + 1));
  };
  scan(join(root, 'package.json'));
  scan(join(root, 'src'));
  scan(join(root, 'preview'));
  assert.deepEqual(hits, [], `unexpected harness references remaining in: ${hits.join(', ')}`);

  // 2. Vietnamese is the default language.
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.contributes.configuration.properties['dinoroom.language'].default, 'vi');
  assert.equal(resolveLocale(undefined, 'en-US'), 'vi');
  assert.equal(resolveLocale('auto', 'en-US'), 'en');
  assert.equal(resolveLocale('auto', 'vi-VN'), 'vi');

  // 3. SenUI vendor components & React 18 / CSP compliance.
  const senLicense = readFileSync(join(root, 'src', 'webview', 'vendor', 'senui', 'LICENSE'), 'utf8');
  assert.match(senLicense, /MIT License/);
  assert.match(senLicense, /Nguyễn Văn Rin/);

  for (const file of ['tool-steps.tsx', 'run-board.tsx', 'thinking-indicator.tsx']) {
    const src = readFileSync(join(root, 'src', 'webview', 'vendor', 'senui', file), 'utf8');
    assert.match(src, /SenUI/, `${file} must keep SenUI attribution`);
    const codeOnly = src.replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/\bfetch\s*\(/.test(codeOnly), false, `${file} must not call fetch`);
    assert.equal(/https?:\/\//i.test(codeOnly), false, `${file} code must not load external URLs`);
    assert.equal(/<style\b/i.test(codeOnly), false, `${file}: React 19 <style> tag must be removed`);
    assert.equal(/\bprecedence=/i.test(codeOnly), false, `${file}: React 19 precedence prop must be removed`);
    assert.equal(/\binert=/i.test(codeOnly), false, `${file}: React 18 incompatible inert prop must be removed`);
  }

  // 4. vnlogos SVG vendor audit.
  const vnLicense = readFileSync(join(root, 'src', 'webview', 'vendor', 'vnlogos', 'LICENSE'), 'utf8');
  assert.match(vnLicense, /MIT License/);
  assert.match(vnLicense, /Nguyễn Văn Rin/);
  for (const svgName of ['claude.svg', 'codex.svg', 'google-gemini.svg']) {
    const svg = readFileSync(join(root, 'src', 'webview', 'vendor', 'vnlogos', svgName), 'utf8');
    assert.equal(/<script\b/i.test(svg), false, `${svgName} must not contain scripts`);
    const urls = [...svg.matchAll(/https?:\/\/[^\s"'>]+/gi)].map((m) => m[0]).filter((u) => u !== 'http://www.w3.org/2000/svg');
    assert.deepEqual(urls, [], `${svgName} must not reference external URLs`);
  }

  const css = readFileSync(join(root, 'src', 'webview', 'styles.css'), 'utf8');
  assert.ok(css.includes('.sen-ts-step'), 'styles.css must include ported SenUI tool-steps CSS');
  assert.ok(css.includes('.sen-rb-row'), 'styles.css must include ported SenUI run-board CSS');
  assert.ok(css.includes('.sen-th-head'), 'styles.css must include ported SenUI thinking-indicator CSS');
  assert.ok(css.includes('.sen-ts-body[hidden]'), 'collapsed tool-steps detail must be hidden from tab order');
  assert.ok(css.includes('.sen-ts *,'), 'prefers-reduced-motion must cover SenUI tool-steps');
  assert.ok(css.includes('.sen-rb *,'), 'prefers-reduced-motion must cover SenUI run-board');
  assert.ok(css.includes('.sen-th *,'), 'prefers-reduced-motion must cover SenUI thinking-indicator');
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, 'styles.css must not contain raw hex colors');
  assert.equal(/rgba?\(/i.test(css), false, 'styles.css must not contain raw rgb/rgba colors');

  const html = readFileSync(join(root, 'src', 'host', 'html.ts'), 'utf8');
  assert.ok(html.includes("default-src 'none'"), 'CSP must remain strict');
});

test('agy models: space-padded parsing, effort guard, stale-model fallback, and package defaults', () => {
  const catalogOutput = [
    'gemini-4-neon-high            Gemini Neon (High)',
    'gemini-4-neon-xhigh           Gemini Neon (XHigh)',
    'gemini-4-neon-medium          Gemini Neon (Medium)',
    'gemini-4-neon-low             Gemini Neon (Low)',
    'gemini-4-carbon-medium        Gemini Carbon (Medium)',
    'gemini-4-carbon-high          Gemini Carbon (High)',
    'gemini-4-carbon-low           Gemini Carbon (Low)',
    'gemini-helium-high            Gemini Helium (High)',
    'gemini-helium-xhigh           Gemini Helium (XHigh)',
    'gemini-helium-medium          Gemini Helium (Medium)',
    'gemini-helium-low             Gemini Helium (Low)',
    'gemini-4-hydrogen-high        Gemini Hydrogen (High)',
    'gemini-4-hydrogen-xhigh       Gemini Hydrogen (XHigh)',
    'gemini-4-hydrogen-medium      Gemini Hydrogen (Medium)',
    'gemini-4-hydrogen-low         Gemini Hydrogen (Low)',
    'gemini-pro-orchestrator-neon  Orchestrator (Neon)',
    'gemini-pro-orchestrator       Orchestrator (Carbon)',
    'claude-opus-5-5-low           Claude Opus 5.5 (Low)',
    'claude-opus-5-5-medium        Claude Opus 5.5 (Medium)',
    'claude-opus-5-5-high          Claude Opus 5.5 (High)',
    'claude-sonnet-5-5-low         Claude Sonnet 5.5 (Low)',
    'claude-sonnet-5-5-medium      Claude Sonnet 5.5 (Medium)',
    'claude-sonnet-5-5-high        Claude Sonnet 5.5 (High)',
  ].join('\r\n');

  const models = parseAgyModels(catalogOutput);
  assert.equal(models.length, 17);
  assert.ok(models.includes('gemini-pro-orchestrator-neon'));
  assert.ok(models.includes('gemini-4-neon-xhigh'));
  assert.equal(models.some((m) => m.startsWith('claude-')), false);

  assert.equal(shouldPassAgyEffort('gemini-pro-orchestrator-neon', 'low', models), false);
  assert.equal(shouldPassAgyEffort('gemini-pro-orchestrator', 'medium', models), false);
  assert.equal(shouldPassAgyEffort('gemini-4-neon-xhigh', 'xhigh', models), false);
  assert.equal(shouldPassAgyEffort('gemini-4-neon-low', 'low', models), false);
  assert.equal(shouldPassAgyEffort('gemini-custom-model', 'high', ['gemini-custom-model']), false);
  assert.equal(shouldPassAgyEffort(undefined, 'high', models), false);
  assert.equal(shouldPassAgyEffort('gemini-4-neon', 'medium', models), true);

  assert.equal(resolveAgyModel('gemini-4-argon-low', 'low', models), 'gemini-4-neon-low');
  assert.equal(resolveAgyModel('gemini-3.8-flash-low', 'low', models), 'gemini-helium-low');
  assert.equal(resolveAgyModel('gemini-pro-orchestrator-neon', 'low', models), 'gemini-pro-orchestrator-neon');
  assert.equal(resolveAgyModel('gemini-4-neon-high', 'high', ['gemini-helium-low', 'gemini-helium-high']), 'gemini-helium-high');

  const root = resolve(__dirname, '..');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const geminiDefaults = Object.values(pkg.contributes.configuration.properties['dinoroom.models'].default.gemini) as { model: string }[];
  for (const entry of geminiDefaults) {
    assert.ok(models.includes(entry.model), `default gemini model ${entry.model} must exist in agy models`);
  }
});

test('toolbar picker menus: viewport clamping at 300px/460px/520px and wrapping CSS rules', () => {
  const pad = 8;
  for (const vw of [300, 460, 520]) {
    for (const anchorLeft of [8, 80, 110, 180, 260, 300, 400]) {
      for (const menuWidth of [190, 320, 400]) {
        const offset = clampPopupLeft(anchorLeft, menuWidth, vw, pad);
        const clampedW = Math.min(menuWidth, vw - pad * 2);
        const left = anchorLeft + offset;
        const right = left + clampedW;
        assert.ok(
          left >= pad,
          `vw=${vw} anchor=${anchorLeft} menu=${menuWidth}: left=${left} < ${pad}`,
        );
        assert.ok(
          right <= vw - pad,
          `vw=${vw} anchor=${anchorLeft} menu=${menuWidth}: right=${right} > ${vw - pad}`,
        );
      }
    }
  }

  const root = resolve(__dirname, '..');
  const css = readFileSync(join(root, 'src', 'webview', 'styles.css'), 'utf8');
  assert.equal(
    css.includes('.toolbar-group:last-child .picker:last-child .picker-menu'),
    false,
    'static right-align rule must be removed in favor of dynamic clamping',
  );
  assert.match(css, /\.picker-menu\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(css, /\.picker-option\s*>\s*span\s*\{[^}]*min-width:\s*0/s);
  assert.match(css, /\.picker-option-label\s*\{[^}]*white-space:\s*normal[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(css, /\.picker-option-desc\s*\{[^}]*white-space:\s*normal[^}]*overflow-wrap:\s*anywhere/s);
});

test('Item 2: high-contrast note blocks in Dark & Light with zero raw colors', () => {
  const root = resolve(__dirname, '..');
  const css = readFileSync(join(root, 'src', 'webview', 'styles.css'), 'utf8');
  assert.match(css, /\.markdown blockquote\s*\{[^}]*--vscode-textBlockQuote-border[^}]*color:\s*var\(--fg\)/s);
  assert.match(css, /\.error-box\s*\{[^}]*color:\s*var\(--fg\)/s);
  assert.match(css, /\.notice\s*\{[^}]*background:\s*var\(--surface\)/s);
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, 'styles.css must not contain raw hex colors');
  assert.equal(/rgba?\(/i.test(css), false, 'styles.css must not contain raw rgb/rgba colors');

  const themes = readFileSync(join(root, 'preview', 'themes.css'), 'utf8');
  assert.equal((themes.match(/--vscode-textBlockQuote-background:/g) ?? []).length, 2);
  assert.equal((themes.match(/--vscode-textBlockQuote-border:/g) ?? []).length, 2);
});

test('Item 3: turn diff excludes pre-existing dirty edits (git + non-git) and SenUI CodeDiff audit', async () => {
  const { execFileSync } = await import('node:child_process');
  const root = resolve(__dirname, '..');

  // Audit adapted SenUI CodeDiff component.
  const src = readFileSync(join(root, 'src', 'webview', 'vendor', 'senui', 'code-diff.tsx'), 'utf8');
  assert.match(src, /SenUI/, 'code-diff.tsx must keep SenUI attribution');
  const codeOnly = src.replace(/^\s*\/\/.*$/gm, '');
  assert.equal(/\bfetch\s*\(/.test(codeOnly), false);
  assert.equal(/https?:\/\//i.test(codeOnly), false);
  assert.equal(/<style\b/i.test(codeOnly), false);
  assert.equal(/\bprecedence=/i.test(codeOnly), false);
  assert.equal(/\binert=/i.test(codeOnly), false);

  // Git repo test: pre-existing dirty file untouched vs further edited, new file, deleted file, CRLF.
  const gitDir = makeTemp('dinoroom-diff-git-');
  try {
    execFileSync('git', ['init'], { cwd: gitDir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@dinoroom.local'], { cwd: gitDir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'DinoRoom Test'], { cwd: gitDir, stdio: 'ignore' });
    writeFileSync(join(gitDir, 'untouched-dirty.txt'), 'base\n', 'utf8');
    writeFileSync(join(gitDir, 'edited-twice.txt'), 'line1\n', 'utf8');
    writeFileSync(join(gitDir, 'to-delete.txt'), 'bye\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: gitDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: gitDir, stdio: 'ignore' });

    // Pre-existing edits before the turn begins.
    writeFileSync(join(gitDir, 'untouched-dirty.txt'), 'base\r\npreexisting-dirty\r\n', 'utf8');
    writeFileSync(join(gitDir, 'edited-twice.txt'), 'line1\npreexisting\n', 'utf8');

    const baseline = await captureTurnBaseline(gitDir);

    // Agent edits during this turn.
    writeFileSync(join(gitDir, 'edited-twice.txt'), 'line1\r\npreexisting\r\nagent-line\r\n', 'utf8');
    writeFileSync(join(gitDir, 'new-file.txt'), 'hello\nworld\n', 'utf8');
    rmSync(join(gitDir, 'to-delete.txt'));

    const diffs = await collectTurnDiffs(baseline, ['edited-twice.txt', 'new-file.txt', 'to-delete.txt']);
    assert.deepEqual(
      diffs.map((d) => d.path),
      ['edited-twice.txt', 'new-file.txt', 'to-delete.txt'],
      'pre-existing untouched dirty file must be excluded',
    );
    assert.equal(diffs[0].before, 'line1\npreexisting\n');
    assert.equal(diffs[0].after, 'line1\npreexisting\nagent-line\n');
    assert.deepEqual([diffs[0].added, diffs[0].removed], [1, 0]);
    assert.equal(diffs[1].before, '');
    assert.deepEqual([diffs[1].added, diffs[1].removed], [2, 0]);
    assert.equal(diffs[2].after, '');
    assert.deepEqual([diffs[2].added, diffs[2].removed], [0, 1]);
  } finally {
    rmSync(gitDir, { recursive: true, force: true });
  }

  // Non-git folder fallback test.
  const dir = makeTemp('dinoroom-diff-fs-');
  try {
    writeFileSync(join(dir, 'existing.txt'), 'a\nb\n', 'utf8');
    writeFileSync(join(dir, 'stable.txt'), 'same\n', 'utf8');
    const baseline = await captureTurnBaseline(dir);
    writeFileSync(join(dir, 'existing.txt'), 'a\nc\n', 'utf8');
    writeFileSync(join(dir, 'added.txt'), 'new\n', 'utf8');
    const diffs = await collectTurnDiffs(baseline);
    assert.deepEqual(diffs.map((d) => d.path), ['added.txt', 'existing.txt']);
    assert.deepEqual([diffs[0].added, diffs[0].removed], [1, 0]);
    assert.deepEqual([diffs[1].added, diffs[1].removed], [1, 1]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Item 4: StatusStrip derives active runs and unresolved attention items', () => {
  const msg = (over: Partial<ChatMessage>): ChatMessage => ({
    id: over.id ?? 'm',
    role: over.role ?? 'agent',
    parts: over.parts ?? [],
    status: over.status ?? 'done',
    createdAt: over.createdAt ?? 1000,
    ...over,
  });

  // Empty or settled answer without question -> hidden.
  assert.deepEqual(deriveStatusStrip([]), { active: [], attention: [] });
  assert.deepEqual(
    deriveStatusStrip([
      msg({ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] }),
      msg({ id: 'a1', agent: 'claude', parts: [{ type: 'text', text: 'All done.' }] }),
    ]),
    { active: [], attention: [] },
  );

  // Active streaming + routing runs + unresolved error.
  const activeState = deriveStatusStrip([
    msg({ id: 'u1', role: 'user' }),
    msg({ id: 'a1', agent: 'claude', status: 'streaming' }),
    msg({ id: 'a2', status: 'routing' }),
    msg({ id: 'e1', agent: 'codex', kind: 'answer', replyTo: 'u1', status: 'error' }),
  ]);
  assert.equal(activeState.active.length, 2);
  assert.deepEqual(activeState.attention.map((a) => [a.messageId, a.kind]), [['e1', 'error']]);

  // Error resolved by later successful retry of the same taskId -> no attention.
  const resolved = deriveStatusStrip([
    msg({ id: 'u1', role: 'user' }),
    msg({ id: 'e1', agent: 'codex', kind: 'task', taskId: 't1', status: 'error' }),
    msg({ id: 'ok1', agent: 'codex', kind: 'task', taskId: 't1', status: 'done' }),
  ]);
  assert.deepEqual(resolved.attention, []);

  // Blocked report -> needs you (question).
  const blocked = deriveStatusStrip([
    msg({ id: 'u1', role: 'user' }),
    msg({ id: 'r1', agent: 'claude', kind: 'report', status: 'done', teamStatus: { status: 'blocked', reason: 'Need key' } }),
  ]);
  assert.deepEqual(blocked.attention, [{ messageId: 'r1', kind: 'question', agent: 'claude' }]);

  // Trailing question in prose triggers needs-you; question inside fenced code block does not.
  const asked = deriveStatusStrip([
    msg({ id: 'u1', role: 'user' }),
    msg({ id: 'a1', agent: 'gemini', parts: [{ type: 'text', text: 'Should I proceed?' }] }),
  ]);
  assert.deepEqual(asked.attention, [{ messageId: 'a1', kind: 'question', agent: 'gemini' }]);

  const codeQuestion = deriveStatusStrip([
    msg({ id: 'u1', role: 'user' }),
    msg({ id: 'a1', agent: 'gemini', parts: [{ type: 'text', text: 'Done.\n```ts\nconst ok = a ? b : c;\n```' }] }),
  ]);
  assert.deepEqual(codeQuestion.attention, []);
});

test('Effort selector: Router override, Gemini pinned slug fallback, and Composer SSR', () => {
  assert.equal(DEFAULT_PREFS.effort, 'auto');
  assert.deepEqual([...EFFORT_PREF_OPTIONS], ['auto', 'low', 'medium', 'high', 'xhigh']);

  const root = resolve(__dirname, '..');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const props = pkg.contributes.configuration.properties;
  const config: RouterConfig = {
    classifier: 'heuristic',
    affinity: props['dinoroom.routing.affinity'].default,
    models: props['dinoroom.models'].default,
    strengths: props['dinoroom.strengths'].default,
  };
  const router = new Router(() => config, {} as never, () => tmpdir());
  const baseCtx = {
    available: ['claude', 'codex', 'gemini'] as ('claude' | 'codex' | 'gemini')[],
    limits: {},
    busy: new Set<'claude' | 'codex' | 'gemini'>(),
    profile: 'balanced' as const,
    autonomy: 'readonly' as const,
    recent: '',
    cwd: root,
  };
  const sample = { tier: 'standard' as const, domain: 'code' as const, needsChanges: false, reason: 'test', via: 'heuristic' as const };

  // Default / auto preserves tier-table effort.
  assert.equal(router.finish('claude', sample, baseCtx, 'heuristic').effort, 'medium');
  assert.equal(router.finish('claude', sample, baseCtx, 'heuristic').effortPinned, undefined);
  assert.equal(router.finish('codex', sample, { ...baseCtx, effort: 'auto' }, 'heuristic').effort, 'medium');
  assert.equal(router.finish('gemini', sample, { ...baseCtx, effort: 'auto' }, 'heuristic').model, 'gemini-4-neon-low');

  // Explicit effort overrides Claude & Codex and rewrites Gemini suffixed slug.
  const claudeHigh = router.finish('claude', sample, { ...baseCtx, effort: 'high' }, 'heuristic');
  assert.equal(claudeHigh.effort, 'high');
  assert.equal(claudeHigh.effortPinned, true);

  const codexXHigh = router.finish('codex', sample, { ...baseCtx, effort: 'xhigh' }, 'heuristic');
  assert.equal(codexXHigh.effort, 'xhigh');
  assert.equal(codexXHigh.effortPinned, true);

  const geminiHigh = router.finish('gemini', sample, { ...baseCtx, effort: 'high' }, 'heuristic');
  assert.equal(geminiHigh.model, 'gemini-4-neon-high');
  assert.equal(geminiHigh.effort, 'high');
  assert.equal(geminiHigh.effortPinned, true);

  const geminiXHigh = router.finish('gemini', sample, { ...baseCtx, effort: 'xhigh' }, 'heuristic');
  assert.equal(geminiXHigh.model, 'gemini-4-neon-xhigh');
  assert.equal(geminiXHigh.effortPinned, true);

  // Orchestrator slugs stay untouched when effort is pinned.
  const orch = router.finish('gemini', sample, { ...baseCtx, effort: 'high', models: { gemini: 'gemini-pro-orchestrator-neon' } }, 'heuristic');
  assert.equal(orch.model, 'gemini-pro-orchestrator-neon');
  assert.equal(orch.effortPinned, true);

  // resolveAgyModel with effortPinned: swaps exact match, steps down missing xhigh on carbon, preserves orchestrator.
  const catalog = [
    'gemini-4-neon-low',
    'gemini-4-neon-medium',
    'gemini-4-neon-high',
    'gemini-4-neon-xhigh',
    'gemini-4-carbon-low',
    'gemini-4-carbon-medium',
    'gemini-4-carbon-high',
    'gemini-pro-orchestrator-neon',
  ];
  assert.equal(resolveAgyModel('gemini-4-neon-low', 'xhigh', catalog, true), 'gemini-4-neon-xhigh');
  assert.equal(resolveAgyModel('gemini-4-carbon-low', 'xhigh', catalog, true), 'gemini-4-carbon-high');
  assert.equal(resolveAgyModel('gemini-pro-orchestrator-neon', 'xhigh', catalog, true), 'gemini-pro-orchestrator-neon');
  assert.equal(shouldPassAgyEffort('gemini-pro-orchestrator-neon', 'xhigh', catalog), false);
  assert.equal(shouldPassAgyEffort('gemini-4-neon-xhigh', 'xhigh', catalog), false);
  assert.equal(shouldPassAgyEffort('gemini-4-carbon-high', 'xhigh', catalog), false);
  assert.equal(resolveAgyModel('gemini-4-neon-low', 'high', [], true), 'gemini-4-neon-high');

  // Composer SSR renders the Effort picker cleanly with Vietnamese label.
  const prevLocale = locale();
  setLocale('vi');
  try {
    const agents: AgentView[] = [
      { id: 'claude', label: 'Claude', installed: true, enabled: true, busy: false, models: [] },
      { id: 'codex', label: 'Codex', installed: true, enabled: true, busy: false, models: [] },
      { id: 'gemini', label: 'Gemini', installed: true, enabled: true, busy: false, models: [] },
    ];
    const html = renderToStaticMarkup(
      React.createElement(Composer, {
        prefs: { ...DEFAULT_PREFS, effort: 'high' },
        onPrefs: () => {},
        agents,
        running: false,
        queue: [],
      }),
    );
    assert.ok(html.includes('Suy luận: Cao'), `expected Effort picker label in markup, got: ${html}`);
    for (const opt of EFFORT_PREF_OPTIONS) {
      assert.ok(t().composer.efforts[opt].label.length > 0);
    }
  } finally {
    setLocale(prevLocale);
  }
});

test('Shared prompt & userTitle: template rendering, Controller persistence, PromptEditor SSR, and CSS tokens', async () => {
  const prevLocale = locale();
  setLocale('vi');
  try {
    // 1. Helpers: default vs custom userTitle, placeholder substitution, empty fallback.
    assert.equal(applyUserTitle('[CEO]: xin chào, CEO ơi', 'CEO'), '[CEO]: xin chào, CEO ơi');
    assert.equal(applyUserTitle('[CEO]: xin chào, CEO ơi (CEO_FLAG)', 'Chủ dự án'), '[Chủ dự án]: xin chào, Chủ dự án ơi (CEO_FLAG)');

    const defTpl = defaultSystemPromptTemplate('Sếp');
    assert.ok(defTpl.includes('{{agent}}') && defTpl.includes('{{others}}') && defTpl.includes('{{cwd}}'));
    assert.ok(defTpl.includes('Sếp'));

    const custom = renderTeamBrief('Claude', 'Codex, Gemini', 'D:/proj', {
      userTitle: 'Sếp',
      systemPrompt: 'Vai: {{agent}}. Đội: {{others}}. Người giao: {{user}}. Thư mục: {{cwd}}.',
    });
    assert.equal(custom, 'Vai: Claude. Đội: Codex, Gemini. Người giao: Sếp. Thư mục: D:/proj.');

    const fallback = renderTeamBrief('Codex', 'Claude, Gemini', '/p', { userTitle: 'Admin', systemPrompt: '   ' });
    assert.ok(fallback.includes('Admin') && !fallback.includes('CEO'));

    // 2. PromptEditor SSR renders title, inputs, placeholders, and action buttons.
    const markup = renderToStaticMarkup(
      React.createElement(PromptEditor, {
        settings: { systemPrompt: '', userTitle: 'CEO', defaultSystemPrompt: defaultSystemPromptTemplate() },
        onClose: () => {},
      }),
    );
    assert.ok(markup.includes('Prompt chung cho cả đội'));
    assert.ok(markup.includes('{{agent}}') && markup.includes('{{user}}'));
    assert.ok(markup.includes('Khôi phục mặc định') && markup.includes('Lưu'));
  } finally {
    setLocale(prevLocale);
  }

  // 3. Controller persists savePromptSettings and normalizes default-identical template back to "".
  const dir = makeTemp('dinoroom-prompt-');
  const origWs = vscode.mock.workspaceDir;
  const origSettings = { ...vscode.mock.settings };
  const context: any = {
    subscriptions: [],
    extensionUri: vscode.Uri.file(resolve(__dirname, '..')),
    globalStorageUri: vscode.Uri.file(join(dir, 'global')),
    storageUri: vscode.Uri.file(join(dir, 'workspace')),
    globalState: vscode.memento(),
    workspaceState: vscode.memento(),
    secrets: vscode.secretStorage(),
  };
  try {
    vscode.mock.workspaceDir = join(dir, 'ws');
    mkdirSync(vscode.mock.workspaceDir, { recursive: true });
    vscode.mock.settings = {
      'dinoroom.agents.claude.enabled': false,
      'dinoroom.agents.codex.enabled': false,
      'dinoroom.agents.gemini.enabled': false,
    };
    activate(context);
    const webview = vscode.fakeWebview();
    vscode.mock.viewProviders.get('dinoroom.chat').resolveWebviewView({ webview, onDidDispose: () => {} });
    const last = () => webview.posted.filter((m) => m.type === 'state').at(-1)?.state as ViewState | undefined;

    webview.send({ type: 'savePromptSettings', userTitle: 'Chủ dự án', systemPrompt: 'Custom {{agent}} for {{user}}' });
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(vscode.mock.settings['dinoroom.userTitle'], 'Chủ dự án');
    assert.equal(vscode.mock.settings['dinoroom.systemPrompt'], 'Custom {{agent}} for {{user}}');
    assert.equal(last()?.promptSettings?.userTitle, 'Chủ dự án');
    assert.equal(last()?.promptSettings?.systemPrompt, 'Custom {{agent}} for {{user}}');

    // Saving the default template verbatim resets stored systemPrompt to "".
    const defForTitle = last()!.promptSettings!.defaultSystemPrompt;
    webview.send({ type: 'savePromptSettings', userTitle: 'Chủ dự án', systemPrompt: defForTitle });
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(vscode.mock.settings['dinoroom.systemPrompt'], '');
  } finally {
    for (const d of context.subscriptions) d.dispose?.();
    vscode.mock.workspaceDir = origWs;
    vscode.mock.settings = origSettings;
    rmSync(dir, { recursive: true, force: true });
  }

  // 4. CSS remains 100% --vscode-* tokens (no raw hex/rgba).
  const css = readFileSync(join(resolve(__dirname, '..'), 'src', 'webview', 'styles.css'), 'utf8');
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, 'styles.css must not contain raw hex colors');
  assert.equal(/rgba?\(/i.test(css), false, 'styles.css must not contain raw rgb/rgba colors');
});

test('Image attachments: store validation & cleanup, CLI adapters, UI SSR, and Marketplace README', async () => {
  const dir = makeTemp('dinoroom-img-');
  const root = resolve(__dirname, '..');
  const pngBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const pngBase64 = pngBytes.toString('base64');

  try {
    const context: any = {
      storageUri: vscode.Uri.file(join(dir, 'ws-storage')),
      globalStorageUri: vscode.Uri.file(join(dir, 'global-storage')),
      workspaceState: vscode.memento(),
    };
    const store = new ConversationStore(context);

    // Reject unsupported MIME, empty data, and oversized payloads; cap count at MAX_IMAGES_PER_MESSAGE.
    const saved = await store.saveImages('conv-1', [
      { name: 'bad.svg', mime: 'image/svg+xml' as any, data: pngBase64 },
      { name: 'empty.png', mime: 'image/png', data: '' },
      { name: 'huge.png', mime: 'image/png', data: Buffer.alloc(MAX_IMAGE_BYTES + 1).toString('base64') },
      { name: '../shot1.png', mime: 'image/png', data: pngBase64 },
      { name: 'shot2.png', mime: 'image/png', data: pngBase64 },
      { name: 'shot3.png', mime: 'image/png', data: pngBase64 },
      { name: 'shot4.png', mime: 'image/png', data: pngBase64 },
      { name: 'shot5.png', mime: 'image/png', data: pngBase64 },
    ]);
    assert.equal(saved.length, MAX_IMAGES_PER_MESSAGE);
    assert.equal(saved[0].name, '.._shot1.png');
    assert.ok(existsSync(saved[0].path));

    // Persistence strips ephemeral previewUri; remove() deletes attachment directory.
    const conv: any = {
      id: 'conv-1',
      title: 'Images',
      createdAt: 1,
      updatedAt: 1,
      sessions: {},
      messages: [
        {
          id: 'u1',
          role: 'user',
          status: 'done',
          createdAt: 1,
          parts: [{ type: 'text', text: 'Look at this' }],
          images: [{ ...saved[0], previewUri: 'vscode-webview://tmp/shot1.png' }],
        },
      ],
    };
    await store.save(conv);
    const loaded = await store.load('conv-1');
    assert.equal(loaded?.messages[0].images?.[0].previewUri, undefined);

    // Adapter checks: Claude stream-json envelope (image before text) + --add-dir, Codex --image, agy --add-dir.
    const att: ImageAttachment[] = [saved[0]];
    const claudeSpec = buildClaudeInput('Analyze UI', att);
    assert.ok(claudeSpec.extraArgs.includes('--input-format'));
    assert.ok(claudeSpec.extraArgs.includes('stream-json'));
    assert.ok(claudeSpec.extraArgs.includes('--add-dir'));
    const envelope = JSON.parse(claudeSpec.stdin.trim());
    assert.equal(envelope.type, 'user');
    assert.equal(envelope.message.role, 'user');
    assert.equal(envelope.message.content[0].type, 'image');
    assert.equal(envelope.message.content[0].source.type, 'base64');
    assert.equal(envelope.message.content[0].source.media_type, 'image/png');
    assert.equal(envelope.message.content[1].type, 'text');
    assert.ok(envelope.message.content[1].text.includes('Analyze UI'));
    assert.ok(envelope.message.content[1].text.includes(saved[0].path));

    const codexSpec = buildCodexImageArgs(att);
    assert.deepEqual(codexSpec.args, ['--image', saved[0].path]);
    assert.ok(codexSpec.promptNote.includes(saved[0].path));

    const agyDirs = collectAgyImageDirs(att);
    assert.equal(agyDirs.length, 1);
    assert.ok(saved[0].path.startsWith(agyDirs[0]));

    // Cleanup removes attachments/<convId>.
    await store.remove('conv-1');
    assert.equal(existsSync(saved[0].path), false);

    // SSR checks for Composer attach button and UserMessage image thumbnail.
    const prevLocale = locale();
    setLocale('vi');
    try {
      const agents: AgentView[] = [
        { id: 'claude', label: 'Claude', installed: true, enabled: true, busy: false, models: [] },
        { id: 'codex', label: 'Codex', installed: true, enabled: true, busy: false, models: [] },
        { id: 'gemini', label: 'Gemini', installed: true, enabled: true, busy: false, models: [] },
      ];
      const composerHtml = renderToStaticMarkup(
        React.createElement(Composer, { prefs: DEFAULT_PREFS, onPrefs: () => {}, agents, running: false, queue: [] }),
      );
      assert.ok(composerHtml.includes('attach-button'));
      assert.ok(composerHtml.includes('type="file"'));

      const userMsgHtml = renderToStaticMarkup(
        React.createElement(MessageView, {
          message: {
            id: 'u1',
            role: 'user',
            status: 'done',
            createdAt: 1,
            parts: [{ type: 'text', text: 'Xem lỗi' }],
            images: [{ ...saved[0], previewUri: 'vscode-webview://img/1.png' }],
          },
          busy: false,
          canReview: true,
          outOfQuota: new Set<'claude' | 'codex' | 'gemini'>(),
        }),
      );
      assert.ok(userMsgHtml.includes('msg-image-thumb'));
      assert.ok(userMsgHtml.includes('vscode-webview://img/1.png'));
    } finally {
      setLocale(prevLocale);
    }

    // README Marketplace readiness.
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    assert.ok(readme.includes('# DinoRoom'));
    assert.equal(/harness\./i.test(readme), false, 'README must not mention harness.* settings');
    assert.equal(readme.includes('README.ru.md'), false, 'README must not have broken README.ru.md link');
    assert.ok(readme.includes('dinoroom.userTitle') && readme.includes('dinoroom.systemPrompt'));
    assert.ok(readme.includes('Image Attachments'));
    assert.ok(readme.includes('TELEGRAM_FEATURE = false'));

    // CSS still has zero raw hex/rgba.
    const css = readFileSync(join(root, 'src', 'webview', 'styles.css'), 'utf8');
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, 'styles.css must not contain raw hex colors');
    assert.equal(/rgba?\(/i.test(css), false, 'styles.css must not contain raw rgb/rgba colors');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
