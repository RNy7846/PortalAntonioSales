// Detecção dos quadrados pretos de referência (componentes conexos escuros com forma de quadrado).
import { integral, boxMean, type Gray } from "./image";

export type Blob = { cx: number; cy: number; area: number; squareness: number; elong: number; minx: number; maxx: number; miny: number; maxy: number };

/** Binarização adaptativa (média local) + componentes conexos; devolve manchas escuras sólidas. */
export function findSolidBlobs(g: Gray, minArea: number): Blob[] {
  const { w, h, d } = g;
  const I = integral(g);
  const k = Math.max(8, Math.round(Math.min(w, h) / 10));
  const dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const m = boxMean(I, w, h, x - k, y - k, x + k + 1, y + k + 1);
      dark[y * w + x] = d[y * w + x] < m * 0.72 ? 1 : 0;
    }
  }
  // Rotulação em duas passadas com união-busca (4-conectividade)
  const labels = new Int32Array(w * h);
  const parent: number[] = [0];
  const find = (a: number) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  let next = 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!dark[i]) continue;
      const up = y > 0 ? labels[i - w] : 0;
      const left = x > 0 ? labels[i - 1] : 0;
      if (!up && !left) {
        labels[i] = next;
        parent.push(next);
        next++;
      } else if (up && left) {
        const a = find(up), b = find(left);
        labels[i] = Math.min(a, b);
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
      } else labels[i] = up || left;
    }
  }
  const n = new Float64Array(next), sx = new Float64Array(next), sy = new Float64Array(next);
  const sxx = new Float64Array(next), syy = new Float64Array(next), sxy = new Float64Array(next);
  const minx = new Int32Array(next).fill(1 << 30), maxx = new Int32Array(next).fill(-1);
  const miny = new Int32Array(next).fill(1 << 30), maxy = new Int32Array(next).fill(-1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l0 = labels[y * w + x];
      if (!l0) continue;
      const l = find(l0);
      n[l]++; sx[l] += x; sy[l] += y; sxx[l] += x * x; syy[l] += y * y; sxy[l] += x * y;
      if (x < minx[l]) minx[l] = x;
      if (x > maxx[l]) maxx[l] = x;
      if (y < miny[l]) miny[l] = y;
      if (y > maxy[l]) maxy[l] = y;
    }
  }
  const out: Blob[] = [];
  for (let l = 1; l < next; l++) {
    if (n[l] < minArea) continue;
    const mx = sx[l] / n[l], my = sy[l] / n[l];
    const vx = sxx[l] / n[l] - mx * mx, vy = syy[l] / n[l] - my * my, cxy = sxy[l] / n[l] - mx * my;
    const tr = vx + vy, det = vx * vy - cxy * cxy;
    const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const l1 = tr / 2 + disc, l2 = Math.max(1e-6, tr / 2 - disc);
    // quadrado/círculo sólido: área ≈ 12·√(λ1·λ2); anéis e letras ficam bem abaixo
    const squareness = n[l] / (12 * Math.sqrt(l1 * l2));
    out.push({ cx: mx, cy: my, area: n[l], squareness, elong: l1 / l2, minx: minx[l], maxx: maxx[l], miny: miny[l], maxy: maxy[l] });
  }
  return out.filter((b) => b.squareness > 0.82 && b.squareness < 1.2 && b.elong < 3);
}

/** Centróide refinado de um marcador na imagem em resolução total, ao redor de um ponto aproximado. */
export function refineCentroid(g: Gray, cx: number, cy: number, half: number): [number, number] | null {
  const x0 = Math.max(0, Math.floor(cx - half)), x1 = Math.min(g.w - 1, Math.ceil(cx + half));
  const y0 = Math.max(0, Math.floor(cy - half)), y1 = Math.min(g.h - 1, Math.ceil(cy + half));
  let lo = 255, hi = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const v = g.d[y * g.w + x];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (hi - lo < 40) return null;
  const thr = (lo + hi) / 2;
  let n = 0, sx = 0, sy = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (g.d[y * g.w + x] < thr) {
      n++;
      sx += x;
      sy += y;
    }
  }
  return n > 10 ? [sx / n, sy / n] : null;
}
