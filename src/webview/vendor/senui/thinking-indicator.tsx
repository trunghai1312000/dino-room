// Thinking Indicator: a shimmering "Thinking" line for an AI reply that streams its reasoning underneath, folds into "Thought for 12s" when it ends, and opens again to show it.
// From SenUI (https://senui.app/components/thinking-indicator/). MIT.
// Adapted for React 18 & VS Code webview CSP: CSS moved to src/webview/styles.css using --vscode-* tokens.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';

const SPARK = 'M8 0c.6 4.2 3.8 7.4 8 8-4.2.6-7.4 3.8-8 8-.6-4.2-3.8-7.4-8-8 4.2-.6 7.4-3.8 8-8z';
const time = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);

export type ThinkingIndicatorProps = {
  /** The model is thinking now. Set it to false when the answer starts. */
  thinking?: boolean;
  /** Seconds it thought for. Left out, the indicator times it from thinking turning true to false. */
  seconds?: number;
  /** Shown while thinking. */
  label?: string;
  /** The line shown once it is done, given the seconds. */
  doneLabel?: (seconds?: number) => string;
  /** The reasoning text, shown when opened. While thinking it scrolls up as it grows. */
  children?: ReactNode;
  /** Shape beside the label while thinking. */
  variant?: 'dots' | 'pulse' | 'spark';
  /** Open when you hold the state yourself. */
  open?: boolean;
  /** Open at the start, when the indicator holds the state. */
  defaultOpen?: boolean;
  /** Called when the reader opens or closes it. */
  onOpenChange?: (open: boolean) => void;
  /** Colour of the shimmer and the shape. */
  color?: string;
  /** Speed of the shimmer and the shape. */
  speed?: number;
  /** Lines of reasoning left in view while it streams; older lines fade out above them. */
  rows?: number;
  className?: string;
  style?: CSSProperties;
};

export function ThinkingIndicator({
  thinking = true,
  seconds,
  label = 'Thinking',
  doneLabel = (s) => (s === undefined ? 'Thought' : `Thought for ${time(s)}`),
  children,
  variant = 'spark',
  open,
  defaultOpen = false,
  onOpenChange,
  color = 'currentColor',
  speed = 1,
  rows = 5,
  className,
  style,
}: ThinkingIndicatorProps) {
  const [inner, setInner] = useState(defaultOpen);
  const [took, setTook] = useState<number>();
  const start = useRef(0);
  const id = `sen-th${useId()}`;
  const shown = open ?? inner;
  const can = children !== undefined && children !== null && children !== '';

  useEffect(() => {
    if (thinking) {
      start.current = performance.now();
      return;
    }
    if (!start.current) return;
    // Done: keep how long it took, and fold the reasoning away.
    setTook(Math.max(1, Math.round((performance.now() - start.current) / 1000)));
    start.current = 0;
    setInner(false);
  }, [thinking]);

  const toggle = () => {
    setInner(!shown);
    onOpenChange?.(!shown);
  };
  const s = seconds ?? took;
  const spark = (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <g transform="translate(.5 2.5) scale(.82)">
        <path className="sen-th-big" d={SPARK} />
      </g>
      <g transform="translate(10.4 .2) scale(.36)">
        <path className="sen-th-small" d={SPARK} />
      </g>
    </svg>
  );
  const mark =
    !thinking || variant === 'spark' ? (
      spark
    ) : variant === 'dots' ? (
      <span className="sen-th-dots">
        <i />
        <i />
        <i />
      </span>
    ) : (
      <span className="sen-th-pulse" />
    );
  const head = (
    <>
      <span key={thinking ? 'a' : 'b'} className="sen-th-mark" data-live={thinking || undefined} aria-hidden="true">
        {mark}
      </span>
      <span key={thinking ? 'c' : 'd'} className="sen-th-label" aria-live="polite">
        {thinking ? label : doneLabel(s)}
      </span>
      {can && (
        <svg className="sen-th-chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M4.5 2.5L8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </>
  );
  return (
    <div
      className={`sen-th ${className ?? ''}`}
      data-live={thinking || undefined}
      style={{ '--sen-th-color': color, '--sen-th-t': `${1.8 / speed}s`, '--sen-th-rows': rows, ...style } as CSSProperties}
    >
      {can ? (
        <button type="button" className="sen-th-head" aria-expanded={shown} aria-controls={id} onClick={toggle}>
          {head}
        </button>
      ) : (
        <div className="sen-th-head">{head}</div>
      )}
      {can && (
        <div id={id} className="sen-th-body" data-open={shown || undefined} aria-hidden={!shown} hidden={!shown}>
          <div className="sen-th-clip">
            <div className="sen-th-text">
              <div>
                {children}
                {thinking && <i className="sen-th-caret" aria-hidden="true" />}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
