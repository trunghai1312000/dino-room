import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Orchestrator } from '../core/orchestrator';
import { quotaExhaustedReset } from '../core/quota';
import { Router, type RouterConfig } from '../core/router';
import {
  AGENT_IDS,
  TEAM_LEAD_OPTIONS,
  messageText,
  type AgentAdapter,
  type AgentId,
  type AgentLimits,
  type AgentView,
  type ChatMessage,
  type MessageKind,
  type Prefs,
  type RunOutcome,
  type ViewState,
} from '../core/types';
import { activate } from '../extension';
import { DEFAULT_PREFS } from '../host/controller';
import { locale, setLocale } from '../i18n';
import { Composer } from '../webview/components/Composer';
import { MessageView, isLeadMessage } from '../webview/components/MessageView';
import * as vscode from './vscode-mock';

const pkg = require('../../package.json');
const props = pkg.contributes.configuration.properties;
const routerConfig: RouterConfig = {
  classifier: 'heuristic',
  affinity: props['dinoroom.routing.affinity'].default,
  models: props['dinoroom.models'].default,
  strengths: props['dinoroom.strengths'].default,
};

function makePlanText(tasks: { id: string; title: string; agent: AgentId; domain?: string; task: string; dependsOn?: string[] }[]): string {
  return [
    'Kế hoạch đã sẵn sàng.',
    '```team-plan',
    JSON.stringify({
      tasks: tasks.map((t) => ({ domain: 'code', tier: 'standard', dependsOn: [], ...t })),
    }),
    '```',
  ].join('\n');
}

function makeReportText(status: 'done' | 'continue' | 'blocked', reason: string): string {
  return [
    'Đã kiểm tra kết quả.',
    '```team-status',
    JSON.stringify({ status, reason }),
    '```',
  ].join('\n');
}

function createFixture(opts: {
  available?: AgentId[];
  installed?: AgentId[];
  limits?: Partial<Record<AgentId, AgentLimits>>;
  onRun?: (agent: AgentId, prompt: string, callIndex: number, limits: Partial<Record<AgentId, AgentLimits>>) => RunOutcome;
}) {
  const available = opts.available ?? [...AGENT_IDS];
  const installed = new Set(opts.installed ?? available);
  const limits: Partial<Record<AgentId, AgentLimits>> = { ...(opts.limits ?? {}) };
  const calls: { agent: AgentId; prompt: string }[] = [];

  const adapters = Object.fromEntries(
    AGENT_IDS.map((id): [AgentId, AgentAdapter] => [
      id,
      {
        id,
        detect: async () => ({ id, installed: installed.has(id), version: '1.0.0' }),
        run: async (req) => {
          const idx = calls.length;
          calls.push({ agent: id, prompt: req.prompt });
          if (opts.onRun) return opts.onRun(id, req.prompt, idx, limits);
          if (req.prompt.includes('```team-status')) {
            return { ok: true, text: makeReportText('done', 'xong') };
          }
          if (req.prompt.includes('```team-plan')) {
            return {
              ok: true,
              text: makePlanText([{ id: 't1', title: 'Triển khai', agent: 'codex', task: 'Làm phần code.' }]),
            };
          }
          return { ok: true, text: `${id} done` };
        },
      },
    ]),
  ) as Record<AgentId, AgentAdapter>;

  const router = new Router(() => routerConfig, adapters, () => tmpdir());
  const orch = new Orchestrator({
    adapters,
    router,
    log: { info: () => {}, error: () => {} },
    cwd: () => tmpdir(),
    available: () => available,
    installed: (agent) => installed.has(agent),
    limits: () => limits,
    onLimits: () => {},
    onExhausted: () => {},
    onRunEnd: () => {},
    onChange: () => {},
    onSettled: () => {},
    maxIterations: () => 5,
    hasQueued: () => false,
    maxHandoffs: () => 0,
  });

  return { orch, calls, limits };
}

function noticesOf(orch: Orchestrator): string[] {
  return orch.conversation.messages.filter((m) => m.role === 'system').map((m) => messageText(m));
}

