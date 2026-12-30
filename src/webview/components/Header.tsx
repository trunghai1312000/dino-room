import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { exhaustedUntil } from '../../core/quota';
import type { AgentLimits, AgentView, LimitWindow, Prefs, TelegramView, ViewState } from '../../core/types';
import { TELEGRAM_FEATURE } from '../../host/telegram/feature';
import { formatReset, t } from '../../i18n';
import { compactQuota, cx, limitLevel, limitsTooltip, liveWindow, relativeTime } from '../util';
import { post } from '../vscode';
import { AgentAvatar } from './AgentAvatar';
import { PromptEditor } from './PromptEditor';

interface Props {
  state: ViewState;
  prefs: Prefs;
  onPrefs: (p: Prefs) => void;
}

export function Header({ state, prefs, onPrefs }: Props) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const { conversation, history } = state;
  const hasMessages = conversation.messages.length > 0;
  const s = t();
  const promptCustom = !!(
    state.promptSettings &&
    (state.promptSettings.systemPrompt.trim() || (state.promptSettings.userTitle && state.promptSettings.userTitle !== 'CEO'))
  );

  return (
    <header className="header">
      <div className="bar-inner">
      <div className="header-row">
        <button
          className="title-button"
          onClick={() => {
            setPromptOpen(false);
            setHistoryOpen((v) => !v);
          }}
          title={s.header.history}
        >
          <span className="title-text">{hasMessages ? conversation.title : s.newChat}</span>
          <i className={cx('codicon', historyOpen ? 'codicon-chevron-up' : 'codicon-chevron-down')} />
        </button>
        <div className="spacer" />
        {TELEGRAM_FEATURE && <TelegramButton view={state.telegram} />}
        <button className="icon-button" title={s.newChat} onClick={() => post({ type: 'newChat' })}>
          <i className="codicon codicon-add" />
        </button>
        {state.promptSettings && (
          <button
            type="button"
            className={cx('icon-button', 'prompt-trigger', promptCustom && 'active')}
            title={s.header.prompt}
            aria-expanded={promptOpen}
            onClick={() => {
              setHistoryOpen(false);
              setPromptOpen((v) => !v);
            }}
          >
            <i className="codicon codicon-note" />
          </button>
        )}
        <button className="icon-button" title={s.header.settings} onClick={() => post({ type: 'command', command: 'settings' })}>
          <i className="codicon codicon-settings-gear" />
        </button>
      </div>

      <div className="team-strip">
        {state.agents.map((a) => (
          <AgentPill
            key={a.id}
            agent={a}
            pinned={prefs.models?.[a.id]}
            onPin={(model) => onPrefs({ ...prefs, models: { ...prefs.models, [a.id]: model } })}
          />
        ))}
      </div>

      {historyOpen && (
        <HistoryMenu
          items={history}
          currentId={conversation.id}
          onClose={() => setHistoryOpen(false)}
        />
      )}
      {promptOpen && state.promptSettings && (
        <PromptEditor settings={state.promptSettings} onClose={() => setPromptOpen(false)} />
      )}
      </div>
    </header>
  );
}

function TelegramButton({ view }: { view: TelegramView }) {
  const s = t().telegram;
  const bot = view.bot ?? '';
  const title =
    view.state === 'on' ? s.viewOn(bot) : view.state === 'pairing' ? s.viewPairing(bot) : view.state === 'elsewhere' ? s.viewElsewhere(bot, view.window ?? '') : s.viewOff;
  return (
    <button className={cx('icon-button', 'telegram', view.state)} title={title} onClick={() => post({ type: 'command', command: 'telegram' })}>
      <i className="codicon codicon-device-mobile" />
    </button>
  );
}

