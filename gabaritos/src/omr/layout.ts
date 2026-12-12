// Geometria do cartão-resposta (fonte única para o PDF e para a leitura).
// Coordenadas em milímetros, origem no canto superior esquerdo da folha A4, eixo y para baixo.
// Mudanças que alterem posições exigem nova LAYOUT_VERSION (cartões impressos guardam a versão).

export const LAYOUT_VERSION = 2;
export const PAGE_W = 210;
export const PAGE_H = 297;
export const LETTERS = "ABCDEFGH";

/** Quadrados pretos sólidos de referência nos 4 cantos. */
export const MARKER_SIZE = 12;
export const MARKERS: [number, number][] = [
  [10, 10], // superior esquerdo
  [PAGE_W - 10 - MARKER_SIZE, 10], // superior direito
  [PAGE_W - 10 - MARKER_SIZE, PAGE_H - 10 - MARKER_SIZE], // inferior direito
  [10, PAGE_H - 10 - MARKER_SIZE], // inferior esquerdo
];
export const markerCenter = (i: number): [number, number] => [MARKERS[i][0] + MARKER_SIZE / 2, MARKERS[i][1] + MARKER_SIZE / 2];

/** Área do QR Code (inclui zona de silêncio de 2 módulos de cada lado). */
export const QR_X = 166;
export const QR_Y = 30;
export const QR_SIZE = 32;
export const QR_MODULES = 21; // QR versão 1
export const QR_CELL = QR_SIZE / (QR_MODULES + 4);

export const GRID_TOP = 100;
export const GRID_BOTTOM = 268;
export const GRID_LEFT = 16;
export const GRID_RIGHT = 194;
export const LABEL_W = 10;
export const COL_GAP = 8;
export const HEADER_H = 6;

export type Bubble = { q: number; a: number; letter: string; cx: number; cy: number; r: number };
export type Column = { x: number; first: number; last: number };
export type SheetLayout = {
  version: number;
  numQuestions: number;
  numAlternatives: number;
  pitch: number;
  radius: number;
  rows: number;
  columns: Column[];
  bubbles: Bubble[];
};

export class LayoutError extends Error {}

export function rowY(pitch: number, row: number) {
  return GRID_TOP + HEADER_H + pitch * (row + 0.5);
}

export function bubblesFor(lay: SheetLayout, q: number): Bubble[] {
  const k = lay.numAlternatives;
  return lay.bubbles.slice((q - 1) * k, q * k);
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

export function computeLayout(numQuestions: number, numAlternatives: number, version = LAYOUT_VERSION): SheetLayout {
  if (version !== LAYOUT_VERSION) throw new LayoutError(`Versão de layout não suportada: ${version}`);
  if (!(numQuestions >= 1 && numQuestions <= 150)) throw new LayoutError("A quantidade de questões deve estar entre 1 e 150.");
  if (!(numAlternatives >= 2 && numAlternatives <= 8)) throw new LayoutError("A quantidade de alternativas deve estar entre 2 e 8.");
  const gridW = GRID_RIGHT - GRID_LEFT;
  const gridH = GRID_BOTTOM - GRID_TOP - HEADER_H;
  let chosen: { pitch: number; rowsAvail: number; colW: number } | null = null;
  for (let pitch = 7.5; pitch >= 4.5 - 1e-9; pitch = Math.round((pitch - 0.25) * 100) / 100) {
    const colW = LABEL_W + numAlternatives * pitch;
    const rowsAvail = Math.min(Math.floor(gridH / pitch), 30);
    const colsAvail = Math.floor((gridW + COL_GAP) / (colW + COL_GAP));
    if (colsAvail >= 1 && rowsAvail * colsAvail >= numQuestions) {
      chosen = { pitch, rowsAvail, colW };
      break;
    }
  }
  if (!chosen) throw new LayoutError("As questões não cabem em uma folha A4 com essa quantidade de alternativas.");
  const { pitch, rowsAvail, colW } = chosen;
  const ncols = Math.max(1, Math.ceil(numQuestions / rowsAvail));
  const rows = Math.ceil(numQuestions / ncols);
  const totalW = ncols * colW + (ncols - 1) * COL_GAP;
  const x0 = GRID_LEFT + (gridW - totalW) / 2;
  const radius = round3(pitch * 0.34);
  const lay: SheetLayout = { version, numQuestions, numAlternatives, pitch, radius, rows, columns: [], bubbles: [] };
  let q = 1;
  for (let c = 0; c < ncols; c++) {
    const cx0 = x0 + c * (colW + COL_GAP);
    const first = q;
    for (let row = 0; row < rows && q <= numQuestions; row++, q++) {
      const cy = rowY(pitch, row);
      for (let a = 0; a < numAlternatives; a++) {
        lay.bubbles.push({ q, a, letter: LETTERS[a], cx: round3(cx0 + LABEL_W + pitch * (a + 0.5)), cy: round3(cy), r: radius });
      }
    }
    lay.columns.push({ x: cx0, first, last: q - 1 });
  }
  return lay;
}
