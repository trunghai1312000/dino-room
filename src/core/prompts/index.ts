import { locale } from '../../i18n';
import { en, type Prompts } from './en';
import { ru } from './ru';
import { vi } from './vi';

const PROMPTS = { en, ru, vi };

export const DEFAULT_USER_TITLE = 'CEO';

/** Agent instructions in the UI language, so plans, summaries and routing reasons come back in it too. */
export function prompts(): Prompts {
  return PROMPTS[locale()];
}

export function normalizeUserTitle(raw?: string): string {
  return (raw ?? '').trim() || DEFAULT_USER_TITLE;
}

/** Replaces standalone `CEO` mentions with the configured user title (no-op for default `CEO`). */
export function applyUserTitle(text: string, userTitle?: string): string {
  const title = normalizeUserTitle(userTitle);
  if (title === DEFAULT_USER_TITLE) return text;
  return text.replace(/\bCEO\b/g, () => title);
}

/** Built-in shared prompt template with placeholders intact, for editing/resetting in the UI. */
export function defaultSystemPromptTemplate(userTitle?: string): string {
  return applyUserTitle(prompts().teamBrief('{{agent}}', '{{others}}', '{{cwd}}'), userTitle);
}

/** Renders the shared team brief using a custom template (if provided) or the built-in one. */
export function renderTeamBrief(
  self: string,
  others: string,
  cwd: string,
  opts?: { systemPrompt?: string; userTitle?: string },
): string {
  const user = normalizeUserTitle(opts?.userTitle);
  const custom = opts?.systemPrompt?.trim();
  if (custom) {
    const vars: Record<string, string> = { agent: self, others, cwd, user };
    return custom.replace(/\{\{(agent|others|cwd|user)\}\}/g, (_, k: string) => vars[k] ?? '');
  }
  return applyUserTitle(prompts().teamBrief(self, others, cwd), user);
}
