// Tool Steps: the tool calls an agent makes, one row each, moving from waiting to running to done or failed, with how long each took and its details folded underneath.
// From SenUI (https://senui.app/components/tool-steps/). MIT.
// Adapted for React 18 & VS Code webview CSP: CSS moved to src/webview/styles.css using --vscode-* tokens.
import { useId, useState, type CSSProperties, type ReactNode } from 'react';

export type ToolStatus = 'pending' | 'running' | 'done' | 'error';
export type ToolStep = {
  id: string | number;
  /** What the step does, in words: "Search the web". */
  title: ReactNode;
  status: ToolStatus;
  /** Name of the tool, shown small beside the title: "web_search". */
  tool?: string;
  /** Milliseconds it took. Shown once known. */
  duration?: number;
  /** Input, output or error, shown when the row is opened. */
  detail?: ReactNode;
};

const ms = (t: number) =>
  t < 1000 ? `${Math.round(t)}ms` : t < 60000 ? `${(t / 1000).toFixed(1)}s` : `${Math.floor(t / 60000)}m ${Math.round((t % 60000) / 1000)}s`;

export type ToolStepsProps = {
  /** The calls, in the order they were made. */
  steps: ToolStep[];
  /** Colour of the spinner, the ticks and the line between finished steps. */
  color?: string;
  /** Less room between rows. */
  dense?: boolean;
  /** Ids of the rows open at the start. */
  defaultOpen?: (string | number)[];
  /** Words a screen reader hears for each status. */
  statusText?: Record<ToolStatus, string>;
  /** What a screen reader calls the list. */
  label?: string;
  className?: string;
  style?: CSSProperties;
};

export function ToolSteps({
  steps,
  color = 'currentColor',
  dense = false,
  defaultOpen = [],
  statusText = { pending: 'Waiting', running: 'Running', done: 'Done', error: 'Failed' },
  label = 'Steps',
  className,
  style,
}: ToolStepsProps) {
  const [open, setOpen] = useState(() => new Set(defaultOpen));
  const uid = `sen-ts${useId()}`;
  const flip = (id: string | number) =>
    setOpen((o) => {
      const n = new Set(o);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  return (
    <ol
      className={`sen-ts ${className ?? ''}`}
      aria-label={label}
      aria-live="polite"
      style={{ '--sen-ts-color': color, '--sen-ts-gap': dense ? '4px' : '12px', ...style } as CSSProperties}
    >
      {steps.map((s, i) => {
        const can = s.detail !== undefined && s.detail !== null;
        const shown = can && open.has(s.id);
        const id = `${uid}-${i}`;
        const head = (
          <>
            <span className="sen-ts-title">{s.title}</span>
            <span className="sen-ts-sr">{statusText[s.status]}</span>
            {s.tool && <code className="sen-ts-tool">{s.tool}</code>}
            {s.duration !== undefined && s.status !== 'running' && s.status !== 'pending' && (
              <span key={s.status} className="sen-ts-time">
                {ms(s.duration)}
              </span>
            )}
            {can && (
              <svg className="sen-ts-chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <path d="M4.5 2.5L8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </>
        );
        return (
          <li key={s.id} className="sen-ts-step" data-s={s.status}>
            <span key={s.status} className="sen-ts-icon" aria-hidden="true">
              {s.status === 'pending' ? (
                <span className="sen-ts-wait" />
              ) : s.status === 'running' ? (
                <span className="sen-ts-spin" />
              ) : s.status === 'done' ? (
                <svg width="20" height="20" viewBox="0 0 20 20">
                  <circle cx="10" cy="10" r="9" fill="currentColor" opacity=".14" />
                  <path
                    className="sen-ts-check"
                    d="M6 10.3l2.7 2.7L14 7.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 20 20">
                  <circle cx="10" cy="10" r="9" fill="currentColor" opacity=".14" />
                  <path d="M7 7l6 6M13 7l-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              )}
            </span>
            <div className="sen-ts-main">
              {can ? (
                <button type="button" className="sen-ts-head" aria-expanded={shown} aria-controls={id} onClick={() => flip(s.id)}>
                  {head}
                </button>
              ) : (
                <div className="sen-ts-head">{head}</div>
              )}
              {can && (
                <div id={id} className="sen-ts-body" data-open={shown || undefined} aria-hidden={!shown} hidden={!shown}>
                  <div className="sen-ts-clip">
                    <div className="sen-ts-detail">{s.detail}</div>
                  </div>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
