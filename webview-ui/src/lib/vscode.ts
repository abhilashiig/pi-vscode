import type { HostToWebviewMessage, WebviewToHostMessage } from '../../../src/webview/protocol';

export type { HostToWebviewMessage, WebviewToHostMessage };
export type * from '../../../src/pi/types';

interface VsCodeApi {
  postMessage(message: WebviewToHostMessage): void;
  getState<T>(): T | undefined;
  setState<T>(state: T): void;
}

declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
  }
}

let cachedApi: VsCodeApi | null = null;

export function getVsCodeApi(): VsCodeApi {
  if (cachedApi) {
    return cachedApi;
  }
  if (typeof window.acquireVsCodeApi === 'function') {
    cachedApi = window.acquireVsCodeApi();
    return cachedApi;
  }
  // Fallback stub for standalone browser preview
  cachedApi = {
    postMessage: (msg) => console.debug('[vscode-mock] postMessage', msg),
    getState: () => undefined,
    setState: () => undefined,
  };
  return cachedApi;
}

export function postToHost(message: WebviewToHostMessage): void {
  getVsCodeApi().postMessage(message);
}
