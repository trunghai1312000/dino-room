import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import { quotaExhaustedReset } from '../../core/quota';
import { AGENT_LABELS, EFFORT_PREF_OPTIONS, TEAM_LEAD_OPTIONS, type AgentId, type AgentView, type Autonomy, type ImageMime, type ImageUpload, type Mode, type Prefs, type Profile, type TeamLead } from '../../core/types';
import { t } from '../../i18n';
import { clampPopupLeft, cx } from '../util';
import { loadUiState, post, saveUiState } from '../vscode';
import { AgentAvatar } from './AgentAvatar';

export interface ComposerHandle {
  fill(text: string, mode?: Mode): void;
}

interface Props {
  prefs: Prefs;
  onPrefs: (p: Prefs) => void;
  agents: AgentView[];
  running: boolean;
  queue: string[];
}

interface MentionOption {
  id: string;
  label: string;
  hint: string;
  disabled?: boolean;
  aliases?: string[];
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const MODES: { id: Mode; icon: string }[] = [
  { id: 'auto', icon: 'sparkle' },
  { id: 'team', icon: 'organization' },
  { id: 'brainstorm', icon: 'lightbulb' },
];
const PROFILES: Profile[] = ['eco', 'balanced', 'max'];
const AUTONOMY: Autonomy[] = ['readonly', 'auto', 'full'];

interface PendingImage extends ImageUpload {
  localId: string;
  previewUrl: string;
}

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_MIMES = new Set<ImageMime>(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export const Composer = forwardRef<ComposerHandle, Props>(function Composer({ prefs, onPrefs, agents, running, queue }, ref) {
  const [text, setText] = useState(() => (loadUiState<{ draft: string }>().draft as string) ?? '');
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null);
  const [active, setActive] = useState(0);
  const [images, setImages] = useState<PendingImage[]>([]);
  const [imageError, setImageError] = useState<string | undefined>();
  const [dragOver, setDragOver] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useImperativeHandle(ref, () => ({
    fill(value, mode) {
      setText(value);
      if (mode && mode !== prefs.mode) onPrefs({ ...prefs, mode });
      requestAnimationFrame(() => {
        area.current?.focus();
        area.current?.setSelectionRange(value.length, value.length);
      });
    },
  }));

  useEffect(() => saveUiState({ draft: text }), [text]);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  useEffect(() => {
    const focus = () => area.current?.focus();
    window.addEventListener('focus', focus);
    focus();
    return () => window.removeEventListener('focus', focus);
  }, []);

  const s = t();
  const c = s.composer;
  const query = mention?.query.toLowerCase() ?? '';
  const allOptions: MentionOption[] = [
    ...agents.map((a) => ({
      id: a.id,
      label: a.label,
      hint: a.installed && a.enabled ? s.agents.taglines[a.id] : a.installed ? s.agents.disabled : s.agents.notInstalled,
      disabled: !a.installed || !a.enabled,
    })),
    { id: 'all', label: c.mentionAll, hint: c.mentionAllHint, aliases: ['tatca', 'alll', 'все', 'team', 'команда'] },
  ];
  const options = allOptions.filter(
    (o) =>
      !mention ||
      o.id.startsWith(query) ||
      o.label.toLowerCase().startsWith(query) ||
      !!o.aliases?.some((a) => a.startsWith(query)),
  );
  const teamLeadOptions: { id: TeamLead; label: string; title: string }[] = TEAM_LEAD_OPTIONS.map((id) => {
    if (id === 'auto') return { id, ...c.teamLeadAuto };
    const a = agents.find((x) => x.id === id);
    const unavailableStatus = !a || !a.installed
      ? s.agents.notInstalled
      : !a.enabled
        ? s.agents.disabled
        : quotaExhaustedReset(a.limits).exhausted
          ? s.agents.outOfQuota
          : undefined;
    return {
      id,
      label: AGENT_LABELS[id],
      title: unavailableStatus ? c.teamLeadFallbackHint(unavailableStatus) : s.agents.taglines[id],
    };
  });

  const updateMention = (value: string, caret: number) => {
    const m = /(?:^|\s)@([\p{L}\p{N}_-]*)$/u.exec(value.slice(0, caret));
    if (m) {
      setMention({ query: m[1], start: caret - m[1].length - 1 });
      setActive(0);
    } else {
      setMention(null);
    }
  };

  const insertMention = (opt: MentionOption) => {
    if (!mention || opt.disabled) return;
    const caret = area.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}@${opt.id} ${text.slice(caret)}`;
    setText(next);
    setMention(null);
    const pos = mention.start + opt.id.length + 2;
    requestAnimationFrame(() => area.current?.setSelectionRange(pos, pos));
  };

  const addFiles = (files: FileList | File[]) => {
    setImageError(undefined);
    const list = [...files];
    if (!list.length) return;
    const slots = Math.max(0, MAX_IMAGES - images.length);
    if (slots === 0) {
      setImageError(c.imageLimit);
      return;
    }
    if (list.length > slots) setImageError(c.imageLimit);
    for (const file of list.slice(0, slots)) {
      const mime = file.type as ImageMime;
      if (!ALLOWED_MIMES.has(mime)) {
        setImageError(c.imageUnsupported);
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        setImageError(c.imageTooLarge);
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const comma = result.indexOf(',');
        const data = comma >= 0 ? result.slice(comma + 1) : '';
        if (!data) return;
        const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        setImages((prev) =>
          prev.length >= MAX_IMAGES
            ? prev
            : [...prev, { localId, name: file.name || `image.${mime.split('/')[1]}`, mime, data, previewUrl: result }],
        );
      };
      reader.readAsDataURL(file);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted: File[] = [];
    for (const item of [...(e.clipboardData?.items ?? [])]) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) pasted.push(f);
      }
    }
    if (pasted.length) {
      e.preventDefault();
      addFiles(pasted);
    }
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if ([...(e.dataTransfer?.types ?? [])].includes('Files')) {
      e.preventDefault();
      setDragOver(true);
    }
  };

  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    setDragOver(false);
    const files = e.dataTransfer?.files;
    if (files?.length) {
      e.preventDefault();
      addFiles(files);
    }
  };

  const send = () => {
    const trimmed = text.trim();
    if (!trimmed && !images.length) return;
    const uploads: ImageUpload[] | undefined = images.length
      ? images.map(({ name, mime, data }) => ({ name, mime, data }))
      : undefined;
    post({ type: 'send', text: trimmed, prefs, images: uploads });
    setText('');
    setImages([]);
    setImageError(undefined);
    setMention(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(options[active]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    } else if (e.key === 'Escape' && running) {
      post({ type: 'stop' });
    }
  };

  return (
    <div className="composer">
      <div className="bar-inner">
      {queue.length > 0 && (
        <div className="queue">
          {queue.map((q, i) => (
            <div key={i} className="queue-item" title={q}>
              <i className="codicon codicon-clock" />
              <span>{q}</span>
              <button className="icon-button subtle" title={c.unqueue} onClick={() => post({ type: 'unqueue', index: i })}>
                <i className="codicon codicon-close" />
              </button>
            </div>
          ))}
        </div>
      )}

      {images.length > 0 && (
        <div className="composer-images">
          {images.map((img) => (
            <div key={img.localId} className="composer-image" title={img.name}>
              <img src={img.previewUrl} alt={img.name} />
              <button
                type="button"
                className="composer-image-remove"
                title={c.removeImage}
                aria-label={`${c.removeImage}: ${img.name}`}
                onClick={() => setImages((prev) => prev.filter((x) => x.localId !== img.localId))}
              >
                <i className="codicon codicon-close" />
              </button>
            </div>
          ))}
        </div>
      )}
      {imageError && (
        <div className="composer-image-error" role="alert">
          <i className="codicon codicon-warning" aria-hidden="true" /> {imageError}
        </div>
      )}

      <div
        className={cx('input-wrap', prefs.mode !== 'auto' && prefs.mode, dragOver && 'drag-over')}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        {mention && options.length > 0 && (
          <div className="mention-menu">
            {options.map((o, i) => (
              <button
                key={o.id}
                className={cx('mention-option', i === active && 'active', o.disabled && 'disabled')}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertMention(o);
                }}
                onMouseEnter={() => setActive(i)}
              >
                {o.id === 'all' ? (
                  <span className="avatar small all">
                    <i className="codicon codicon-organization" />
                  </span>
                ) : (
                  <AgentAvatar agent={o.id as AgentId} size="small" />
                )}
                <span className="mention-label">@{o.id}</span>
                <span className="mention-hint">{o.hint}</span>
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={area}
          value={text}
          rows={1}
          placeholder={c.placeholders[prefs.mode]}
          onChange={(e) => {
            setText(e.target.value);
            updateMention(e.target.value, e.target.selectionStart);
          }}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
          onBlur={() => setTimeout(() => setMention(null), 100)}
        />
        <div className="input-actions">
          <button
            type="button"
            className="icon-button subtle attach-button"
            title={c.attachImage}
            aria-label={c.attachImage}
            disabled={images.length >= MAX_IMAGES}
            onClick={() => fileInput.current?.click()}
          >
            <i className="codicon codicon-file-media" />
          </button>
          {running && (
            <button className="icon-button stop" title={c.stopAll} onClick={() => post({ type: 'stop' })}>
              <i className="codicon codicon-debug-stop" />
            </button>
          )}
          <button
            className="send-button"
            title={running ? c.queue : c.send}
            disabled={!text.trim() && !images.length}
            onClick={send}
          >
            <i className={cx('codicon', running ? 'codicon-history' : 'codicon-send')} />
          </button>
        </div>
      </div>

      <div className="toolbar">
        <div className="toolbar-group">
          <div className="segmented" role="radiogroup" aria-label={c.mode}>
            {MODES.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={prefs.mode === m.id}
                className={cx(prefs.mode === m.id && 'selected')}
                title={c.modes[m.id].title}
                onClick={() => onPrefs({ ...prefs, mode: m.id })}
              >
                <i className={`codicon codicon-${m.icon}`} />
                {c.modes[m.id].label}
              </button>
            ))}
          </div>
          {prefs.mode !== 'brainstorm' && (
            <button
              className={cx('picker-button', 'toggle', prefs.autopilot && 'on')}
              role="switch"
              aria-checked={prefs.autopilot}
              title={prefs.autopilot ? c.autopilotOn : c.autopilotOff}
              onClick={() => onPrefs({ ...prefs, autopilot: !prefs.autopilot })}
            >
              <i className={cx('codicon', prefs.autopilot ? 'codicon-sync' : 'codicon-debug-pause')} />
              {c.autopilot}
            </button>
          )}
          {prefs.mode === 'team' && (
            <Picker
              icon="star-full"
              value={prefs.teamLead ?? 'auto'}
              options={teamLeadOptions}
              onChange={(teamLead) => onPrefs({ ...prefs, teamLead })}
              label={c.teamLead}
              buttonPrefix={`${c.teamLead}: `}
            />
          )}
        </div>
        <div className="toolbar-group">
          <Picker
            icon="dashboard"
            value={prefs.profile}
            options={PROFILES.map((id) => ({ id, ...c.profiles[id] }))}
            onChange={(profile) => onPrefs({ ...prefs, profile })}
            label={c.profile}
          />
          <Picker
            icon="pulse"
            value={prefs.effort ?? 'auto'}
            options={EFFORT_PREF_OPTIONS.map((id) => ({ id, ...c.efforts[id] }))}
            onChange={(effort) => onPrefs({ ...prefs, effort })}
            label={c.effort}
            buttonPrefix={`${c.effort}: `}
          />
          <Picker
            icon={prefs.autonomy === 'readonly' ? 'lock' : prefs.autonomy === 'full' ? 'warning' : 'edit'}
            value={prefs.autonomy}
            options={AUTONOMY.map((id) => ({ id, ...c.autonomy[id] }))}
            onChange={(autonomy) => onPrefs({ ...prefs, autonomy })}
            label={c.access}
            danger={prefs.autonomy === 'full'}
          />
        </div>
      </div>
      </div>
    </div>
  );
});

/** Compact toolbar picker; the menu opens upwards and explains each option. */
function Picker<T extends string>({
  icon,
  value,
  options,
  onChange,
  label,
  buttonPrefix,
  danger,
}: {
  icon: string;
  value: T;
  options: { id: T; label: string; title: string }[];
  onChange: (v: T) => void;
  label: string;
  buttonPrefix?: string;
  danger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.id === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        requestAnimationFrame(() => buttonRef.current?.focus());
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useIsomorphicLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const wrap = ref.current;
      const menu = menuRef.current;
      if (!wrap || !menu) return;
      const pad = 8;
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const maxW = Math.max(0, Math.min(320, vw - pad * 2));
      menu.style.maxWidth = `${maxW}px`;
      menu.style.left = '0px';
      menu.style.right = 'auto';
      const wrapRect = wrap.getBoundingClientRect();
      const menuWidth = menu.getBoundingClientRect().width;
      menu.style.left = `${clampPopupLeft(wrapRect.left, menuWidth, vw, pad)}px`;
    };
    position();
    window.addEventListener('resize', position);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(position) : undefined;
    ro?.observe(document.documentElement);
    return () => {
      window.removeEventListener('resize', position);
      ro?.disconnect();
    };
  }, [open, options.length]);

  return (
    <div className={cx('picker', danger && 'danger', open && 'open')} ref={ref}>
      <button
        type="button"
        ref={buttonRef}
        className="picker-button"
        title={`${label}: ${current.title}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <i className={`codicon codicon-${icon}`} />
        {buttonPrefix}
        {current.label}
        <i className="codicon codicon-chevron-down chevron" />
      </button>
      {open && (
        <div className="picker-menu" ref={menuRef} role="listbox" aria-label={label}>
          <div className="picker-title">{label}</div>
          {options.map((o) => (
            <button
              type="button"
              key={o.id}
              role="option"
              aria-selected={o.id === value}
              className={cx('picker-option', o.id === value && 'selected')}
              onClick={() => {
                onChange(o.id);
                setOpen(false);
              }}
            >
              <i className={cx('codicon', o.id === value ? 'codicon-check' : 'codicon-blank')} />
              <span>
                <span className="picker-option-label">{o.label}</span>
                <span className="picker-option-desc">{o.title}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
