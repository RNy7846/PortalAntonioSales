/// <reference lib="webworker" />
// Web Worker do modo câmera: analisa quadros reduzidos do vídeo sem travar a tela.
import { liveDetect, type LiveResult } from "./live";

export type LiveRequest = { id: number; width: number; height: number; data: Uint8ClampedArray };
export type LiveResponse = { id: number; width: number; height: number; result: LiveResult; ms: number };

self.onmessage = (ev: MessageEvent<LiveRequest>) => {
  const { id, width, height, data } = ev.data;
  const t0 = performance.now();
  let result: LiveResult;
  try {
    result = liveDetect({ width, height, data });
  } catch {
    result = { qrText: null, token: null, qrCenter: null, markers: 0, page: null };
  }
  const msg: LiveResponse = { id, width, height, result, ms: Math.round(performance.now() - t0) };
  (self as unknown as Worker).postMessage(msg);
};
