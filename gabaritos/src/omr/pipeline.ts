// Pipeline de leitura de um cartão fotografado ou escaneado.
// Recebimento, localização dos 4 quadrados (e do QR Code), correção de rotação/perspectiva,
// identificação pelo QR, normalização da iluminação, OMR das bolhas, confiança e qualidade.
import jsQR from "jsqr";
import type { OMRParams } from "../db/db";
import { parseToken } from "../domain/qr";
import { homography, project, reprojectionError, warp, type H, type Pt } from "./geometry";
import { downscaleRGBA, toGray, type RGBA } from "./image";
import * as L from "./layout";
import { findSolidBlobs, refineCentroid, type Blob } from "./markers";
import { CANON_H, CANON_W, PX_PER_MM, normalize, readBubbles, sharpness, type QuestionRead } from "./marks";

export const ENGINE_VERSION = "omr-js-1.0";

export class ReadError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export type Prepared = {
  rect: RGBA;
  token: string | null;
  qrText: string | null;
  qrMethod: string | null;
  markers: number;
  reprojMm: number;
  pageWidthPx: number;
  warnings: string[];
};

export type ReadOutput = { answers: QuestionRead[]; quality: Record<string, unknown>; warnings: string[] };

/** Cantos do símbolo QR (sem zona de silêncio) em mm, na ordem do jsQR: TL, TR, BR, BL. */
export function qrCornersMm(): Pt[] {
  const c = L.QR_CELL;
  const x0 = L.QR_X + 2 * c, y0 = L.QR_Y + 2 * c, s = L.QR_MODULES * c;
  return [[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s]];
}

export function decodeQR(img: RGBA): ReturnType<typeof jsQR> {
  try {
    return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
  } catch {
    return null;
  }
}

function quadArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

/** Ordena 4 pontos no sentido horário começando pelo mais próximo do canto superior esquerdo. */
function orderClockwise(p: Pt[]): Pt[] {
  const cx = p.reduce((s, q) => s + q[0], 0) / 4, cy = p.reduce((s, q) => s + q[1], 0) / 4;
  const byAngle = [...p].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let start = 0;
  byAngle.forEach((q, i) => { if (q[0] + q[1] < byAngle[start][0] + byAngle[start][1]) start = i; });
  return [...byAngle.slice(start), ...byAngle.slice(0, start)];
}

export const MARKER_CENTERS_MM: Pt[] = [0, 1, 2, 3].map((i) => L.markerCenter(i));
const toPx = (p: Pt): Pt => [p[0] * PX_PER_MM, p[1] * PX_PER_MM];

/** Escolhe os 4 marcadores sem ajuda do QR: maiores quadrados sólidos formando o maior quadrilátero. */
function pickFourMarkers(blobs: Blob[]): Pt[] | null {
  const cand = [...blobs].sort((a, b) => b.area - a.area).slice(0, 9);
  let best: { score: number; pts: Pt[] } | null = null;
  for (let a = 0; a < cand.length; a++) for (let b = a + 1; b < cand.length; b++)
    for (let c = b + 1; c < cand.length; c++) for (let d = c + 1; d < cand.length; d++) {
      const g = [cand[a], cand[b], cand[c], cand[d]];
      const areas = g.map((x) => x.area);
      const ratio = Math.min(...areas) / Math.max(...areas);
      if (ratio < 0.3) continue;
      const pts = orderClockwise(g.map((x) => [x.cx, x.cy] as Pt));
      const qa = quadArea(pts);
      const meanA = areas.reduce((s, x) => s + x, 0) / 4;
      const rel = meanA / qa; // esperado ≈ 144 / (178·265) ≈ 0,003
      if (rel < 0.0008 || rel > 0.012) continue;
      const score = qa * Math.sqrt(ratio);
      if (!best || score > best.score) best = { score, pts };
    }
  return best?.pts ?? null;
}

/** Fração de pixels escuros na área do QR, para descobrir a orientação sem ler o QR. */
function qrRegionDarkness(gray: ReturnType<typeof toGray>, m: H): number {
  let dark = 0, n = 0;
  for (let y = L.QR_Y + 3; y < L.QR_Y + L.QR_SIZE - 3; y += 1) for (let x = L.QR_X + 3; x < L.QR_X + L.QR_SIZE - 3; x += 1) {
    const [u, v] = project(m, x, y);
    const xi = Math.round(u), yi = Math.round(v);
    if (xi < 0 || yi < 0 || xi >= gray.w || yi >= gray.h) continue;
    n++;
    if (gray.d[yi * gray.w + xi] < 110) dark++;
  }
  return n ? dark / n : 0;
}

