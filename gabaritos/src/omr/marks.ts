// Normalização de iluminação, medição das bolhas (OMR) e classificação das marcações.
import type { AnswerStatus, OMRParams } from "../db/db";
import { boxBlur, closing, downscaleGray, percentile, toGray, upscaleGray, type Gray, type RGBA } from "./image";
import * as L from "./layout";

export const PX_PER_MM = 8;
export const CANON_W = Math.round(L.PAGE_W * PX_PER_MM);
export const CANON_H = Math.round(L.PAGE_H * PX_PER_MM);

export type Normalized = { dark: Float32Array; w: number; h: number; black: number };

/** Escuridão relativa ao papel (0 = papel, 1 = tinta), compensando sombras e iluminação desigual. */
export function normalize(rect: RGBA): Normalized {
  const g = toGray(rect, "min");
  const small = downscaleGray(g, 4);
  let bg = closing(small, 9); // ≈ 9,5 mm: maior que as bolhas
  bg = boxBlur(boxBlur(bg, 3), 3);
  const bgFull = upscaleGray(bg, g.w, g.h);
  const dark = new Float32Array(g.w * g.h);
  for (let i = 0; i < dark.length; i++) dark[i] = 1 - Math.min(1, g.d[i] / Math.max(1, bgFull.d[i]));

  // Preto de referência: quadrados impressos vs. papel ao redor
  const levels: number[] = [];
  for (const [mx, my] of L.MARKERS) {
    const x0 = Math.round(mx * PX_PER_MM), y0 = Math.round(my * PX_PER_MM), s = Math.round(L.MARKER_SIZE * PX_PER_MM);
    const pad = Math.round(3 * PX_PER_MM);
    const inner: number[] = [], ring: number[] = [];
    for (let y = y0 - pad; y < y0 + s + pad; y += 2) {
      for (let x = x0 - pad; x < x0 + s + pad; x += 2) {
        if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
        const v = g.d[y * g.w + x];
        const insideCore = x >= x0 + s * 0.2 && x < x0 + s * 0.8 && y >= y0 + s * 0.2 && y < y0 + s * 0.8;
        const outside = x < x0 || x >= x0 + s || y < y0 || y >= y0 + s;
        if (insideCore) inner.push(v);
        else if (outside) ring.push(v);
      }
    }
    const paper = percentile(ring, 90);
    const ink = percentile(inner, 50);
    if (paper > 1 && inner.length) levels.push(1 - ink / paper);
  }
  levels.sort((a, b) => a - b);
  const black = Math.min(1, Math.max(0.35, levels.length ? levels[Math.floor(levels.length / 2)] : 0.8));
  return { dark, w: g.w, h: g.h, black };
}

export type QuestionRead = {
  q: number;
  detected: string;
  status: AnswerStatus;
  confidence: number;
  scores: number[];
  needsReview: boolean;
  reason?: string;
  centers: [number, number][];
};

const sig = (x: number) => 1 / (1 + Math.exp(-Math.max(-50, Math.min(50, x))));

export function classify(scores: number[], strong: number[], anycov: number[], letters: string, p: OMRParams) {
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
  const top1 = scores[order[0]];
  const top2 = order.length > 1 ? scores[order[1]] : 0;
  const marked = scores.map((s, i) => (s >= p.filledMin ? i : -1)).filter((i) => i >= 0);
  if (!marked.length) {
    if (top1 <= p.blankMax) {
      const conf = sig((p.blankMax - top1) / 0.03);
      const review = conf < p.reviewConfidence;
      return { detected: "", status: "blank" as AnswerStatus, confidence: conf, needsReview: review, reason: review ? "baixa_confianca" : undefined };
    }
    const i = order[0];
    const status: AnswerStatus = anycov[i] >= 0.7 && strong[i] < 0.5 ? "weak" : "incomplete";
    const mid = (p.blankMax + p.filledMin) / 2, half = (p.filledMin - p.blankMax) / 2;
    const conf = Math.min(0.6, 0.25 + (0.35 * Math.abs(top1 - mid)) / half);
    return { detected: letters[i], status, confidence: conf, needsReview: true, reason: status === "weak" ? "marcacao_fraca" : "marcacao_incompleta" };
  }
  if (marked.length === 1) {
    const i = marked[0];
    const conf = sig((top1 - p.filledMin) / 0.04) * sig((p.erasureMin - top2) / 0.02);
    if (top2 > p.erasureMin) return { detected: letters[i], status: "erasure" as AnswerStatus, confidence: Math.min(conf, 0.6), needsReview: true, reason: "possivel_rasura" };
    const review = conf < p.reviewConfidence;
    return { detected: letters[i], status: "marked" as AnswerStatus, confidence: conf, needsReview: review, reason: review ? "baixa_confianca" : undefined };
  }
  const detected = [...marked].sort((a, b) => a - b).map((i) => letters[i]).join(",");
  const sorted = [...marked].sort((a, b) => scores[b] - scores[a]);
  if (scores[sorted[0]] - scores[sorted[1]] >= 0.35) {
    return { detected, status: "erasure" as AnswerStatus, confidence: 0.4, needsReview: true, reason: "possivel_rasura" };
  }
  return { detected, status: "multiple" as AnswerStatus, confidence: 0.3 + 0.3 * sig((scores[sorted[1]] - p.filledMin) / 0.05), needsReview: true, reason: "marcacao_dupla" };
}

type KPoint = { dx: number; dy: number; w: number };