function makeAgentViews(overrides: Partial<Record<AgentId, Partial<AgentView>>> = {}): AgentView[] {
  return AGENT_IDS.map((id) => ({
    id,
    label: id === 'claude' ? 'Claude' : id === 'codex' ? 'Codex' : 'Gemini',
    installed: true,
    enabled: true,
    busy: false,
    models: [],
    ...overrides[id],
  }));
}

function makeMessage(partial: Partial<ChatMessage> & { kind?: MessageKind }): ChatMessage {
  return {
    id: partial.id ?? 'm1',
    role: partial.role ?? 'agent',
    agent: partial.agent ?? 'claude',
    kind: partial.kind,
    parts: partial.parts ?? [{ type: 'text', text: 'Nội dung' }],
    status: partial.status ?? 'done',
    createdAt: 1000,
    endedAt: 2000,
    ...partial,
  };
}

test('defaults and option ordering: auto, gemini, claude, codex', () => {
  assert.equal(DEFAULT_PREFS.teamLead, 'auto');
  assert.deepEqual([...TEAM_LEAD_OPTIONS], ['auto', 'gemini', 'claude', 'codex']);
});

test('quotaExhaustedReset: handles explicit exhaustion, >= 97% windows, and expired resets', () => {
  const now = 1_700_000_000;
  assert.deepEqual(quotaExhaustedReset(undefined, now), { exhausted: false });
  assert.deepEqual(quotaExhaustedReset({ fiveHour: { usedPercent: 86, resetsAt: now + 3600 }, updatedAt: now }, now), {
    exhausted: false,
  });
  assert.deepEqual(quotaExhaustedReset({ fiveHour: { usedPercent: 97, resetsAt: now + 3600 }, updatedAt: now }, now), {
    exhausted: true,
    resetsAt: now + 3600,
  });
  assert.deepEqual(quotaExhaustedReset({ weekly: { usedPercent: 99, resetsAt: now + 7200 }, updatedAt: now }, now), {
    exhausted: true,
    resetsAt: now + 7200,
  });
  assert.deepEqual(quotaExhaustedReset({ fiveHour: { usedPercent: 99, resetsAt: now - 10 }, updatedAt: now }, now), {
    exhausted: false,
  });
  assert.deepEqual(
    quotaExhaustedReset(
      {
        fiveHour: { usedPercent: 10, resetsAt: now + 1000 },
        exhausted: { until: now + 5000, message: 'quota reached' },
        updatedAt: now,
      },
      now,
    ),
    { exhausted: true, resetsAt: now + 5000 },
  );
});

test('orchestrator team lead: auto and explicit selection (including 86% usage)', async () => {
  const prev = locale();
  setLocale('vi');
  try {
    // 1. Auto (and omitted teamLead) selects Claude by default planning affinity with no fallback notice.
    for (const teamLead of ['auto', undefined] as const) {
      const { orch } = createFixture({});
      await orch.send('Xây tính năng mới', { ...DEFAULT_PREFS, mode: 'team', teamLead });
      const plan = orch.conversation.messages.find((m) => m.kind === 'plan');
      const report = orch.conversation.messages.find((m) => m.kind === 'report');
      assert.equal(plan?.agent, 'claude');
      assert.equal(report?.agent, 'claude');
      assert.deepEqual(noticesOf(orch), []);
    }

    // 2. Explicit Gemini (even at 86% soft usage, below 97%) and explicit Codex lead both plan and report.
    const future = Math.floor(Date.now() / 1000) + 3600;
    const gem = createFixture({
      limits: { gemini: { fiveHour: { usedPercent: 86, resetsAt: future }, updatedAt: 0 } },
    });
    await gem.orch.send('Xây tính năng mới', { ...DEFAULT_PREFS, mode: 'team', teamLead: 'gemini' });
    assert.equal(gem.orch.conversation.messages.find((m) => m.kind === 'plan')?.agent, 'gemini');
    assert.equal(gem.orch.conversation.messages.find((m) => m.kind === 'report')?.agent, 'gemini');
    assert.deepEqual(noticesOf(gem.orch), []);

    const cdx = createFixture({});
    await cdx.orch.send('Xây tính năng mới', { ...DEFAULT_PREFS, mode: 'team', teamLead: 'codex' });
    assert.equal(cdx.orch.conversation.messages.find((m) => m.kind === 'plan')?.agent, 'codex');
    assert.equal(cdx.orch.conversation.messages.find((m) => m.kind === 'report')?.agent, 'codex');
    assert.deepEqual(noticesOf(cdx.orch), []);
  } finally {
    setLocale(prev);
  }
});

