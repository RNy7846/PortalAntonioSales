// Acha todos os QR Codes de uma imagem. O jsQR lê um código por vez e se confunde quando há vários
// lado a lado, então primeiro localizamos as regiões com textura de QR Code (muitas trocas entre claro
// e escuro) e cada região é lida separadamente. Cada código lido é apagado antes da próxima busca.
import jsQR from "jsqr";

export type CoverCode = { bytes: number[]; text: string };
type Img = { data: Uint8ClampedArray; w: number; h: number };

const isCard = (t: string) => /^GB[1M]:/.test(t);

function decodeLoop(img: Img, out: CoverCode[], seen: Set<string>, max = 4): number {
  let found = 0;
  for (let n = 0; n < max; n++) {
    let r: ReturnType<typeof jsQR> = null;
    try {
      r = jsQR(img.data, img.w, img.h, { inversionAttempts: "dontInvert" });
    } catch {
      r = null;
    }
    if (!r) break;
    const key = r.binaryData.join(",");
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ bytes: r.binaryData, text: r.data });
      found++;
    }
    if (isCard(r.data)) break;
    const l = r.location;
    const pts = [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner];
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const m = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.12;
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - m)), x1 = Math.min(img.w - 1, Math.ceil(Math.max(...xs) + m));
    const y0 = Math.max(0, Math.floor(Math.min(...ys) - m)), y1 = Math.min(img.h - 1, Math.ceil(Math.max(...ys) + m));
    for (let y = y0; y <= y1; y++) img.data.fill(255, (y * img.w + x0) * 4, (y * img.w + x1 + 1) * 4);
  }
  return found;
}

/** Recorte (com redução, se ficar grande) de uma parte da imagem. */
function crop(src: Img, x0: number, y0: number, cw: number, ch: number, maxSide: number): Img {
  const s = Math.min(1, maxSide / Math.max(cw, ch));
  const w = Math.max(1, Math.round(cw * s)), h = Math.max(1, Math.round(ch * s));
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = y0 + Math.min(ch - 1, Math.floor(y / s));
    for (let x = 0; x < w; x++) {
      const sx = x0 + Math.min(cw - 1, Math.floor(x / s));
      const i = (sy * src.w + sx) * 4, o = (y * w + x) * 4;
      data[o] = src.data[i];
      data[o + 1] = src.data[i + 1];
      data[o + 2] = src.data[i + 2];
      data[o + 3] = 255;
    }
  }
  return { data, w, h };
}

type Box = { x0: number; y0: number; x1: number; y1: number };

/** Regiões com textura de QR Code, em pixels da imagem. */
export function qrRegions(img: Img): Box[] {
  const { data, w, h } = img;
  const cell = Math.max(6, Math.round(Math.max(w, h) / 140));
  const gw = Math.floor(w / cell), gh = Math.floor(h / cell);
  const dense = new Uint8Array(gw * gh);
  const lum = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
  };
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let lo = 255, hi = 0;
      for (let y = gy * cell; y < (gy + 1) * cell; y += 2) for (let x = gx * cell; x < (gx + 1) * cell; x += 2) {
        const v = lum(x, y);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo < 50) continue;
      const mid = (hi + lo) / 2;
      let flips = 0, darkRows = 0;
      for (const fy of [0.25, 0.5, 0.75]) {
        const y = gy * cell + Math.floor(cell * fy);
        let prev = lum(gx * cell, y) < mid, dark = 0;
        for (let x = gx * cell + 1; x < (gx + 1) * cell; x++) {
          const d = lum(x, y) < mid;
          if (d !== prev) flips++;
          if (d) dark++;
          prev = d;
        }
        if (dark > cell * 0.2) darkRows++;
      }
      if (flips >= 2 && darkRows >= 2) dense[gy * gw + gx] = 1;
    }
  }
  // fecha buracos de 1 célula (áreas brancas dentro do código)
  const grown = new Uint8Array(dense);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    if (dense[gy * gw + gx]) continue;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = gx + dx, y = gy + dy;
      if (x >= 0 && y >= 0 && x < gw && y < gh && dense[y * gw + x]) n++;
    }
    if (n >= 5) grown[gy * gw + gx] = 1;
  }
  const label = new Int32Array(gw * gh).fill(-1);
  const boxes: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < gw * gh; start++) {
    if (!grown[start] || label[start] >= 0) continue;
    const b = { x0: gw, y0: gh, x1: 0, y1: 0 };
    let count = 0;
    label[start] = boxes.length;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const px = p % gw, py = (p - px) / gw;
      count++;
      if (px < b.x0) b.x0 = px;
      if (py < b.y0) b.y0 = py;
      if (px > b.x1) b.x1 = px;
      if (py > b.y1) b.y1 = py;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = px + dx, y = py + dy;
        if (x < 0 || y < 0 || x >= gw || y >= gh) continue;
        const q = y * gw + x;
        if (grown[q] && label[q] < 0) { label[q] = boxes.length; stack.push(q); }
      }
    }
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    // um QR Code é um bloco quase quadrado e bem preenchido; linhas de texto são finas
    if (bw >= 4 && bh >= 4 && count >= bw * bh * 0.45 && Math.max(bw, bh) <= Math.min(bw, bh) * 3.5) {
      boxes.push({ x0: b.x0 * cell, y0: b.y0 * cell, x1: (b.x1 + 1) * cell, y1: (b.y1 + 1) * cell });
    } else {
      boxes.push({ x0: -1, y0: -1, x1: -1, y1: -1 });
    }
  }
  return boxes.filter((b) => b.x0 >= 0).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

function readBox(src: Img, b: Box, out: CoverCode[], seen: Set<string>): number {
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  const m = Math.round(Math.max(bw, bh) * 0.15);
  const x0 = Math.max(0, b.x0 - m), y0 = Math.max(0, b.y0 - m);
  const x1 = Math.min(src.w, b.x1 + m), y1 = Math.min(src.h, b.y1 + m);
  return decodeLoop(crop(src, x0, y0, x1 - x0, y1 - y0, 900), out, seen);
}

export function findCodes(data: Uint8ClampedArray, w: number, h: number, thorough: boolean): CoverCode[] {
  const out: CoverCode[] = [];
  const seen = new Set<string>();
  const img: Img = { data: new Uint8ClampedArray(data), w, h };
  decodeLoop(img, out, seen);
  if (out.some((c) => isCard(c.text))) return out;
  for (const b of qrRegions(img)) {
    if (readBox(img, b, out, seen) || !thorough) continue;
    // região com mais de um código grudado: tenta pedaços menores
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    if (Math.max(bw, bh) < 120) continue;
    for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5], [0.5, 0.5]]) {
      const sw = Math.round(Math.min(bw, bh) * 0.6), sh = sw;
      const x0 = b.x0 + Math.round((bw - sw) * fx), y0 = b.y0 + Math.round((bh - sh) * fy);
      readBox(img, { x0, y0, x1: x0 + sw, y1: y0 + sh }, out, seen);
    }
  }
  return out;
}
