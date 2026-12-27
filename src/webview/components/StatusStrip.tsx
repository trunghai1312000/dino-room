import { useEffect, useRef, useState } from 'react';
import { AGENT_LABELS, messageText, type AgentId, type ChatMessage } from '../../core/types';
import { t } from '../../i18n';
import { cx, formatDuration } from '../util';
import { AgentAvatar } from './AgentAvatar';

export interface ActiveRunItem {
  messageId: string;
  agent?: AgentId;
  createdAt: number;
  status: 'routing' | 'streaming';
}

export interface AttentionItem {
  messageId: string;
  kind: 'error' | 'question';
  agent?: AgentId;
}

export interface StatusStripData {
  active: ActiveRunItem[];
  attention: AttentionItem[];
}

function endsWithQuestion(text: string): boolean {
  const withoutCode = text.replace(/```[\s\S]*?(?:```|$)/g, '');
  const lines = withoutCode
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('>'));
  const last = lines[lines.length - 1];
  if (!last) return false;
  return /\?["'”’)\]*_`]*$/.test(last);
}

function isErrorResolved(err: ChatMessage, later: ChatMessage[]): boolean {
  return later.some((other) => {
    if (other.role !== 'agent' || other.status !== 'done') return false;
    if (err.taskId && other.taskId === err.taskId) return true;
    if (other.replyTo !== err.replyTo || other.kind !== err.kind) return false;
    return other.agent === err.agent || !!err.outOfQuota;
  });
}

/**
 * Derives compact status strip state from the conversation:
 * - `active`: agents currently routing or streaming
 * - `attention`: blocked reports, unresolved errors, or a trailing question awaiting user input
 */
export function deriveStatusStrip(messages: ChatMessage[]): StatusStripData {
  const active: ActiveRunItem[] = [];
  for (const m of messages) {
    if (m.role === 'agent' && (m.status === 'streaming' || m.status === 'routing')) {
      active.push({ messageId: m.id, agent: m.agent, createdAt: m.createdAt, status: m.status });
    }
  }

  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      lastUserIdx = i;
      break;
    }
  }
  const turn = lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1) : messages;
  const attention: AttentionItem[] = [];
  let hasBlockedReport = false;

  for (let i = 0; i < turn.length; i++) {
    const m = turn[i];
    if (m.role !== 'agent') continue;
    if (m.kind === 'report' && m.teamStatus?.status === 'blocked') {
      attention.push({ messageId: m.id, kind: 'question', agent: m.agent });
      hasBlockedReport = true;
    } else if (m.status === 'error' && !isErrorResolved(m, turn.slice(i + 1))) {
      attention.push({ messageId: m.id, kind: 'error', agent: m.agent });
    }
  }

  if (active.length === 0 && !hasBlockedReport) {
    for (let i = turn.length - 1; i >= 0; i--) {
      const m = turn[i];
      if (m.role === 'agent' && m.status === 'done') {
        if (endsWithQuestion(messageText(m))) {
          attention.push({ messageId: m.id, kind: 'question', agent: m.agent });
        }
        break;
      }
    }
  }

  return { active, attention };
}

interface Props {
  messages: ChatMessage[];
  onJump: (messageId: string) => void;
}

/** Compact VS Code-native strip above the composer showing active runs and items needing user action. */
export function StatusStrip({ messages, onJump }: Props) {
  const { active, attention } = deriveStatusStrip(messages);
  const [now, setNow] = useState(() => Date.now());
  const cursorRef = useRef(0);

  useEffect(() => {
    if (active.length === 0) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active.length]);

  if (active.length === 0 && attention.length === 0) return null;

  const s = t().statusStrip;
  const hasError = attention.some((item) => item.kind === 'error');
  const jumpAttention = () => {
    const idx = cursorRef.current % attention.length;
    cursorRef.current = idx + 1;
    onJump(attention[idx].messageId);
  };

  return (
    <div className="status-strip" role="status" aria-live="polite">
      <div className="bar-inner status-strip-inner">
        {active.length > 0 && (
          <div className="status-strip-runs">
            {active.map((item) => {
              const name = item.agent ? AGENT_LABELS[item.agent] : s.routing;
              return (
                <button
                  key={item.messageId}
                  type="button"
                  className="status-strip-chip"
                  title={s.jumpRunning(name)}
                  onClick={() => onJump(item.messageId)}
                >
                  {item.agent ? (
                    <AgentAvatar agent={item.agent} size="small" className="pulse" />
                  ) : (
                    <i className="codicon codicon-loading codicon-modifier-spin" aria-hidden="true" />
                  )}
                  <span className="status-strip-time">{formatDuration(Math.max(0, now - item.createdAt))}</span>
                </button>
              );
            })}
          </div>
        )}
        {attention.length > 0 && (
          <button
            type="button"
            className={cx('status-strip-need', hasError && 'error')}
            title={s.jumpAttention}
            onClick={jumpAttention}
          >
            <i className={cx('codicon', hasError ? 'codicon-error' : 'codicon-warning')} aria-hidden="true" />
            <span>{attention.length > 1 ? s.needsYouCount(attention.length) : s.needsYou}</span>
          </button>
        )}
      </div>
    </div>
  );
}