test('orchestrator team lead: fallback and single chat notice when not installed, disabled, or out of quota', async () => {
  const prev = locale();
  try {
    // Not installed (vi)
    setLocale('vi');
    const missingVi = createFixture({ available: ['claude', 'codex'], installed: ['claude', 'codex'] });
    await missingVi.orch.send('Làm app', { ...DEFAULT_PREFS, mode: 'team', teamLead: 'gemini' });
    assert.equal(missingVi.orch.conversation.messages.find((m) => m.kind === 'plan')?.agent, 'claude');
    assert.equal(missingVi.orch.conversation.messages.find((m) => m.kind === 'report')?.agent, 'claude');
    assert.equal(noticesOf(missingVi.orch).length, 1);
    assert.match(noticesOf(missingVi.orch)[0], /Gemini.*chưa cài.*Claude/);

    // Not installed (en)
    setLocale('en');
    const missingEn = createFixture({ available: ['claude', 'codex'], installed: ['claude', 'codex'] });
    await missingEn.orch.send('Build app', { ...DEFAULT_PREFS, mode: 'team', teamLead: 'gemini' });
    assert.equal(noticesOf(missingEn.orch).length, 1);
    assert.match(noticesOf(missingEn.orch)[0], /Gemini.*not installed.*Claude/);

    // Disabled (installed=true, not in available)
    setLocale('vi');
    const disabled = createFixture({ available: ['claude', 'codex'], installed: ['claude', 'codex', 'gemini'] });
    await disabled.orch.send('Làm app', { ...DEFAULT_PREFS, mode: 'team', teamLead: 'gemini' });
    assert.equal(disabled.orch.conversation.messages.find((m) => m.kind === 'plan')?.agent, 'claude');
    assert.equal(disabled.orch.conversation.messages.find((m) => m.kind === 'report')?.agent, 'claude');
    assert.equal(noticesOf(disabled.orch).length, 1);
    assert.match(noticesOf(disabled.orch)[0], /Gemini.*đang tắt.*Claude/);

    // Out of quota via explicit exhausted.until (healthy() also emits the existing sittingOut notice)
    const future = Math.floor(Date.now() / 1000) + 7200;
    const exhausted = createFixture({
      limits: { gemini: { exhausted: { until: future, message: 'quota reached' }, updatedAt: 0 } },
    });
    await exhausted.orch.send('Làm app', { ...DEFAULT_PREFS, mode: 'team', teamLead: 'gemini' });
    assert.equal(exhausted.orch.conversation.messages.find((m) => m.kind === 'plan')?.agent, 'claude');
    assert.equal(exhausted.orch.conversation.messages.find((m) => m.kind === 'report')?.agent, 'claude');
    const exhaustedNotices = noticesOf(exhausted.orch);
    const exhaustedFallbacks = exhaustedNotices.filter((n) => n.startsWith('Trưởng nhóm đã chọn'));
    assert.equal(exhaustedNotices.some((n) => n.startsWith('Hết hạn mức, tạm nghỉ: Gemini')), true);
    assert.equal(exhaustedFallbacks.length, 1);
    assert.match(exhaustedFallbacks[0], /Gemini.*hết hạn mức.*\(.*\).*Claude/);

    // Out of quota via window usage >= 97%
    const highWin = createFixture({
      limits: { gemini: { fiveHour: { usedPercent: 98, resetsAt: future }, updatedAt: 0 } },
    });
    await highWin.orch.send('Làm app', { ...DEFAULT_PREFS, mode: 'team', teamLead: 'gemini' });
    assert.equal(highWin.orch.conversation.messages.find((m) => m.kind === 'plan')?.agent, 'claude');
    assert.equal(highWin.orch.conversation.messages.find((m) => m.kind === 'report')?.agent, 'claude');
    assert.equal(noticesOf(highWin.orch).length, 1);
    assert.match(noticesOf(highWin.orch)[0], /Gemini.*hết hạn mức.*Claude/);
  } finally {
    setLocale(prev);
  }
});

