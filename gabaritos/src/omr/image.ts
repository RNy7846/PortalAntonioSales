// Utilidades de imagem em TypeScript puro (funcionam no navegador, em Web Workers e no Node).

export type RGBA = { width: number; height: number; data: Uint8ClampedArray };
export type Gray = { w: number; h: number; d: Float32Array };

/** Escala de cinza: "luma" (padrão) ou "min" (menor canal, realça tinta azul). */
export function toGray(img: RGBA, mode: "luma" | "min" = "luma"): Gray {
  const { width: w, height: h, data } = img;
  const d = new Float32Array(w * h);
  for (let i = 0, p = 0; i < d.length; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    d[i] = mode === "min" ? Math.min(r, g, b) : 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return { w, h, d };
}

/** Redução por média de área (fator inteiro). */
export function downscaleGray(g: Gray, f: number): Gray {
  if (f <= 1) return g;
  const w = Math.floor(g.w / f), h = Math.floor(g.h / f);
  const d = new Float32Array(w * h);
  const inv = 1 / (f * f);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let yy = 0; yy < f; yy++) {
        const row = (y * f + yy) * g.w + x * f;
        for (let xx = 0; xx < f; xx++) s += g.d[row + xx];
      }
      d[y * w + x] = s * inv;
    }
  }
  return { w, h, d };
}

/** Redimensiona RGBA por média de área para que o maior lado tenha no máximo `maxSide`. */
export function downscaleRGBA(img: RGBA, maxSide: number): RGBA {
  const f = Math.ceil(Math.max(img.width, img.height) / maxSide);
  if (f <= 1) return img;
  const w = Math.floor(img.width / f), h = Math.floor(img.height / f);
  const out = new Uint8ClampedArray(w * h * 4);
  const inv = 1 / (f * f);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let yy = 0; yy < f; yy++) {
        let p = ((y * f + yy) * img.width + x * f) * 4;
        for (let xx = 0; xx < f; xx++, p += 4) {
          r += img.data[p];
          g += img.data[p + 1];
          b += img.data[p + 2];
        }
      }
      const q = (y * w + x) * 4;
      out[q] = r * inv;
      out[q + 1] = g * inv;
      out[q + 2] = b * inv;
      out[q + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

/** Imagem integral (soma acumulada) para médias locais em O(1). */
export function integral(g: Gray): Float64Array {
  const W = g.w + 1;
  const I = new Float64Array(W * (g.h + 1));
  for (let y = 0; y < g.h; y++) {
    let row = 0;
    for (let x = 0; x < g.w; x++) {
      row += g.d[y * g.w + x];
      I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row;
    }
  }
  return I;
}

export function boxMean(I: Float64Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number): number {
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1);
  const W = w + 1;
  const area = (x1 - x0) * (y1 - y0);
  if (area <= 0) return 0;
  return (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / area;
}

/** Filtro de máximo/mínimo separável com janela quadrada (2k+1). */
function minMaxFilter(g: Gray, k: number, max: boolean): Gray {
  const { w, h } = g;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const pick = max ? Math.max : Math.min;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = g.d[y * w + x];
      const a = Math.max(0, x - k), b = Math.min(w - 1, x + k);
      for (let xx = a; xx <= b; xx++) v = pick(v, g.d[y * w + xx]);
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    const a = Math.max(0, y - k), b = Math.min(h - 1, y + k);
    for (let x = 0; x < w; x++) {
      let v = tmp[y * w + x];
      for (let yy = a; yy <= b; yy++) v = pick(v, tmp[yy * w + x]);
      out[y * w + x] = v;
    }
  }
  return { w, h, d: out };
}

/** Fechamento morfológico (remove traços escuros menores que a janela). */
export function closing(g: Gray, k: number): Gray {
  return minMaxFilter(minMaxFilter(g, k, true), k, false);
}

export function boxBlur(g: Gray, k: number): Gray {
  const I = integral(g);
  const d = new Float32Array(g.w * g.h);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) d[y * g.w + x] = boxMean(I, g.w, g.h, x - k, y - k, x + k + 1, y + k + 1);
  return { w: g.w, h: g.h, d };
}

/** Amostragem bilinear de uma imagem em tons de cinza. */
export function sampleGray(g: Gray, x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const cx0 = Math.min(Math.max(x0, 0), g.w - 1), cx1 = Math.min(Math.max(x0 + 1, 0), g.w - 1);
  const cy0 = Math.min(Math.max(y0, 0), g.h - 1), cy1 = Math.min(Math.max(y0 + 1, 0), g.h - 1);
  const a = g.d[cy0 * g.w + cx0], b = g.d[cy0 * g.w + cx1], c = g.d[cy1 * g.w + cx0], e = g.d[cy1 * g.w + cx1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
}

/** Amplia por interpolação bilinear para o tamanho dado. */
export function upscaleGray(g: Gray, w: number, h: number): Gray {
  const d = new Float32Array(w * h);
  const sx = g.w / w, sy = g.h / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = sampleGray(g, (x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5);
  return { w, h, d };
}

export function grayToRGBA(g: Gray): RGBA {
  const data = new Uint8ClampedArray(g.w * g.h * 4);
  for (let i = 0; i < g.d.length; i++) {
    const v = g.d[i];
    data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
  }
  return { width: g.w, height: g.h, data };
}

export function percentile(values: Float32Array | number[], p: number): number {
  if (!values.length) return 0;
  const a = Array.from(values).sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.round((p / 100) * (a.length - 1))))];
}
