import { useEffect, useState } from 'react';
import { stripPlanBlock } from '../../core/plan';
import {
  AGENT_LABELS,
  type AgentId,
  type ChatMessage,
  type FileDiff,
  type MessageKind,
  type Part,
  type PlanTask,
  type RouteInfo,
  type TaskStatus,
  type TeamStatus,
  type ToolPart,
  messageText,
} from '../../core/types';
import { t } from '../../i18n';
import { cx, formatDuration, formatTokens, isFileTool } from '../util';
import { CodeDiff } from '../vendor/senui/code-diff';
import { RunBoard, type Run, type RunStatus } from '../vendor/senui/run-board';
import { ThinkingIndicator } from '../vendor/senui/thinking-indicator';
import { ToolSteps, type ToolStep } from '../vendor/senui/tool-steps';
import { post } from '../vscode';
import { AgentAvatar } from './AgentAvatar';
import { Markdown } from './Markdown';

const TEAM_STATUS_ICONS: Record<TeamStatus['status'], string> = {
  done: 'pass-filled',
  continue: 'sync',
  blocked: 'question',
};

const RUN_STATUS_MAP: Record<TaskStatus, RunStatus> = {
  pending: 'scheduled',
  running: 'running',
  done: 'done',
  error: 'failed',
  stopped: 'paused',
  skipped: 'paused',
};

interface Props {
  message: ChatMessage;
  /** Team or another message is running: actions that start work are disabled. */
  busy: boolean;
  canReview: boolean;
  /** Agents whose last run hit the quota: retrying their failed work goes to a colleague. */
  outOfQuota: ReadonlySet<AgentId>;
}

export const isLeadMessage = (kind?: MessageKind): boolean => kind === 'plan' || kind === 'report';

export function MessageView({ message, busy, canReview, outOfQuota }: Props) {
  if (message.role === 'user') return <UserMessage message={message} />;
  if (message.role === 'system') {
    return (
      <div className="notice">
        <i className="codicon codicon-info" /> {messageText(message)}
      </div>
    );
  }
  return <AgentMessage message={message} busy={busy} canReview={canReview} outOfQuota={outOfQuota} />;
}

function UserMessage({ message }: { message: ChatMessage }) {
  const text = messageText(message);
  return (
    <div className="msg user">
      <div className="bubble">
        {message.images && message.images.length > 0 && (
          <div className="msg-images">
            {message.images.map((img) => (
              <button
                key={img.id}
                type="button"
                className={img.previewUri ? 'msg-image-thumb' : 'msg-image-fallback'}
                title={img.name}
                onClick={() => post({ type: 'openFile', path: img.path })}
              >
                {img.previewUri ? (
                  <img src={img.previewUri} alt={img.name} />
                ) : (
                  <>
                    <i className="codicon codicon-file-media" aria-hidden="true" />
                    <span>{img.name}</span>
                  </>
                )}
              </button>
            ))}
          </div>
        )}
        {text && <Markdown text={text} />}
      </div>
    </div>
  );
}

