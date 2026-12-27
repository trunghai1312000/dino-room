// Run Board: the jobs an AI agent is working through, one row each with a status that carries its colour, a live clock on what is running, and the ones that need you pulled to the top.
// From SenUI (https://senui.app/components/run-board/). MIT.
// Adapted for React 18 & VS Code webview CSP: CSS moved to src/webview/styles.css using --vscode-* tokens.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export type RunStatus = 'running' | 'wait' | 'done' | 'failed' | 'scheduled' | 'paused';

export type Run = {
  id: string;
  title: string;
  status: RunStatus;
  /** Quiet line under the title: why it failed, when it runs. */
  note?: string;
  /** For running jobs: when they started (ms since epoch). The row counts up from it. */
  startedAt?: number;
  /** 0 to 1, drawn in the rail. Running jobs without it show a moving rail. */
  progress?: number;
};

export type RunBoardProps = {
  runs: Run[];
  /** Heading of the board. */
  title?: ReactNode;
  /** Called with a run when its row is clicked or chosen with Enter. */
  onOpen?: (run: Run) => void;
  /** Colours of each status. */
  colors?: Partial<Record<RunStatus, string>>;
  /** Words of each status and of the tabs, for other languages. */
  labels?: Partial<Record<RunStatus | 'all' | 'needs' | 'none' | 'runs', string>>;
  /** Put jobs that wait for you first. */
  needsFirst?: boolean;
  className?: string;
  style?: CSSProperties;
};

const COLORS: Record<RunStatus, string> = {
  running: 'var(--accent)',
  wait: 'var(--warn)',
  done: 'var(--ok)',
  failed: 'var(--bad)',
  scheduled: 'var(--c-gemini)',
  paused: 'var(--muted)',
};
const LABELS = {
  running: 'Running',
  wait: 'Needs you',
  done: 'Done',
  failed: 'Failed',
  scheduled: 'Scheduled',
  paused: 'Paused',
  all: 'All',
  needs: 'Needs you',
  none: 'Nothing waits for you.',
  runs: 'Runs',
};
const ORDER: RunStatus[] = ['wait', 'failed', 'running', 'scheduled', 'paused', 'done'];
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(s % 60).padStart(2, '0')}`;
};

export function RunBoard({ runs, title, onOpen, colors, labels, needsFirst = true, className, style }: RunBoardProps) {
  const C = { ...COLORS, ...colors };
  const L = { ...LABELS, ...labels };
  const [only, setOnly] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const ticking = runs.some((r) => r.status === 'running' && r.startedAt);

  // One clock for every running row: stops off screen and in a hidden tab.
  useEffect(() => {
    setNow(Date.now());
    if (!ticking || !ref.current) return;
    let t = 0;
    const start = () => {
      if (!t) t = window.setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    };
    const stop = () => {
      clearInterval(t);
      t = 0;
    };
    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? start() : stop()));
    io.observe(ref.current);
    return () => {
      stop();
      io.disconnect();
    };
  }, [ticking]);

  const waiting = runs.filter((r) => r.status === 'wait').length;
  const list = (only ? runs.filter((r) => r.status === 'wait') : runs)
    .slice()
    .sort((a, b) => (needsFirst ? ORDER.indexOf(a.status) - ORDER.indexOf(b.status) : 0));

  return (
    <div ref={ref} className={`sen-rb${className ? ` ${className}` : ''}`} style={{ '--c-wait': C.wait, ...style } as CSSProperties}>
      <div className="sen-rb-head">
        <h3>{title ?? L.runs}</h3>
        <span className="sen-rb-count">{runs.length}</span>
        <span className="sen-rb-sp" />
        <div className="sen-rb-tabs">
          <button type="button" className="sen-rb-tab" aria-pressed={!only} onClick={() => setOnly(false)}>
            {L.all}
          </button>
          <button type="button" className="sen-rb-tab" aria-pressed={only} onClick={() => setOnly(true)}>
            {L.needs}
            {waiting ? <span className="sen-rb-bubble">{waiting > 99 ? '99+' : waiting}</span> : null}
          </button>
        </div>
      </div>
      <ul className="sen-rb-list" key={String(only)}>
        {list.length === 0 ? (
          <li className="sen-rb-empty">{L.none}</li>
        ) : (
          list.map((r, i) => {
            const live = r.status === 'running' && r.startedAt && now ? clock(now - r.startedAt) : null;
            return (
              <li
                key={r.id}
                className="sen-rb-row"
                data-s={r.status}
                data-click={onOpen ? '' : undefined}
                tabIndex={onOpen ? 0 : undefined}
                onClick={onOpen ? () => onOpen(r) : undefined}
                onKeyDown={
                  onOpen
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpen(r);
                        }
                      }
                    : undefined
                }
                style={
                  {
                    '--c': C[r.status],
                    '--i': i,
                    '--p': r.progress != null ? `${Math.round(r.progress * 100)}%` : undefined,
                  } as CSSProperties
                }
              >
                <span
                  className="sen-rb-rail"
                  aria-hidden="true"
                  style={r.status === 'running' && r.progress != null ? { animation: 'none' } : undefined}
                />
                <span className="sen-rb-main">
                  <div className="sen-rb-title">{r.title}</div>
                  {r.note || live ? <div className="sen-rb-meta">{live ? `${live}${r.note ? ` · ${r.note}` : ''}` : r.note}</div> : null}
                </span>
                <span className="sen-rb-pill">
                  <span className="sen-rb-dot" />
                  {L[r.status]}
                </span>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