function ringKernel(r: number): KPoint[] {
  const outer = r + 1.3 * PX_PER_MM;
  const R = Math.ceil(outer) + 1;
  const ring: KPoint[] = [], out: KPoint[] = [];
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const dist = Math.hypot(dx, dy);
      if (Math.abs(dist - r) <= 0.3 * PX_PER_MM) ring.push({ dx, dy, w: 1 });
      else if (dist >= r + 0.7 * PX_PER_MM && dist <= outer) out.push({ dx, dy, w: -1 });
    }
  }
  ring.forEach((k) => (k.w = 1 / ring.length));
  out.forEach((k) => (k.w = -1 / out.length));
  // subamostragem para velocidade (mantém a forma do anel)
  return [...ring, ...out].filter((_, i) => i % 2 === 0);
}

function response(n: Normalized, kernel: KPoint[], x: number, y: number): number {
  let s = 0;
  for (const k of kernel) {
    const xx = x + k.dx, yy = y + k.dy;
    if (xx >= 0 && yy >= 0 && xx < n.w && yy < n.h) s += k.w * n.dark[yy * n.w + xx];
  }
  return s;
}

/** Mede cada bolha. Para cada questão, procura localmente (±1,4 mm) o anel impresso das bolhas,
 *  compensando papel curvado ou amassado; depois mede o preenchimento no interior. */
export function readBubbles(n: Normalized, lay: L.SheetLayout, p: OMRParams): QuestionRead[] {
  const rPx = lay.radius * PX_PER_MM;
  const kernel = ringKernel(rPx);
  const search = Math.round(Math.min(1.4, lay.pitch * 0.2) * PX_PER_MM);
  const innerR = 0.7 * rPx;
  const ri = Math.ceil(innerR);
  const strongThr = 0.55 * n.black, anyThr = 0.25 * n.black;
  const out: QuestionRead[] = [];
  for (let q = 1; q <= lay.numQuestions; q++) {
    const bubbles = L.bubblesFor(lay, q);
    const centers = bubbles.map((b) => [Math.round(b.cx * PX_PER_MM), Math.round(b.cy * PX_PER_MM)] as [number, number]);
    const score = (dx: number, dy: number) =>
      centers.reduce((s, [cx, cy]) => s + response(n, kernel, cx + dx, cy + dy), 0) - 0.002 * (dx * dx + dy * dy);
    // busca grossa (passo 2) e depois fina (passo 1)
    let best = -Infinity, bx = 0, by = 0;
    for (let dy = -search; dy <= search; dy += 2) for (let dx = -search; dx <= search; dx += 2) {
      const s = score(dx, dy);
      if (s > best) { best = s; bx = dx; by = dy; }
    }
    const cx0 = bx, cy0 = by;
    for (let dy = cy0 - 1; dy <= cy0 + 1; dy++) for (let dx = cx0 - 1; dx <= cx0 + 1; dx++) {
      if (dx === cx0 && dy === cy0) continue;
      const s = score(dx, dy);
      if (s > best) { best = s; bx = dx; by = dy; }
    }
    const scores: number[] = [], strong: number[] = [], anycov: number[] = [];
    const adj: [number, number][] = [];
    for (const [cx, cy] of centers) {
      const x = cx + bx, y = cy + by;
      adj.push([x, y]);
      let sum = 0, cnt = 0, st = 0, an = 0;
      for (let yy = -ri; yy <= ri; yy++) for (let xx = -ri; xx <= ri; xx++) {
        if (xx * xx + yy * yy > innerR * innerR) continue;
        const X = x + xx, Y = y + yy;
        if (X < 0 || Y < 0 || X >= n.w || Y >= n.h) continue;
        const v = n.dark[Y * n.w + X];
        sum += Math.min(1, Math.max(0, v / strongThr));
        if (v >= strongThr) st++;
        if (v >= anyThr) an++;
        cnt++;
      }
      scores.push(cnt ? sum / cnt : 0);
      strong.push(cnt ? st / cnt : 0);
      anycov.push(cnt ? an / cnt : 0);
    }
    const letters = bubbles.map((b) => b.letter).join("");
    const c = classify(scores, strong, anycov, letters, p);
    out.push({ q, ...c, confidence: Math.round(c.confidence * 1e4) / 1e4, scores: scores.map((s) => Math.round(s * 1e4) / 1e4), centers: adj });
  }
  return out;
}

/** Nitidez: variância do Laplaciano em volta das bolhas impressas (conteúdo conhecido do cartão). */
export function sharpness(rect: RGBA, lay: L.SheetLayout): number {
  const g = toGray(rect);
  const xs = lay.bubbles.map((b) => b.cx), ys = lay.bubbles.map((b) => b.cy);
  const pad = lay.radius + 1;
  const x0 = Math.max(1, Math.round((Math.min(...xs) - pad) * PX_PER_MM)), x1 = Math.min(g.w - 1, Math.round((Math.max(...xs) + pad) * PX_PER_MM));
  const y0 = Math.max(1, Math.round((Math.min(...ys) - pad) * PX_PER_MM)), y1 = Math.min(g.h - 1, Math.round((Math.max(...ys) + pad) * PX_PER_MM));
  let n = 0, s = 0, s2 = 0;
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
    const i = y * g.w + x;
    const lap = g.d[i - 1] + g.d[i + 1] + g.d[i - g.w] + g.d[i + g.w] - 4 * g.d[i];
    n++; s += lap; s2 += lap * lap;
  }
  const m = s / n;
  return s2 / n - m * m;
}

export type { Gray };