function AgentMessage({ message: m, busy, canReview, outOfQuota }: Props) {
  const agent = m.agent;
  const live = m.status === 'streaming' || m.status === 'routing';
  const raw = messageText(m);
  // Plans and checks end with machine-readable blocks for the orchestrator; hide them while they stream too.
  const isPlan = m.kind === 'plan' || m.kind === 'report';
  const text = isPlan ? stripPlanBlock(raw) : raw;
  const parts = isPlan ? m.parts.map((p) => (p.type === 'text' ? { ...p, text: stripPlanBlock(p.text) } : p)) : m.parts;
  const s = t().message;
  const kindLabel = m.kind ? s.kinds[m.kind] : undefined;
  const collapsible = !live && (m.kind === 'brainstorm' || m.kind === 'debate') && text.length > 1400;
  const [expanded, setExpanded] = useState(false);

  return (
    <div className={cx('msg', 'agent', agent && `agent-${agent}`, m.kind === 'synthesis' && 'synthesis', m.status === 'error' && 'failed')}>
      <div className="msg-body">
        <div className="msg-head">
          {agent ? (
            <AgentAvatar agent={agent} size="small" className={live ? 'pulse' : undefined} />
          ) : (
            <div className={cx('avatar', 'small', live && 'pulse')}>
              <i className="codicon codicon-loading codicon-modifier-spin" />
            </div>
          )}
          <span className="msg-name">{agent ? AGENT_LABELS[agent] : s.router}</span>
          {isLeadMessage(m.kind) && (
            <span className="lead-badge">
              <i className="codicon codicon-star-full" />
              {s.leadBadge}
            </span>
          )}
          {kindLabel && <span className="kind-badge">{kindLabel}</span>}
          {m.route && <RouteChip route={m.route} />}
        </div>
        {m.subtitle && <div className="msg-subtitle">{m.subtitle}</div>}

        {m.status === 'routing' && (
          <ThinkingIndicator thinking variant="spark" label={s.routing} color="var(--accent)" />
        )}
        {m.route && (m.route.via === 'llm' || m.route.via === 'heuristic') && <RouteReason route={m.route} />}

        <div className={cx('msg-content', collapsible && !expanded && 'collapsed')}>
          <Parts parts={parts} live={live} />
        </div>
        {isPlan && live && raw.includes('```team-') && (
          <ThinkingIndicator
            thinking
            variant="dots"
            label={raw.includes('```team-plan') ? s.assigning : s.summing}
            color="var(--agent, var(--accent))"
          />
        )}
        {m.teamStatus && (
          <div className={cx('team-status', m.teamStatus.status)}>
            <i className={`codicon codicon-${TEAM_STATUS_ICONS[m.teamStatus.status]}`} />
            <b>{s.teamStatus[m.teamStatus.status]}</b>
            {m.teamStatus.reason && <span>— {m.teamStatus.reason}</span>}
          </div>
        )}
        {m.plan && <PlanCard tasks={m.plan} title={m.kind === 'report' ? s.nextIteration((m.iteration ?? 1) + 1) : undefined} />}
        {m.diffs && m.diffs.length > 0 && <DiffGroup diffs={m.diffs} />}
        {collapsible && (
          <button className="link-button" onClick={() => setExpanded((v) => !v)}>
            {expanded ? s.collapse : s.expand}
          </button>
        )}

        {m.status === 'streaming' && !text && !m.parts.some((p) => p.type === 'tool' && p.status === 'running') && (
          <ThinkingIndicator thinking variant="spark" label={s.thinking} color="var(--agent, var(--accent))" />
        )}
        {live && <Elapsed since={m.createdAt} />}

        {m.status === 'error' && (
          <div className="error-box">
            <i className="codicon codicon-error" />
            <span>{m.error || s.error}</span>
          </div>
        )}
        {m.status === 'stopped' && <div className="stopped">{s.stopped}</div>}

        {!live && <Footer m={m} busy={busy} canReview={canReview} text={text} handOver={!!m.agent && outOfQuota.has(m.agent)} />}
      </div>
    </div>
  );
}

function RouteChip({ route }: { route: RouteInfo }) {
  const s = t().message;
  const model = route.resolvedModel ?? route.model ?? s.route.defaultModel;
  const title = [
    `${s.route.model}: ${model}`,
    `${s.route.effort}: ${route.effort}`,
    `${s.route.tier}: ${s.tiers[route.tier]}${route.domain ? ` · ${s.route.domain}: ${s.domains[route.domain]}` : ''}`,
    `${s.route.access}: ${s.autonomy[route.autonomy]}`,
    `${s.route.reason}: ${route.reason}`,
  ].join('\n');
  return (
    <span className="route-chip" title={title}>
      {route.model ?? shortModel(model)} · {route.effort}
      {route.autonomy === 'readonly' && <i className="codicon codicon-lock" />}
    </span>
  );
}

function RouteReason({ route }: { route: RouteInfo }) {
  const s = t().message;
  return (
    <div className="route-reason">
      <i className={cx('codicon', route.via === 'llm' ? 'codicon-sparkle' : 'codicon-symbol-ruler')} />
      {s.tierTask(s.tiers[route.tier])}
      {route.domain && route.domain !== 'other' ? ` · ${s.domains[route.domain]}` : ''} — {route.reason}
    </div>
  );
}

function Parts({ parts, live }: { parts: Part[]; live: boolean }) {
  // Consecutive tool calls collapse into one group between paragraphs of text.
  const blocks: ({ kind: 'text'; text: string } | { kind: 'tools'; tools: ToolPart[] })[] = [];
  for (const p of parts) {
    if (p.type === 'text') {
      if (p.text.trim()) blocks.push({ kind: 'text', text: p.text });
    } else {
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'tools') last.tools.push(p);
      else blocks.push({ kind: 'tools', tools: [p] });
    }
  }
  return (
    <>
      {blocks.map((b, i) =>
        b.kind === 'text' ? <Markdown key={i} text={b.text} /> : <ToolGroup key={i} tools={b.tools} live={live && i === blocks.length - 1} />,
      )}
    </>
  );
}

