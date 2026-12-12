/// <reference lib="webworker" />
// Web Worker: decodifica a foto, executa a leitura e desenha a imagem de conferência.
import type { DetectedAnswer, OMRParams } from "../db/db";
import type { RGBA } from "./image";
import { computeLayout } from "./layout";
import { CANON_H, CANON_W } from "./marks";
import { ReadError, prepare, read } from "./pipeline";

export type WorkerRequest = { id: string; blob: Blob; numQuestions: number; numAlternatives: number; params: OMRParams };
export type WorkerResponse =
  | { id: string; ok: true; token: string | null; qrText: string | null; answers: DetectedAnswer[]; quality: Record<string, unknown>; warnings: string[]; original: Blob; overlay: Blob; ms: number }
  | { id: string; ok: false; code: string; message: string; original?: Blob; ms: number };

const COLORS: Record<string, string> = { marked: "#16a34a", blank: "#9ca3af", multiple: "#dc2626", erasure: "#f97316", weak: "#eab308", incomplete: "#eab308" };

async function decode(blob: Blob, maxSide: number): Promise<{ img: RGBA; original: Blob }> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    throw new ReadError("invalid_image", "Não foi possível abrir a imagem. Use JPG ou PNG (no iPhone, ajuste a câmera para 'Mais compatível').");
  }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const data = ctx.getImageData(0, 0, w, h);
  const original = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  return { img: { width: w, height: h, data: data.data }, original };
}

async function overlay(rect: RGBA, answers: ReturnType<typeof read>["answers"], radiusPx: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(CANON_W, CANON_H);
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(new ImageData(rect.data as unknown as Uint8ClampedArray<ArrayBuffer>, rect.width, rect.height), 0, 0);
  for (const a of answers) {
    const chosen = a.detected ? a.detected.split(",") : [];
    a.centers.forEach(([x, y], i) => {
      const letter = "ABCDEFGH"[i];
      ctx.beginPath();
      ctx.arc(x, y, radiusPx + 3, 0, Math.PI * 2);
      if (chosen.includes(letter)) {
        ctx.strokeStyle = COLORS[a.status] ?? "#dc2626";
        ctx.lineWidth = 4;
      } else {
        ctx.strokeStyle = "rgba(160,160,160,0.6)";
        ctx.lineWidth = 1;
      }
      ctx.stroke();
    });
    if (a.needsReview && a.centers.length) {
      const [x0, y] = a.centers[0], [x1] = a.centers[a.centers.length - 1];
      ctx.strokeStyle = "#f97316";
      ctx.lineWidth = 3;
      ctx.strokeRect(x0 - radiusPx - 10, y - radiusPx - 7, x1 - x0 + 2 * radiusPx + 20, 2 * radiusPx + 14);
    }
  }
  const small = new OffscreenCanvas(Math.round(CANON_W * 0.75), Math.round(CANON_H * 0.75));
  small.getContext("2d")!.drawImage(canvas, 0, 0, small.width, small.height);
  return small.convertToBlob({ type: "image/jpeg", quality: 0.8 });
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const { id, blob, numQuestions, numAlternatives, params } = ev.data;
  const t0 = performance.now();
  let original: Blob | undefined;
  try {
    const dec = await decode(blob, 2000);
    original = dec.original;
    const prep = prepare(dec.img);
    const lay = computeLayout(numQuestions, numAlternatives);
    const out = read(prep, lay, params);
    const answers: DetectedAnswer[] = out.answers.map((a) => ({
      q: a.q, detected: a.detected, status: a.status, confidence: a.confidence, scores: a.scores, needsReview: a.needsReview,
      reason: a.reason, final: a.needsReview ? null : a.detected, resolution: a.needsReview ? undefined : "auto",
    }));
    const ov = await overlay(prep.rect, out.answers, lay.radius * 8);
    const msg: WorkerResponse = { id, ok: true, token: prep.token, qrText: prep.qrText, answers, quality: out.quality, warnings: out.warnings, original, overlay: ov, ms: Math.round(performance.now() - t0) };
    (self as unknown as Worker).postMessage(msg);
  } catch (e) {
    const code = e instanceof ReadError ? e.code : "internal";
    const message = e instanceof ReadError ? e.message : "Falha inesperada ao ler a imagem. Tente de novo ou envie outra foto.";
    if (!(e instanceof ReadError)) console.error(e);
    const msg: WorkerResponse = { id, ok: false, code, message, original, ms: Math.round(performance.now() - t0) };
    (self as unknown as Worker).postMessage(msg);
  }
};