export function prepare(input: RGBA): Prepared {
  if (Math.min(input.width, input.height) < 480) {
    throw new ReadError("low_resolution", `Resolução muito baixa (${input.width}x${input.height}). Use fotos com pelo menos 480 px no menor lado.`);
  }
  const img = downscaleRGBA(input, 2400);
  const small = downscaleRGBA(img, 1000);
  const sf = img.width / small.width;
  const warnings: string[] = [];

  // 1) QR Code na imagem inteira (dá a identificação e a orientação)
  let qr = decodeQR(downscaleRGBA(img, 1600));
  let qrScale = img.width / downscaleRGBA(img, 1600).width;
  if (!qr) {
    qr = decodeQR(small);
    qrScale = sf;
  }
  let qrText: string | null = qr?.data ?? null;
  let qrMethod: string | null = qr ? "imagem" : null;

  // 2) Quadrados de referência
  const sgray = toGray(small);
  const minArea = Math.max(12, (Math.min(small.width, small.height) * 0.006) ** 2);
  const blobs = findSolidBlobs(sgray, minArea);
  let markersImg: (Pt | null)[] = [null, null, null, null];

  if (qr) {
    const loc = qr.location;
    const qrPts: Pt[] = [loc.topLeftCorner, loc.topRightCorner, loc.bottomRightCorner, loc.bottomLeftCorner].map((p) => [p.x * qrScale, p.y * qrScale]);
    const match = (Hp: H, slots: number[], maxMm: number) => {
      const pxPerMmQ = Math.hypot(project(Hp, 1, 0)[0] - project(Hp, 0, 0)[0], project(Hp, 1, 0)[1] - project(Hp, 0, 0)[1]);
      const used = new Set(markersImg.filter(Boolean).map((m) => `${m![0]},${m![1]}`));
      for (const i of slots) {
        const [px, py] = project(Hp, ...MARKER_CENTERS_MM[i]);
        let bestB: Blob | null = null, bestD = Infinity;
        for (const b of blobs) {
          if (used.has(`${b.cx * sf},${b.cy * sf}`)) continue;
          const d = Math.hypot(b.cx * sf - px, b.cy * sf - py) / pxPerMmQ;
          const sideMm = (Math.sqrt(b.area) * sf) / pxPerMmQ;
          if (d < maxMm && sideMm > 5 && sideMm < 25 && d < bestD) { bestD = d; bestB = b; }
        }
        if (bestB) markersImg[i] = [bestB.cx * sf, bestB.cy * sf];
      }
    };
    const H0 = homography(qrCornersMm(), qrPts);
    if (H0) {
      // 1ª passada: previsão a partir do QR (precisa para os cantos próximos)
      match(H0, [0, 1, 2, 3], 45);
      // 2ª passada: QR + quadrados já achados preveem os que faltam com mais precisão
      for (let iter = 0; iter < 2 && markersImg.some((m) => !m) && markersImg.filter(Boolean).length >= 2; iter++) {
        const srcMm: Pt[] = [...qrCornersMm()], dstPx: Pt[] = [...qrPts];
        markersImg.forEach((m, i) => { if (m) { srcMm.push(MARKER_CENTERS_MM[i]); dstPx.push(m); } });
        const H1 = homography(srcMm, dstPx);
        if (H1) match(H1, [0, 1, 2, 3].filter((i) => !markersImg[i]), 35);
      }
    }
  }
  let found = markersImg.filter(Boolean).length;
  if (found < 3) {
    // Sem QR (ou QR sem marcadores próximos): usa a geometria dos 4 maiores quadrados
    const four = pickFourMarkers(blobs);
    if (four) {
      const pts = four.map(([x, y]) => [x * sf, y * sf] as Pt);
      const top = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
      const side = Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]);
      const rotations = top < side ? [0, 2] : [1, 3];
      const g = toGray(img);
      let best: { score: number; order: Pt[] } | null = null;
      for (const r of rotations) {
        const order = [0, 1, 2, 3].map((i) => pts[(i + r) % 4]);
        const Hr = homography(MARKER_CENTERS_MM, order);
        if (!Hr) continue;
        const score = qrRegionDarkness(g, Hr);
        if (!best || score > best.score) best = { score, order };
      }
      if (best) {
        markersImg = best.order;
        found = 4;
      }
    }
  }
  if (found < 3) {
    throw new ReadError(
      "alignment_failed",
      "Não foi possível localizar os quadrados pretos dos cantos. Fotografe a folha inteira, de frente, com boa iluminação.",
    );
  }
  // Com 3 quadrados, o 4º é estimado pela regra do paralelogramo (e o QR reforça o alinhamento)
  const estimated = new Set<number>();
  if (found === 3) {
    const k = markersImg.findIndex((m) => !m);
    const a = markersImg[(k + 3) % 4]!, b = markersImg[(k + 1) % 4]!, c = markersImg[(k + 2) % 4]!;
    markersImg[k] = [a[0] + b[0] - c[0], a[1] + b[1] - c[1]];
    estimated.add(k);
    warnings.push("Apenas 3 dos 4 quadrados foram localizados; alinhamento estimado.");
  }

  // 3) Refinamento dos centros em resolução total
  const fullGray = toGray(img);
  const Hcoarse = homography(MARKER_CENTERS_MM, markersImg as Pt[]);
  const pxPerMm = Hcoarse ? Math.hypot(project(Hcoarse, 1, 0)[0] - project(Hcoarse, 0, 0)[0], project(Hcoarse, 1, 0)[1] - project(Hcoarse, 0, 0)[1]) : 3;
  const src: Pt[] = [], dst: Pt[] = [];
  markersImg.forEach((p, i) => {
    const r = estimated.has(i) ? p! : refineCentroid(fullGray, p![0], p![1], L.MARKER_SIZE * 0.75 * pxPerMm) ?? p!;
    src.push(toPx(MARKER_CENTERS_MM[i]));
    dst.push(r);
  });
  if (estimated.size && qr) {
    const loc = qr.location;
    [loc.topLeftCorner, loc.topRightCorner, loc.bottomRightCorner, loc.bottomLeftCorner].forEach((c, i) => {
      src.push(toPx(qrCornersMm()[i]));
      dst.push([c.x * qrScale, c.y * qrScale]);
    });
  }
  const Hm = homography(src, dst);
  if (!Hm) throw new ReadError("alignment_failed", "Falha ao calcular o alinhamento da folha.");
  const reproj = reprojectionError(Hm, src, dst) / Math.max(1e-6, pxPerMm);
  const pageWidthPx = Math.hypot(project(Hm, CANON_W, 0)[0] - project(Hm, 0, 0)[0], project(Hm, CANON_W, 0)[1] - project(Hm, 0, 0)[1]);

  // 4) Retificação para 8 px/mm
  const rect = warp(img, Hm, CANON_W, CANON_H);

  // 5) QR na região esperada da imagem retificada (se ainda não lido)
  if (!qrText) {
    const m = 5 * PX_PER_MM;
    const x0 = Math.round(L.QR_X * PX_PER_MM - m), y0 = Math.round(L.QR_Y * PX_PER_MM - m);
    const s = Math.round(L.QR_SIZE * PX_PER_MM + 2 * m);
    const crop = cropRGBA(rect, x0, y0, s, s);
    const res = decodeQR(crop) ?? decodeQR(downscaleRGBA(crop, Math.round(s / 2)));
    if (res) {
      qrText = res.data;
      qrMethod = "retificada";
    }
  }
  return { rect, token: parseToken(qrText), qrText, qrMethod, markers: found, reprojMm: reproj, pageWidthPx, warnings };
}