function ToolGroup({ tools, live }: { tools: ToolPart[]; live: boolean }) {
  const [open, setOpen] = useState(live);
  useEffect(() => {
    if (live) setOpen(true);
  }, [live]);
  const running = tools.filter((t) => t.status === 'running');
  const failed = tools.filter((t) => t.status === 'error').length;
  const current = running[running.length - 1] ?? (live ? tools[tools.length - 1] : undefined);
  const s = t().message;

  const steps: ToolStep[] = tools.map((tool) => ({
    id: tool.id,
    status: tool.status === 'ok' ? 'done' : tool.status,
    title: tool.detail ? tool.detail : tool.name,
    tool: tool.detail ? tool.name : undefined,
    duration: tool.startedAt !== undefined && tool.endedAt !== undefined ? Math.max(0, tool.endedAt - tool.startedAt) : undefined,
    detail:
      tool.detail !== undefined
        ? isFileTool(tool.name)
          ? (
            <button type="button" className="tool-detail file-ref" onClick={() => post({ type: 'openFile', path: tool.detail! })}>
              {tool.detail}
            </button>
          )
          : tool.detail
        : undefined,
  }));

  return (
    <div className={cx('tool-group', open && 'open')}>
      <button type="button" className="tool-summary" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <i className={cx('codicon', open ? 'codicon-chevron-down' : 'codicon-chevron-right')} />
        {current ? (
          <>
            <i className="codicon codicon-loading codicon-modifier-spin" />
            <span className="tool-name">{current.name}</span>
            {current.detail && <span className="tool-detail">{current.detail}</span>}
          </>
        ) : (
          <span>
            {s.tools(tools.length)}
            {failed > 0 && <span className="tool-failed"> · {s.toolsFailed(failed)}</span>}
          </span>
        )}
      </button>
      {open && (
        <div className="tool-steps-wrap">
          <ToolSteps steps={steps} color="var(--agent, var(--accent))" dense statusText={s.toolStatus} label={s.tools(tools.length)} />
        </div>
      )}
    </div>
  );
}

