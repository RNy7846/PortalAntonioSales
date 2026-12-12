/// <reference lib="webworker" />
// Web Worker da folha da turma (ver multiQr.ts).
import { findCodes, type CoverCode } from "./multiQr";

export type { CoverCode };
export type CoverRequest = { id: number; width: number; height: number; data: Uint8ClampedArray; thorough: boolean };
export type CoverResponse = { id: number; codes: CoverCode[] };

self.onmessage = (ev: MessageEvent<CoverRequest>) => {
  const { id, width, height, data, thorough } = ev.data;
  const msg: CoverResponse = { id, codes: findCodes(data, width, height, thorough) };
  (self as unknown as Worker).postMessage(msg);
};
