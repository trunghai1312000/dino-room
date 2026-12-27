import type { ToHost } from '../protocol';

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): Record<string, unknown> | undefined;
  setState(state: Record<string, unknown>): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

let api: VsCodeApi | undefined;

function getApi(): VsCodeApi {
  if (!api) {
    api =
      typeof acquireVsCodeApi === 'function'
        ? acquireVsCodeApi()
        : { postMessage: () => {}, getState: () => undefined, setState: () => {} };
  }
  return api;
}

export function post(message: ToHost): void {
  getApi().postMessage(message);
}

/** Per-webview UI state that survives the view being hidden/restored (draft text etc.). */
export function loadUiState<T extends object>(): Partial<T> {
  return (getApi().getState() ?? {}) as Partial<T>;
}

export function saveUiState(patch: Record<string, unknown>): void {
  getApi().setState({ ...(getApi().getState() ?? {}), ...patch });
}
