// Brand SVG logos from vnlogos (https://github.com/RinNguyens/vnlogos). MIT License.
import type { AgentId } from '../../core/types';
import claudeSvg from '../vendor/vnlogos/claude.svg';
import codexSvg from '../vendor/vnlogos/codex.svg';
import geminiSvg from '../vendor/vnlogos/google-gemini.svg';
import { cx } from '../util';

const toDataUri = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
const CLAUDE_URI = toDataUri(claudeSvg);
const GEMINI_URI = toDataUri(geminiSvg);
// Codex is a single-path glyph: render inline with `currentColor` so it adapts to Dark and Light themes.
const CODEX_PATH = /\bd="([^"]+)"/.exec(codexSvg)?.[1] ?? '';

export function AgentAvatar({
  agent,
  size = 'medium',
  className,
  title,
}: {
  agent: AgentId;
  size?: 'small' | 'medium' | 'large';
  className?: string;
  title?: string;
}) {
  return (
    <span className={cx('avatar', 'logo-avatar', size !== 'medium' && size, `agent-${agent}`, className)} title={title}>
      {agent === 'codex' ? (
        <svg className="agent-logo" viewBox="0 0 256 256" aria-hidden="true">
          <path fill="currentColor" d={CODEX_PATH} />
        </svg>
      ) : (
        <img className="agent-logo" src={agent === 'claude' ? CLAUDE_URI : GEMINI_URI} alt="" aria-hidden="true" />
      )}
    </span>
  );
}
