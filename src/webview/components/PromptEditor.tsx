import { useEffect, useRef, useState } from 'react';
import { DEFAULT_USER_TITLE } from '../../core/prompts';
import type { PromptSettings } from '../../core/types';
import { t } from '../../i18n';
import { post } from '../vscode';

interface Props {
  settings: PromptSettings;
  onClose: () => void;
}

const PLACEHOLDERS = ['{{agent}}', '{{others}}', '{{cwd}}', '{{user}}'] as const;

/** Compact popover inside the header to customize the shared team prompt and user title. */
export function PromptEditor({ settings, onClose }: Props) {
  const [userTitle, setUserTitle] = useState(settings.userTitle || DEFAULT_USER_TITLE);
  const [systemPrompt, setSystemPrompt] = useState(settings.systemPrompt || settings.defaultSystemPrompt);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setUserTitle(settings.userTitle || DEFAULT_USER_TITLE);
    setSystemPrompt(settings.systemPrompt || settings.defaultSystemPrompt);
  }, [settings.userTitle, settings.systemPrompt, settings.defaultSystemPrompt]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest('.prompt-trigger')) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const s = t().promptEditor;
  const isCustom = !!settings.systemPrompt.trim() || (settings.userTitle && settings.userTitle !== DEFAULT_USER_TITLE);

  const save = () => {
    post({
      type: 'savePromptSettings',
      userTitle: userTitle.trim() || DEFAULT_USER_TITLE,
      systemPrompt,
    });
    onClose();
  };

  const reset = () => {
    post({ type: 'savePromptSettings', userTitle: DEFAULT_USER_TITLE, systemPrompt: '' });
    onClose();
  };

  return (
    <div className="prompt-menu" ref={ref} role="dialog" aria-label={s.title}>
      <div className="prompt-head">
        <span className="prompt-title">{s.title}</span>
        {isCustom && <span className="prompt-badge">{s.customizedBadge}</span>}
      </div>

      <label className="prompt-field">
        <span>{s.userTitleLabel}</span>
        <input
          type="text"
          className="prompt-input"
          value={userTitle}
          placeholder={s.userTitlePlaceholder}
          onChange={(e) => setUserTitle(e.target.value)}
        />
      </label>

      <label className="prompt-field">
        <span>{s.systemPromptLabel}</span>
        <textarea
          className="prompt-textarea"
          rows={7}
          value={systemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
        />
      </label>

      <div className="prompt-hints">
        <span>{s.placeholdersHint}</span>{' '}
        {PLACEHOLDERS.map((p) => (
          <code key={p}>{p}</code>
        ))}
      </div>

      <div className="prompt-note">
        <i className="codicon codicon-info" aria-hidden="true" />
        <span>{s.newSessionNote}</span>
      </div>

      <div className="prompt-actions">
        <button type="button" className="action" onClick={reset}>
          {s.reset}
        </button>
        <div className="spacer" />
        <button type="button" className="action" onClick={onClose}>
          {s.cancel}
        </button>
        <button type="button" className="primary-button prompt-save" onClick={save}>
          {s.save}
        </button>
      </div>
    </div>
  );
}