test('orchestrator team lead: mid-run quota exhaustion falls back for report with notice', async () => {
  const prev = locale();
  setLocale('vi');
  try {
    const future = Math.floor(Date.now() / 1000) + 3600;
    const h = createFixture({
      onRun: (agent, prompt, _idx, limits) => {
        if (prompt.includes('```team-status')) {
          return { ok: true, text: makeReportText('done', 'ok') };
        }
        if (prompt.includes('```team-plan')) {
          return {
            ok: true,
            text: makePlanText([{ id: 't1', title: 'Code', agent: 'codex', task: 'Do work' }]),
          };
        }
        // Exhaust Gemini right as the task finishes, before the lead's check.
        limits.gemini = { fiveHour: { usedPercent: 99, resetsAt: future }, updatedAt: 0 };
        return { ok: true, text: `${agent} finished` };
      },
    });
    await h.orch.send('Làm tính năng', { ...DEFAULT_PREFS, mode: 'team', teamLead: 'gemini' });
    const plan = h.orch.conversation.messages.find((m) => m.kind === 'plan');
    const report = h.orch.conversation.messages.find((m) => m.kind === 'report');
    assert.equal(plan?.agent, 'gemini');
    assert.equal(report?.agent, 'claude');
    assert.equal(noticesOf(h.orch).length, 1);
    assert.match(noticesOf(h.orch)[0], /Gemini.*hết hạn mức.*Claude/);
  } finally {
    setLocale(prev);
  }
});

test('orchestrator team lead: continueTeam honors selected lead and falls back with notice when unavailable', async () => {
  const prev = locale();
  setLocale('vi');
  try {
    const h = createFixture({
      available: ['claude', 'codex'],
      installed: ['claude', 'codex'],
      onRun: (_agent, prompt) => {
        if (prompt.includes('```team-status')) return { ok: true, text: makeReportText('continue', 'cần làm thêm') };
        if (prompt.includes('```team-plan')) {
          return { ok: true, text: makePlanText([{ id: 't1', title: 'Bước 1', agent: 'codex', task: 'Do it' }]) };
        }
        return { ok: true, text: 'done' };
      },
    });
    await h.orch.send('Mục tiêu', { ...DEFAULT_PREFS, mode: 'team', teamLead: 'codex', autopilot: false });
    const firstReport = h.orch.conversation.messages.find((m) => m.kind === 'report')!;
    assert.equal(firstReport.agent, 'codex');

    // Continue with selected lead 'codex' keeps codex.
    await h.orch.continueTeam(firstReport.id, { ...DEFAULT_PREFS, mode: 'team', teamLead: 'codex', autopilot: false });
    const plans = h.orch.conversation.messages.filter((m) => m.kind === 'plan');
    assert.equal(plans[1]?.agent, 'codex');
    assert.equal(noticesOf(h.orch).length, 0);

    // Continue with uninstalled 'gemini' falls back to existing lead selection (keeps previous lead 'codex') and posts a notice.
    const secondReport = h.orch.conversation.messages.filter((m) => m.kind === 'report').at(-1)!;
    await h.orch.continueTeam(secondReport.id, { ...DEFAULT_PREFS, mode: 'team', teamLead: 'gemini', autopilot: false });
    const plansAfter = h.orch.conversation.messages.filter((m) => m.kind === 'plan');
    assert.equal(plansAfter[2]?.agent, 'codex');
    assert.equal(noticesOf(h.orch).length, 1);
    assert.match(noticesOf(h.orch)[0], /Gemini.*chưa cài.*Codex/);
  } finally {
    setLocale(prev);
  }
});

