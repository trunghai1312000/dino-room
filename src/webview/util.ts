import type { AgentId, AgentLimits, LimitWindow } from '../core/types';
import { formatReset, t } from '../i18n';

export { formatDuration, formatTokens } from '../i18n';

/** Avatar initials. */
export const AGENT_SHORT: Record<AgentId, string> = { claude: 'Cl', codex: 'Cx', gemini: 'Gm' };

export function relativeTime(ts: number, now = Date.now()): string {
  const { time, dateLocale } = t();
  const diff = now - ts;
  if (diff < 60_000) return time.justNow;
  if (diff < 3_600_000) return time.minutesAgo(Math.floor(diff / 60_000));
  const d = new Date(ts);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now - 86_400_000);
  if (d.toDateString() === yesterday.toDateString()) return time.yesterday;
  return d.toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' });
}

/** A window whose reset time has passed is effectively empty again. */
export function liveWindow(w?: LimitWindow | null): LimitWindow | undefined {
  if (!w) return undefined;
  if (w.resetsAt && w.resetsAt * 1000 < Date.now()) return { usedPercent: 0 };
  return w;
}

export function limitLevel(usedPct: number): 'ok' | 'warn' | 'high' {
  const left = Math.round(100 - Math.min(100, Math.max(0, usedPct)));
  return left < 20 ? 'high' : left < 30 ? 'warn' : 'ok';
}

/**
 * Compact pill quota string showing the lowest remaining window with its window label
 * (e.g. "5h 42%" or "tuần 18%"). Returns "?" when no quota data has been read yet (never "0%").
 */
export function compactQuota(
  l: AgentLimits | undefined,
  labels: { fiveHours: string; week: string },
): { text: string; level?: 'ok' | 'warn' | 'high' } {
  if (!l) return { text: '?' };
  const candidates: { label: string; left: number; usedPercent: number }[] = [];
  const push = (label: string, w?: LimitWindow | null) => {
    const live = liveWindow(w);
    if (!live) return;
    candidates.push({
      label,
      left: Math.round(100 - Math.min(100, Math.max(0, live.usedPercent))),
      usedPercent: live.usedPercent,
    });
  };
  push(labels.fiveHours, l.fiveHour);
  push(labels.week, l.weekly);
  if (!candidates.length) return { text: '?' };
  const chosen = candidates.reduce((best, cur) => (cur.left < best.left ? cur : best));
  return { text: `${chosen.label} ${chosen.left}%`, level: limitLevel(chosen.usedPercent) };
}

export function limitsTooltip(l?: AgentLimits): string {
  const { limits } = t();
  if (!l) return limits.notYet;
  const part = (name: string, w?: LimitWindow | null) => {
    if (w === null) return limits.noWindow(name);
    const live = liveWindow(w);
    if (!live) return limits.noData(name);
    const reset = live === w && w.resetsAt ? ` (${formatReset(w.resetsAt)})` : '';
    return `${limits.left(name, Math.round(100 - live.usedPercent))}${reset}`;
  };
  return [part(limits.fiveHours, l.fiveHour), part(limits.week, l.weekly), limits.updated(relativeTime(l.updatedAt))].join('\n');
}

const TOOL_ICONS: [RegExp, string][] = [
  [/^(read|view)/i, 'file'],
  [/(edit|write|patch|notebook)/i, 'edit'],
  [/(bash|shell|command|exec)/i, 'terminal'],
  [/(grep|glob|search|find)/i, 'search'],
  [/web/i, 'globe'],
  [/(task|agent)/i, 'person'],
  [/(todo|plan)/i, 'checklist'],
];

export function toolIcon(name: string): string {
  if (/websearch|webfetch/i.test(name)) return 'globe';
  return TOOL_ICONS.find(([re]) => re.test(name))?.[1] ?? 'tools';
}

export const isFileTool = (name: string) => /^(read|edit|write|multiedit|notebookedit)$/i.test(name);

export function cx(...names: (string | false | undefined | null)[]): string {
  return names.filter(Boolean).join(' ');
}

/**
 * Computes a horizontal `left` offset (relative to `anchorLeft`) so a popup of width `menuWidth`
 * stays strictly inside `[pad, viewportWidth - pad]`.
 */
export function clampPopupLeft(
  anchorLeft: number,
  menuWidth: number,
  viewportWidth: number,
  pad = 8,
): number {
  const maxWidth = Math.max(0, viewportWidth - pad * 2);
  const w = Math.min(menuWidth, maxWidth);
  let left = anchorLeft;
  if (left + w > viewportWidth - pad) left = viewportWidth - pad - w;
  if (left < pad) left = pad;
  return Math.round(left - anchorLeft);
}
