// Code Diff: the line-by-line difference between two versions of a text, unified or side by side, with changed words marked and long unchanged stretches folded away.
// From SenUI (https://senui.app/components/code-diff/). MIT.
// Adapted for React 18 and VS Code webview CSP (styles live in src/webview/styles.css using --vscode-* tokens).
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

type Line = { t: 0 | 1 | 2; s: string; a: number; b: number; h?: [number, number] };

function splitLines(s: string): string[] {
  const trimmed = s.endsWith('\n') ? s.slice(0, -1) : s;
  return trimmed === '' ? [] : trimmed.split('\n');
}

// Lines in common found by a longest-common-subsequence table, after trimming what both ends share.
function diffLines(before: string, after: string): Line[] {
  const x = splitLines(before);
  const y = splitLines(after);
  let p = 0;
  let e = 0;
  while (p < x.length && p < y.length && x[p] === y[p]) p++;
  while (e < x.length - p && e < y.length - p && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const A = x.slice(p, x.length - e);
  const B = y.slice(p, y.length - e);
  const n = A.length;
  const m = B.length;
  const w = m + 1;
  const ops: [0 | 1 | 2, string][] = x.slice(0, p).map((s) => [0, s]);
  if (n * m > 2.5e6) {
    A.forEach((s) => ops.push([1, s]));
    B.forEach((s) => ops.push([2, s]));
  } else {
    const L = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        L[i * w + j] = A[i] === B[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && A[i] === B[j]) {
        ops.push([0, A[i]]);
        i++;
        j++;
      } else if (i < n && (j >= m || L[(i + 1) * w + j] >= L[i * w + j + 1])) {
        ops.push([1, A[i++]]);
      } else {
        ops.push([2, B[j++]]);
      }
    }
  }
  x.slice(x.length - e).forEach((s) => ops.push([0, s]));
  let a = 0;
  let b = 0;
  const out: Line[] = ops.map(([t, s]) => ({ t, s, a: t === 2 ? 0 : ++a, b: t === 1 ? 0 : ++b }));
  // A removed line followed by its replacement: mark only the part that changed.
  for (let k = 0; k < out.length; k++) {
    if (out[k].t !== 1) continue;
    let d = k;
    while (d < out.length && out[d].t === 1) d++;
    let q = d;
    while (q < out.length && out[q].t === 2) q++;
    for (let r = 0; r < Math.min(d - k, q - d); r++) {
      const o = out[k + r];
      const u = out[d + r];
      let f = 0;
      let z = 0;
      while (f < o.s.length && f < u.s.length && o.s[f] === u.s[f]) f++;
      while (z < o.s.length - f && z < u.s.length - f && o.s[o.s.length - 1 - z] === u.s[u.s.length - 1 - z]) z++;
      if (f + z > 0 && f + z > Math.min(o.s.length, u.s.length) * 0.3) {
        o.h = [f, o.s.length - z];
        u.h = [f, u.s.length - z];
      }
    }
    k = q - 1;
  }
  return out;
}

const kind = ['', 'del', 'add'] as const;
function code(l: Line | undefined) {
  if (!l) return null;
  const body: ReactNode = l.h ? (
    <>
      {l.s.slice(0, l.h[0])}
      <mark>{l.s.slice(l.h[0], l.h[1])}</mark>
      {l.s.slice(l.h[1])}
    </>
  ) : (
    l.s
  );
  return (
    <>
      <span className="sen-cd-sg" aria-hidden="true">
        {' -+'[l.t]}
      </span>
      {l.t === 1 ? <del>{body}</del> : l.t === 2 ? <ins>{body}</ins> : body}
    </>
  );
}

export interface CodeDiffLabels {
  copy: string;
  copied: string;
  showUnchanged: (n: number) => string;
  changesIn: (file?: string) => string;
  openFile?: string;
}

export type CodeDiffProps = {
  /** The old text. */
  before: string;
  /** The new text. */
  after: string;
  /** One column with both versions interleaved, or old and new side by side. */
  mode?: 'unified' | 'split';
  /** Unchanged lines kept around each change; longer stretches fold into a button. */
  context?: number;
  /** File name shown in the header. */
  filename?: string;
  /** Wrap long lines instead of scrolling sideways. Split view always wraps. */
  wrap?: boolean;
  /** Colours of added and removed lines. */
  colors?: [added: string, removed: string];
  /** Show the copy button, which copies the new text. */
  copy?: boolean;
  onCopy?: (text: string) => void;
  onOpenFile?: (filename: string) => void;
  labels?: CodeDiffLabels;
  className?: string;
  style?: CSSProperties;
};

const DEFAULT_LABELS: CodeDiffLabels = {
  copy: 'Copy',
  copied: 'Copied',
  showUnchanged: (n) => `Show ${n} unchanged lines`,
  changesIn: (file) => (file ? `Changes in ${file}` : 'Changes'),
};