export function cropRGBA(img: RGBA, x0: number, y0: number, w: number, h: number): RGBA {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= img.height) continue;
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      if (sx < 0 || sx >= img.width) continue;
      const p = (sy * img.width + sx) * 4, q = (y * w + x) * 4;
      data[q] = img.data[p]; data[q + 1] = img.data[p + 1]; data[q + 2] = img.data[p + 2];
    }
  }
  return { width: w, height: h, data };
}

export function read(prep: Prepared, lay: L.SheetLayout, p: OMRParams): ReadOutput {
  const n = normalize(prep.rect);
  const answers = readBubbles(n, lay, p);
  const sharp = sharpness(prep.rect, lay);
  const warnings = [...prep.warnings];
  const problems: string[] = [];
  if (prep.markers < 4) problems.push("alinhamento_parcial");
  if (prep.reprojMm > 1.6) {
    problems.push("distorcao_elevada");
    warnings.push(`Distorção geométrica elevada (${prep.reprojMm.toFixed(2)} mm).`);
  }
  if (sharp < p.minSharpness) {
    problems.push("imagem_desfocada");
    warnings.push("Imagem possivelmente desfocada.");
  }
  if (prep.pageWidthPx < 600) {
    problems.push("resolucao_insuficiente");
    warnings.push(`Folha com apenas ${Math.round(prep.pageWidthPx)} px de largura na foto.`);
  }
  if (n.black < 0.45) {
    problems.push("contraste_baixo");
    warnings.push("Contraste baixo (pouca luz ou impressão clara).");
  }
  if (problems.length) {
    // Imagem inadequada: nada é aceito automaticamente
    for (const a of answers) {
      if (!a.needsReview) {
        a.needsReview = true;
        a.reason = "imagem_inadequada";
      }
      a.confidence = Math.round(a.confidence * 0.6 * 1e4) / 1e4;
    }
  }
  return {
    answers,
    warnings,
    quality: {
      markers: prep.markers,
      reprojMm: Math.round(prep.reprojMm * 100) / 100,
      pageWidthPx: Math.round(prep.pageWidthPx),
      sharpness: Math.round(sharp),
      blackLevel: Math.round(n.black * 100) / 100,
      qrMethod: prep.qrMethod,
      problems,
      engine: ENGINE_VERSION,
    },
  };
}
