export function fmtScore(v: number | null | undefined, decimals = 1): string {
  if (v === null || v === undefined) return "-";
  return v.toLocaleString("pt-BR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function fmtNum(v: number | null | undefined, max = 2): string {
  if (v === null || v === undefined) return "-";
  return v.toLocaleString("pt-BR", { maximumFractionDigits: max });
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  return d.toLocaleDateString("pt-BR");
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

export const SCAN_STATUS: Record<string, { label: string; tone: Tone }> = {
  queued: { label: "Na fila", tone: "slate" },
  processing: { label: "Lendo...", tone: "blue" },
  read: { label: "Corrigido", tone: "green" },
  needs_review: { label: "Revisar", tone: "amber" },
  reviewed: { label: "Revisado", tone: "green" },
  unidentified: { label: "Não identificado", tone: "red" },
  duplicate: { label: "Foto repetida", tone: "violet" },
  error: { label: "Erro", tone: "red" },
  discarded: { label: "Descartada", tone: "slate" },
  superseded: { label: "Substituída", tone: "slate" },
};

export const ANSWER_STATUS: Record<string, { label: string; tone: Tone }> = {
  marked: { label: "Confirmada", tone: "green" },
  blank: { label: "Em branco", tone: "slate" },
  multiple: { label: "Marcação dupla", tone: "red" },
  weak: { label: "Marcação fraca", tone: "amber" },
  incomplete: { label: "Incompleta", tone: "amber" },
  erasure: { label: "Possível rasura", tone: "amber" },
};

export type Tone = "slate" | "blue" | "green" | "amber" | "red" | "violet";
