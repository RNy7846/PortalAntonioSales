import qrcode from "qrcode-generator";

export const QR_PREFIX = "GB1:";
const TOKEN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const SHORT_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem 0/O, 1/I

function randomString(alphabet: string, n: number): string {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s;
}

/** Token opaco de 80 bits: o QR Code não contém nenhum dado pessoal. */
export const newToken = () => randomString(TOKEN_ALPHABET, 16);
export const newShortCode = () => randomString(SHORT_ALPHABET, 8);
export const formatShortCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;

export const qrPayload = (token: string) => `${QR_PREFIX}${token}`;

export function parseToken(text: string | null | undefined): string | null {
  if (!text || !text.startsWith(QR_PREFIX)) return null;
  const t = text.slice(QR_PREFIX.length).trim();
  return /^[A-Z2-7]{16}$/.test(t) ? t : null;
}

/** Matriz do QR (versão 1, correção M, modo alfanumérico): true = módulo escuro. Sem zona de silêncio. */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(1, "M");
  qr.addData(text, "Alphanumeric");
  qr.make();
  const n = qr.getModuleCount();
  const m: boolean[][] = [];
  for (let r = 0; r < n; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < n; c++) row.push(qr.isDark(r, c));
    m.push(row);
  }
  return m;
}

/** QR da máscara do gabarito: "GBM:" + 16 caracteres derivados do código da avaliação. */
export const MASK_PREFIX = "GBM:";
export function maskPayload(evaluationId: string): string {
  const hex = evaluationId.replace(/[^0-9a-f]/gi, "").padEnd(20, "0").slice(0, 20);
  let bits = "";
  for (const h of hex) bits += parseInt(h, 16).toString(2).padStart(4, "0");
  let out = "";
  for (let i = 0; i < 80; i += 5) out += TOKEN_ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  return MASK_PREFIX + out;
}

/** Matriz de um QR com dados binários (modo byte, versão automática, correção M). */
export function qrMatrixBytes(bytes: Uint8Array): boolean[][] {
  const qr = qrcode(0, "M");
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  qr.addData(s, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  const m: boolean[][] = [];
  for (let r = 0; r < n; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < n; c++) row.push(qr.isDark(r, c));
    m.push(row);
  }
  return m;
}
