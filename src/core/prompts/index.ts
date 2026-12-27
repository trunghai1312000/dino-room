import { locale } from '../../i18n';
import { en, type Prompts } from './en';
import { ru } from './ru';
import { vi } from './vi';

const PROMPTS = { en, ru, vi };

/** Agent instructions in the UI language, so plans, summaries and routing reasons come back in it too. */
export function prompts(): Prompts {
  return PROMPTS[locale()];
}