function DiffGroup({ diffs }: { diffs: FileDiff[] }) {
  const [open, setOpen] = useState(false);
  const [openFiles, setOpenFiles] = useState<Set<string>>(() => (diffs.length === 1 ? new Set([diffs[0].path]) : new Set()));
  const s = t().message.diff;
  const totalAdded = diffs.reduce((sum, d) => sum + d.added, 0);
  const totalRemoved = diffs.reduce((sum, d) => sum + d.removed, 0);
  const toggleFile = (path: string) =>
    setOpenFiles((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  return (
    <div className={cx('diff-group', open && 'open')}>
      <button type="button" className="diff-summary" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <i className={cx('codicon', open ? 'codicon-chevron-down' : 'codicon-chevron-right')} />
        <i className="codicon codicon-diff" />
        <span className="diff-summary-label">{s.filesChanged(diffs.length)}</span>
        <span className="diff-summary-stat">
          <span className="add">+{totalAdded}</span>
          <span className="del">−{totalRemoved}</span>
        </span>
      </button>
      {open && (
        <div className="diff-list">
          {diffs.map((d) => {
            const expanded = diffs.length === 1 || openFiles.has(d.path);
            if (diffs.length === 1) {
              return (
                <CodeDiff
                  key={d.path}
                  before={d.before}
                  after={d.after}
                  filename={d.path}
                  wrap={false}
                  labels={s}
                  onCopy={(text) => post({ type: 'copy', text })}
                  onOpenFile={(path) => post({ type: 'openFile', path })}
                />
              );
            }
            return (
              <div key={d.path} className="diff-file">
                <button type="button" className="diff-file-head" aria-expanded={expanded} onClick={() => toggleFile(d.path)}>
                  <i className={cx('codicon', expanded ? 'codicon-chevron-down' : 'codicon-chevron-right')} />
                  <span className="diff-file-path" title={d.path}>
                    {d.path}
                  </span>
                  <span className="diff-summary-stat">
                    <span className="add">+{d.added}</span>
                    <span className="del">−{d.removed}</span>
                  </span>
                </button>
                {expanded && (
                  <CodeDiff
                    before={d.before}
                    after={d.after}
                    filename={d.path}
                    wrap={false}
                    labels={s}
                    onCopy={(text) => post({ type: 'copy', text })}
                    onOpenFile={(path) => post({ type: 'openFile', path })}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function PlanCard({ tasks, title }: { tasks: PlanTask[]; title?: string }) {
  const s = t().message;
  const done = tasks.filter((task) => task.status === 'done').length;
  const runs: Run[] = tasks.map((task, i) => {
    const deps = task.dependsOn.map((d) => tasks.findIndex((x) => x.id === d) + 1).filter((n) => n > 0);
    return {
      id: task.id,
      title: `${i + 1}. ${task.title}`,
      status: RUN_STATUS_MAP[task.status],
      note: [AGENT_LABELS[task.agent], task.scope, deps.length ? s.after(deps.join(', ')) : ''].filter(Boolean).join(' · '),
      startedAt: task.startedAt,
    };
  });
  const msgById = new Map(tasks.map((task) => [task.id, task.messageId]));
  return (
    <RunBoard
      runs={runs}
      title={`${title ?? s.teamTasks} · ${done}/${tasks.length}`}
      labels={s.runBoard}
      needsFirst={false}
      onOpen={(run) => {
        const msgId = msgById.get(run.id);
        if (msgId) document.getElementById(`msg-${msgId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }}
    />
  );
}

function Footer({ m, busy, canReview, text, handOver }: { m: ChatMessage; busy: boolean; canReview: boolean; text: string; handOver: boolean }) {
  const actions: { icon: string; label: string; title: string; run: () => void; primary?: boolean }[] = [];
  const s = t().message;
  const a = s.actions;
  // Plans, reviews and summaries are about other work; plan tasks and the report keep their own brief.
  const work = m.kind !== 'synthesis' && m.kind !== 'review' && m.kind !== 'plan';
  const redoable = work && m.kind !== 'task' && m.kind !== 'report';

  if (m.status === 'error' || m.status === 'stopped') {
    // Mirrors the host: discussions stay with their author, other work goes to a colleague with quota left.
    const elsewhere = handOver && m.kind !== 'brainstorm' && m.kind !== 'debate' && m.kind !== 'fix';
    const retry = elsewhere ? a.retryElsewhere(AGENT_LABELS[m.agent!]) : a.retry;
    actions.push({ icon: elsewhere ? 'arrow-swap' : 'refresh', ...retry, run: () => post({ type: 'rerun', id: m.id, stronger: false }), primary: true });
  }
  if (m.status === 'done') {
    if (m.kind === 'review') {
      actions.push({ icon: 'tools', ...a.fix, run: () => post({ type: 'fix', id: m.id }), primary: true });
    }
    if (m.kind === 'report' && m.goal && m.teamStatus?.status !== 'done') {
      const id = m.id;
      const ready = m.plan?.length && m.plan.every((t) => t.status === 'pending');
      actions.push({
        icon: 'debug-continue',
        label: a.continue.label,
        title: ready ? a.continueReady : a.continue.title,
        run: () => post({ type: 'continueTeam', id }),
        primary: m.teamStatus?.status === 'continue',
      });
    }
    if (m.kind === 'synthesis' && m.round) {
      const round = m.round;
      actions.push({ icon: 'comment-discussion', ...a.debate, run: () => post({ type: 'debate', round }) });
    }
    if (work && canReview) {
      actions.push({ icon: 'eye', ...a.review, run: () => post({ type: 'review', id: m.id }) });
    }
    if (redoable && m.route && m.route.tier !== 'critical') {
      actions.push({ icon: 'arrow-up', ...a.stronger, run: () => post({ type: 'rerun', id: m.id, stronger: true }) });
    }
  }

  return (
    <div className="msg-footer">
      <div className="msg-actions">
        {actions.map((a) => (
          <button key={a.label} className={cx('action', a.primary && 'primary')} title={a.title} disabled={busy} onClick={a.run}>
            <i className={`codicon codicon-${a.icon}`} />
            {a.label}
          </button>
        ))}
        {text && <CopyButton text={text} />}
      </div>
      <div className="msg-stats">
        {m.usage && (
          <span title={s.tokens}>
            {formatTokens(m.usage.input)} → {formatTokens(m.usage.output)}
          </span>
        )}
        {m.endedAt && <span>{formatDuration(m.endedAt - m.createdAt)}</span>}
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="action"
      title={t().message.copyAnswer}
      onClick={() => {
        post({ type: 'copy', text });
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
    >
      <i className={cx('codicon', done ? 'codicon-check' : 'codicon-copy')} />
    </button>
  );
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <div className="elapsed">{formatDuration(now - since)}</div>;
}

function shortModel(model: string): string {
  return model.replace(/^claude-/, '');
}

export function RoundHeader({ kind, agents }: { kind: MessageKind; agents: string[] }) {
  return (
    <div className="round-header">
      <span className="round-line" />
      <span className="round-label">
        <i className={cx('codicon', kind === 'debate' ? 'codicon-comment-discussion' : 'codicon-lightbulb')} />
        {t().message.kinds[kind === 'debate' ? 'debate' : 'brainstorm']} · {agents.join(', ')}
      </span>
      <span className="round-line" />
    </div>
  );
}
