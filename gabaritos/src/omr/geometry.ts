// Homografia (correção de rotação, inclinação e perspectiva) e retificação da imagem.
import type { RGBA } from "./image";

export type Pt = [number, number];
export type H = number[]; // 3x3 em ordem de linha, h[8] = 1

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / M[i][i]);
}

function normalizer(pts: Pt[]): { T: H; apply: (p: Pt) => Pt } {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const md = pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length || 1;
  const s = Math.SQRT2 / md;
  return { T: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1], apply: (p) => [(p[0] - cx) * s, (p[1] - cy) * s] };
}

export function mul(a: H, b: H): H {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
}

export function invert(m: H): H | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) return null;
  const inv = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det);
  return inv.map((v) => v / inv[8]);
}

/** Homografia src -> dst por mínimos quadrados (DLT normalizada), com 4 ou mais pontos. */
export function homography(src: Pt[], dst: Pt[]): H | null {
  if (src.length < 4 || src.length !== dst.length) return null;
  const ns = normalizer(src), nd = normalizer(dst);
  const S = src.map(ns.apply), D = dst.map(nd.apply);
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const Atb = new Array(8).fill(0);
  const add = (row: number[], v: number) => {
    for (let i = 0; i < 8; i++) {
      Atb[i] += row[i] * v;
      for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j];
    }
  };
  for (let k = 0; k < S.length; k++) {
    const [x, y] = S[k], [u, v] = D[k];
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const h = solve(AtA, Atb);
  if (!h) return null;
  const Hn: H = [...h, 1];
  const TdInv = invert(nd.T);
  if (!TdInv) return null;
  const Hm = mul(mul(TdInv, Hn), ns.T);
  return Hm.map((v) => v / Hm[8]);
}

export function project(m: H, x: number, y: number): Pt {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

/** Retifica: para cada pixel (x,y) da saída, amostra a imagem em H·(x,y) (H: saída -> imagem). */
export function warp(img: RGBA, m: H, outW: number, outH: number): RGBA {
  const out = new Uint8ClampedArray(outW * outH * 4);
  const { width: W, height: Hh, data } = img;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const w = m[6] * x + m[7] * y + m[8];
      const sx = (m[0] * x + m[1] * y + m[2]) / w;
      const sy = (m[3] * x + m[4] * y + m[5]) / w;
      const q = (y * outW + x) * 4;
      if (sx < 0 || sy < 0 || sx >= W - 1 || sy >= Hh - 1) {
        out[q] = out[q + 1] = out[q + 2] = 255;
        out[q + 3] = 255;
        continue;
      }
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
      const p00 = (y0 * W + x0) * 4, p01 = p00 + 4, p10 = p00 + W * 4, p11 = p10 + 4;
      for (let c = 0; c < 3; c++) {
        const top = data[p00 + c] * (1 - fx) + data[p01 + c] * fx;
        const bot = data[p10 + c] * (1 - fx) + data[p11 + c] * fx;
        out[q + c] = top * (1 - fy) + bot * fy;
      }
      out[q + 3] = 255;
    }
  }
  return { width: outW, height: outH, data: out };
}

export function reprojectionError(m: H, src: Pt[], dst: Pt[]): number {
  if (!src.length) return 0;
  return src.reduce((s, p, i) => {
    const [x, y] = project(m, p[0], p[1]);
    return s + Math.hypot(x - dst[i][0], y - dst[i][1]);
  }, 0) / src.length;
}