export function CodeDiff({
  before,
  after,
  mode = 'unified',
  context = 3,
  filename,
  wrap = false,
  colors = ['var(--ok)', 'var(--bad)'],
  copy = true,
  onCopy,
  onOpenFile,
  labels = DEFAULT_LABELS,
  className,
  style,
}: CodeDiffProps) {
  const lines = useMemo(() => diffLines(before, after), [before, after]);
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Runs of lines: changes with their context, and the folds in between.
  const runs = useMemo(() => {
    const near = lines.map(() => false);
    lines.forEach((l, k) => {
      if (l.t) {
        for (let d = Math.max(0, k - context); d <= Math.min(lines.length - 1, k + context); d++) near[d] = true;
      }
    });
    const out: { k: number; fold: boolean; rows: Line[] }[] = [];
    lines.forEach((l, k) => {
      const last = out[out.length - 1];
      if (last && last.fold === !near[k]) last.rows.push(l);
      else out.push({ k, fold: !near[k], rows: [l] });
    });
    return out.map((r) => (r.fold && r.rows.length < 4 ? { ...r, fold: false } : r));
  }, [lines, context]);
  const added = lines.filter((l) => l.t === 2).length;
  const removed = lines.filter((l) => l.t === 1).length;
  const split = mode === 'split';

  const markCopied = () => {
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1600);
  };

  const handleCopy = () => {
    if (onCopy) {
      onCopy(after);
      markCopied();
      return;
    }
    navigator.clipboard?.writeText(after).then(markCopied, () => {});
  };

  const rows = (list: Line[], fresh: boolean, key: number) => {
    if (!split) {
      return list.map((l, i) => (
        <tr key={key + '-' + i} className={fresh ? 'sen-cd-new' : undefined}>
          <td className="sen-cd-n">{l.a || ''}</td>
          <td className="sen-cd-n">{l.b || ''}</td>
          <td className="sen-cd-c" data-t={kind[l.t] || undefined}>
            {code(l)}
          </td>
        </tr>
      ));
    }
    // Side by side: removed lines pair up with the lines that replaced them.
    const pairs: [Line | undefined, Line | undefined][] = [];
    for (let i = 0; i < list.length; ) {
      if (!list[i].t) {
        pairs.push([list[i], list[i]]);
        i++;
        continue;
      }
      const dels: Line[] = [];
      const adds: Line[] = [];
      while (i < list.length && list[i].t === 1) dels.push(list[i++]);
      while (i < list.length && list[i].t === 2) adds.push(list[i++]);
      for (let r = 0; r < Math.max(dels.length, adds.length); r++) pairs.push([dels[r], adds[r]]);
    }
    return pairs.map(([o, u], i) => (
      <tr key={key + '-' + i} className={fresh ? 'sen-cd-new' : undefined}>
        <td className="sen-cd-n">{o?.a || ''}</td>
        <td className="sen-cd-c" data-t={o?.t ? 'del' : undefined}>
          {code(o)}
        </td>
        <td className="sen-cd-n">{u?.b || ''}</td>
        <td className="sen-cd-c" data-t={u?.t ? 'add' : undefined}>
          {code(u)}
        </td>
      </tr>
    ));
  };

  return (
    <div
      className={'sen-cd ' + (className ?? '')}
      data-split={split || undefined}
      data-wrap={split || wrap || undefined}
      style={{ '--sen-cd-add': colors[0], '--sen-cd-del': colors[1], ...style } as CSSProperties}
    >
      <div className="sen-cd-head">
        {filename &&
          (onOpenFile ? (
            <button type="button" className="sen-cd-file link" title={labels.openFile ?? filename} onClick={() => onOpenFile(filename)}>
              {filename}
            </button>
          ) : (
            <span className="sen-cd-file" title={filename}>
              {filename}
            </span>
          ))}
        <span className="sen-cd-stat" aria-label={`+${added} -${removed}`}>
          <span>+{added}</span>
          <span>−{removed}</span>
        </span>
        {copy && (
          <button type="button" className="sen-cd-copy" aria-label={copied ? labels.copied : labels.copy} onClick={handleCopy}>
            <svg
              key={String(copied)}
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {copied ? (
                <path d="M3 8.5l3 3L13 4.5" />
              ) : (
                <>
                  <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
                  <path d="M10.5 3.5v-.5a1.5 1.5 0 00-1.5-1.5H4A1.5 1.5 0 002.5 3v5A1.5 1.5 0 004 9.5h.5" />
                </>
              )}
            </svg>
            {copied ? labels.copied : labels.copy}
          </button>
        )}
      </div>
      <div className="sen-cd-scroll">
        <table aria-label={labels.changesIn(filename)}>
          <colgroup>
            {(split ? [1, 0, 1, 0] : [1, 1, 0]).map((n, i) => (
              <col key={i} className={n ? 'sen-cd-col-n' : undefined} />
            ))}
          </colgroup>
          <tbody>
            {runs.map((r) =>
              r.fold && !open.has(r.k) ? (
                <tr key={'f' + r.k}>
                  <td colSpan={split ? 4 : 3} style={{ padding: 0 }}>
                    <button type="button" className="sen-cd-gap" onClick={() => setOpen((o) => new Set(o).add(r.k))}>
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 12 12"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M3.5 4.5L6 2l2.5 2.5M3.5 7.5L6 10l2.5-2.5" />
                      </svg>
                      {labels.showUnchanged(r.rows.length)}
                    </button>
                  </td>
                </tr>
              ) : (
                rows(r.rows, r.fold, r.k)
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