test('UI: MessageView shows Trưởng nhóm / Team lead badge only on plan and report', () => {
  const prev = locale();
  try {
    assert.equal(isLeadMessage('plan'), true);
    assert.equal(isLeadMessage('report'), true);
    for (const kind of ['task', 'answer', 'review', 'fix', 'brainstorm', 'debate', 'synthesis'] as MessageKind[]) {
      assert.equal(isLeadMessage(kind), false);
    }

    setLocale('vi');
    for (const kind of ['plan', 'report'] as MessageKind[]) {
      const html = renderToStaticMarkup(
        React.createElement(MessageView, { message: makeMessage({ kind, agent: 'gemini' }), busy: false, canReview: true, outOfQuota: new Set<AgentId>() }),
      );
      assert.match(html, /class="lead-badge"/);
      assert.match(html, /Trưởng nhóm/);
    }
    for (const kind of ['task', 'answer', 'review', 'brainstorm', 'synthesis'] as MessageKind[]) {
      const html = renderToStaticMarkup(
        React.createElement(MessageView, { message: makeMessage({ kind }), busy: false, canReview: true, outOfQuota: new Set<AgentId>() }),
      );
      assert.equal(html.includes('lead-badge'), false, `kind=${kind} must not show lead-badge`);
    }

    setLocale('en');
    const planEn = renderToStaticMarkup(
      React.createElement(MessageView, { message: makeMessage({ kind: 'plan', agent: 'codex' }), busy: false, canReview: true, outOfQuota: new Set<AgentId>() }),
    );
    assert.match(planEn, /class="lead-badge"/);
    assert.match(planEn, /Team lead/);
  } finally {
    setLocale(prev);
  }
});

test('UI: Composer renders team lead picker only in team mode', () => {
  const prev = locale();
  setLocale('vi');
  try {
    const agents = makeAgentViews();
    const render = (prefs: Prefs) =>
      renderToStaticMarkup(React.createElement(Composer, { prefs, onPrefs: () => {}, agents, running: false, queue: [] }));

    assert.match(render({ ...DEFAULT_PREFS, mode: 'team', teamLead: 'auto' }), /Trưởng nhóm: Tự chọn/);
    assert.match(render({ ...DEFAULT_PREFS, mode: 'team', teamLead: 'gemini' }), /Trưởng nhóm: Gemini/);
    assert.equal(render({ ...DEFAULT_PREFS, mode: 'auto', teamLead: 'gemini' }).includes('Trưởng nhóm:'), false);
    assert.equal(render({ ...DEFAULT_PREFS, mode: 'brainstorm', teamLead: 'gemini' }).includes('Trưởng nhóm:'), false);
  } finally {
    setLocale(prev);
  }
});

test('controller: persists prefs.teamLead in globalState and echoes in ViewState', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dinoroom-lead-prefs-'));
  const origWs = vscode.mock.workspaceDir;
  const origSettings = vscode.mock.settings;
  const globalState = vscode.memento();
  const context: any = {
    subscriptions: [],
    extensionUri: vscode.Uri.file(resolve(__dirname, '..')),
    globalStorageUri: vscode.Uri.file(join(dir, 'global')),
    storageUri: vscode.Uri.file(join(dir, 'workspace')),
    globalState,
    workspaceState: vscode.memento(),
    secrets: vscode.secretStorage(),
  };

  try {
    mkdirSync(join(dir, 'ws'), { recursive: true });
    vscode.mock.workspaceDir = join(dir, 'ws');
    vscode.mock.settings = {
      'dinoroom.agents.claude.enabled': false,
      'dinoroom.agents.codex.enabled': false,
      'dinoroom.agents.gemini.enabled': false,
    };
    activate(context);
    const webview = vscode.fakeWebview();
    vscode.mock.viewProviders.get('dinoroom.chat').resolveWebviewView({ webview, onDidDispose: () => {} });
    const last = () => webview.posted.filter((m) => m.type === 'state').at(-1)?.state as ViewState | undefined;

    webview.send({ type: 'ready' });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(last()?.prefs.teamLead, 'auto');

    const nextPrefs: Prefs = { ...DEFAULT_PREFS, mode: 'team', teamLead: 'gemini' };
    webview.send({ type: 'prefs', prefs: nextPrefs });
    await new Promise((r) => setTimeout(r, 100));

    assert.equal(last()?.prefs.teamLead, 'gemini');
    assert.equal(globalState.get<Prefs>('dinoroom.prefs')?.teamLead, 'gemini');
  } finally {
    for (const d of context.subscriptions) d.dispose?.();
    vscode.mock.workspaceDir = origWs;
    vscode.mock.settings = origSettings;
    rmSync(dir, { recursive: true, force: true });
  }
});