function AgentPill({ agent, pinned, onPin }: { agent: AgentView; pinned?: string; onPin: (model: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const off = !agent.installed || !agent.enabled;
  const { agents: a, limits } = t();
  const status = !agent.installed ? a.notInstalled : !agent.enabled ? a.disabled : agent.busy ? a.working : a.ready;
  const until = exhaustedUntil(agent.limits);
  const compact = compactQuota(agent.limits, { fiveHours: limits.meterFiveHours, week: limits.meterWeek });
  const tooltip = [
    `${agent.label}${agent.version ? ` ${agent.version}` : ''} — ${status}`,
    !agent.installed && agent.error ? agent.error : '',
    until ? `${a.outOfQuota} (${formatReset(until)}): ${agent.limits?.exhausted?.message}` : '',
    agent.installed ? limitsTooltip(agent.limits) : '',
    pinned ? a.pinned(pinned) : '',
    off ? '' : a.clickForMenu,
  ]
    .filter(Boolean)
    .join('\n');

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  return (
    <div className={cx('agent-card', `agent-${agent.id}`, off && 'off', agent.busy && 'busy', !!until && 'out', open && 'open')} ref={cardRef}>
      <button
        type="button"
        ref={triggerRef}
        className="agent-card-face"
        title={open ? undefined : tooltip}
        aria-haspopup={off ? undefined : 'menu'}
        aria-expanded={off ? undefined : open}
        onClick={() => (off ? post({ type: 'command', command: agent.installed ? 'settings' : 'refresh' }) : setOpen((v) => !v))}
      >
        <div className="agent-card-top">
          <AgentAvatar agent={agent.id} size="small" />
          <span className="agent-card-name">{agent.label}</span>
          {pinned && <i className="codicon codicon-pinned agent-card-pin" />}
        </div>
        {off ? (
          <div className="agent-card-status">{status}</div>
        ) : until ? (
          <div className="agent-card-status quota">
            <i className="codicon codicon-error" /> {a.outOfQuota}
          </div>
        ) : (
          <>
            <div className={cx('pill-quota', compact.level)}>{compact.text}</div>
            <div className="meters">
              <Meter label={limits.meterFiveHours} w={agent.limits?.fiveHour} />
              <Meter label={limits.meterWeek} w={agent.limits?.weekly} />
            </div>
          </>
        )}
      </button>
      {open && <AgentMenu agent={agent} pinned={pinned} until={until} cardRef={cardRef} onPin={onPin} onClose={closeMenu} />}
    </div>
  );
}

/** Quota details block shown inside the menu so users can inspect full quota via click or keyboard. */
function MenuQuotaDetails({ limits, until }: { limits?: AgentLimits; until?: number }) {
  const { limits: l, agents: a } = t();
  const row = (label: string, w?: LimitWindow | null) => {
    if (w === null) {
      return (
        <div className="menu-quota-row">
          <span className="menu-quota-label">{label}</span>
          <span className="menu-quota-value">{l.meterNone}</span>
        </div>
      );
    }
    const live = liveWindow(w);
    if (!live) {
      return (
        <div className="menu-quota-row">
          <span className="menu-quota-label">{label}</span>
          <span className="menu-quota-value">?</span>
        </div>
      );
    }
    const left = Math.round(100 - Math.min(100, Math.max(0, live.usedPercent)));
    const level = limitLevel(live.usedPercent);
    const reset = live === w && w.resetsAt ? ` · ${formatReset(w.resetsAt)}` : '';
    return (
      <div className="menu-quota-row">
        <span className="menu-quota-label">{label}</span>
        <span className={cx('menu-quota-value', level)}>
          {l.meterLeft(left)}
          {reset && <span className="menu-quota-reset">{reset}</span>}
        </span>
      </div>
    );
  };
  return (
    <div className="menu-quota">
      <div className="picker-title">{a.quotaMenuTitle}</div>
      {until && (
        <div className="menu-quota-exhausted">
          <i className="codicon codicon-error" /> {a.outOfQuota} ({formatReset(until)})
        </div>
      )}
      {limits ? (
        <>
          {row(l.fiveHours, limits.fiveHour)}
          {row(l.week, limits.weekly)}
          <div className="menu-quota-updated">{l.updated(relativeTime(limits.updatedAt))}</div>
        </>
      ) : (
        <div className="menu-quota-row">
          <span className="menu-quota-value">? — {l.notYet}</span>
        </div>
      )}
    </div>
  );
}

/** The agent card's menu: quota details, pin a model, re-read the quota, put an agent marked as out of quota back to work. */
function AgentMenu({
  agent,
  pinned,
  until,
  cardRef,
  onPin,
  onClose,
}: {
  agent: AgentView;
  pinned?: string;
  until?: number;
  cardRef: React.RefObject<HTMLDivElement>;
  onPin: (model: string | undefined) => void;
  onClose: (restoreFocus?: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  const items = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])];

  useEffect(() => {
    items()[0]?.focus();
    const onDown = (e: MouseEvent) => {
      if (!cardRef.current?.contains(e.target as Node)) onClose(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose(true);
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (next && !cardRef.current?.contains(next)) onClose(false);
    };
    const card = cardRef.current;
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    card?.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      card?.removeEventListener('focusout', onFocusOut);
    };
  }, [cardRef, onClose]);

  const onMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const list = items();
    if (!list.length) return;
    const idx = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      list[(idx + 1 + list.length) % list.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      list[(idx - 1 + list.length) % list.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      list[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      list[list.length - 1]?.focus();
    }
  };

  const a = t().agents;
  const choose = (model: string | undefined) => {
    onPin(model);
    onClose(true);
  };
  const models = pinned && !agent.models.includes(pinned) ? [pinned, ...agent.models] : agent.models;
  return (
    <div className="picker-menu agent-menu" ref={ref} role="menu" aria-label={agent.label} onKeyDown={onMenuKeyDown}>
      <MenuQuotaDetails limits={agent.limits} until={until} />
      <div className="picker-separator" />
      <div className="picker-title">{a.modelMenu}</div>
      <button type="button" className="picker-option" role="menuitemradio" aria-checked={!pinned} onClick={() => choose(undefined)}>
        <i className={cx('codicon', pinned ? 'codicon-blank' : 'codicon-check')} />
        <span>
          <span className="picker-option-label">{a.modelAuto}</span>
          <span className="picker-option-desc">{a.modelAutoHint}</span>
        </span>
      </button>
      {models.map((m) => (
        <button key={m} type="button" className="picker-option" role="menuitemradio" aria-checked={pinned === m} onClick={() => choose(m)}>
          <i className={cx('codicon', pinned === m ? 'codicon-check' : 'codicon-blank')} />
          <span className="picker-option-label mono">{m}</span>
        </button>
      ))}
      <div className="picker-separator" />
      {until && (
        <button type="button" className="picker-option" role="menuitem" onClick={() => (post({ type: 'resetQuota', agent: agent.id }), onClose(true))}>
          <i className="codicon codicon-play" />
          <span>
            <span className="picker-option-label">{a.backToWork}</span>
            <span className="picker-option-desc">{a.backToWorkHint(formatReset(until))}</span>
          </span>
        </button>
      )}
      <button type="button" className="picker-option" role="menuitem" onClick={() => (post({ type: 'command', command: 'limits' }), onClose(true))}>
        <i className="codicon codicon-refresh" />
        <span className="picker-option-label">{a.refreshLimits}</span>
      </button>
    </div>
  );
}

/** Remaining share of one quota window, battery-style. `null`: the plan has no such window. */
function Meter({ label, w }: { label: string; w?: LimitWindow | null }) {
  const live = liveWindow(w);
  const left = live ? Math.round(100 - Math.min(100, Math.max(0, live.usedPercent))) : undefined;
  const level = live ? limitLevel(live.usedPercent) : undefined;
  const s = t().limits;
  return (
    <span className="meter">
      <span className="meter-label">{label}</span>
      <span className="meter-track">
        {w === null ? (
          <span className="meter-fill none" />
        ) : (
          left !== undefined && <span className={cx('meter-fill', level)} style={{ width: `${left}%` }} />
        )}
      </span>
      <span className={cx('meter-value', level)} title={w === null ? s.meterNone : left !== undefined ? s.meterLeft(left) : s.meterNoData}>
        {w === null ? '∞' : left !== undefined ? `${left}%` : '?'}
      </span>
    </span>
  );
}

function HistoryMenu({ items, currentId, onClose }: { items: ViewState['history']; currentId: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest('.title-button')) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const s = t();
  return (
    <div className="history-menu" ref={ref}>
      <button
        className="history-item new"
        onClick={() => {
          post({ type: 'newChat' });
          onClose();
        }}
      >
        <i className="codicon codicon-add" /> {s.newChat}
      </button>
      {items.length === 0 && <div className="history-empty">{s.header.historyEmpty}</div>}
      {items.map((h) => (
        <div key={h.id} className={cx('history-item', h.id === currentId && 'current')}>
          <button
            className="history-open"
            onClick={() => {
              post({ type: 'openChat', id: h.id });
              onClose();
            }}
          >
            <span className="history-title">{h.title}</span>
            <span className="history-time">{relativeTime(h.updatedAt)}</span>
          </button>
          <button className="icon-button subtle" title={s.header.delete} onClick={() => post({ type: 'deleteChat', id: h.id })}>
            <i className="codicon codicon-trash" />
          </button>
        </div>
      ))}
    </div>
  );
}
