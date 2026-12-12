// Detecção rápida para o modo câmera: acha o QR Code e os 4 quadrados pretos num quadro do vídeo,
// para saber se o cartão inteiro está enquadrado antes de tirar a foto.
import { parseToken } from "../domain/qr";
import { homography, project, type H, type Pt } from "./geometry";
import { downscaleRGBA, toGray, type RGBA } from "./image";
import { PAGE_H, PAGE_W } from "./layout";
import { findSolidBlobs } from "./markers";
import { MARKER_CENTERS_MM, decodeQR, qrCornersMm } from "./pipeline";

export type LiveResult = {
  qrText: string | null;
  token: string | null;
  /** Centro do QR na imagem, para medir se a câmera está parada. */
  qrCenter: Pt | null;
  /** Quantos dos 4 quadrados pretos foram achados. */
  markers: number;
  /** Cantos da folha na imagem (para desenhar o contorno), na ordem horária. */
  page: Pt[] | null;
};

const EMPTY: LiveResult = { qrText: null, token: null, qrCenter: null, markers: 0, page: null };

export function liveDetect(img: RGBA): LiveResult {
  const qr = decodeQR(img);
  if (!qr) return EMPTY;
  const loc = qr.location;
  const qrPts: Pt[] = [loc.topLeftCorner, loc.topRightCorner, loc.bottomRightCorner, loc.bottomLeftCorner].map((p) => [p.x, p.y]);
  const qrCenter: Pt = [qrPts.reduce((s, p) => s + p[0], 0) / 4, qrPts.reduce((s, p) => s + p[1], 0) / 4];
  const base = { qrText: qr.data, token: parseToken(qr.data), qrCenter };
  const H0 = homography(qrCornersMm(), qrPts);
  if (!H0) return { ...base, markers: 0, page: null };

  const small = downscaleRGBA(img, 900);
  const sf = img.width / small.width;
  const minArea = Math.max(8, (Math.min(small.width, small.height) * 0.006) ** 2);
  const blobs = findSolidBlobs(toGray(small), minArea);
  const found: (Pt | null)[] = [null, null, null, null];
  const match = (Hp: H, maxMm: number) => {
    const pxPerMm = Math.hypot(project(Hp, 1, 0)[0] - project(Hp, 0, 0)[0], project(Hp, 1, 0)[1] - project(Hp, 0, 0)[1]);
    for (let i = 0; i < 4; i++) {
      if (found[i]) continue;
      const [px, py] = project(Hp, ...MARKER_CENTERS_MM[i]);
      let best: Pt | null = null, bestD = Infinity;
      for (const b of blobs) {
        const x = b.cx * sf, y = b.cy * sf;
        if (found.some((f) => f && f[0] === x && f[1] === y)) continue;
        const d = Math.hypot(x - px, y - py) / pxPerMm;
        const side = (Math.sqrt(b.area) * sf) / pxPerMm;
        if (d < maxMm && side > 5 && side < 25 && d < bestD) { bestD = d; best = [x, y]; }
      }
      if (best) found[i] = best;
    }
  };
  match(H0, 45);
  if (found.some((f) => !f) && found.filter(Boolean).length >= 2) {
    const src: Pt[] = [...qrCornersMm()], dst: Pt[] = [...qrPts];
    found.forEach((f, i) => { if (f) { src.push(MARKER_CENTERS_MM[i]); dst.push(f); } });
    const H1 = homography(src, dst);
    if (H1) match(H1, 35);
  }
  const markers = found.filter(Boolean).length;
  let Hp: H | null = H0;
  if (markers >= 3) {
    const src: Pt[] = [], dst: Pt[] = [];
    found.forEach((f, i) => { if (f) { src.push(MARKER_CENTERS_MM[i]); dst.push(f); } });
    Hp = homography([...src, ...qrCornersMm()], [...dst, ...qrPts]) ?? H0;
  }
  const page = ([[0, 0], [PAGE_W, 0], [PAGE_W, PAGE_H], [0, PAGE_H]] as Pt[]).map(([x, y]) => project(Hp!, x, y));
  return { ...base, markers, page };
}
