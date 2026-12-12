// Importação de estudantes de planilhas XLSX, XLS ou CSV com identificação automática das colunas.
import type { Classroom, Student } from "../db/db";

export type Field = "fullName" | "registration" | "classroom";
export const FIELD_LABELS: Record<Field, string> = { fullName: "Nome do estudante", registration: "Matrícula (opcional)", classroom: "Turma" };

const KEYWORDS: Record<Field, string[]> = {
  fullName: ["nome completo", "nome do aluno", "nome do estudante", "nome", "aluno", "estudante", "discente"],
  registration: ["matricula", "numero de matricula", "codigo do aluno", "codigo", "ra", "id", "inep", "identificador", "mat"],
  classroom: ["turma", "classe", "serie", "sala"],
};

export const norm = (s: unknown) =>
  String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

const cell = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? String(v) : String(v ?? "").replace(/\s+/g, " ").trim());

export type Parsed = { columns: string[]; rows: string[][]; headerDetected: boolean; mapping: Record<Field, number | null> };

function headerScore(row: string[]): number {
  return row.filter((c) => {
    const n = norm(c);
    return n && Object.values(KEYWORDS).some((ks) => ks.some((k) => n === k || n.startsWith(k + " ") || n.split(" ").includes(k)));
  }).length;
}

export function suggestMapping(columns: string[]): Record<Field, number | null> {
  const mapping: Record<Field, number | null> = { fullName: null, registration: null, classroom: null };
  const used = new Set<number>();
  for (const f of ["fullName", "registration", "classroom"] as Field[]) {
    let best: number | null = null, bestScore = 0;
    columns.forEach((col, i) => {
      if (used.has(i)) return;
      const n = norm(col);
      KEYWORDS[f].forEach((kw, rank) => {
        const s = n === kw ? 100 - rank : n.split(" ").includes(kw) || n.startsWith(kw) ? 50 - rank : 0;
        if (s > bestScore) { bestScore = s; best = i; }
      });
    });
    if (best !== null) { mapping[f] = best; used.add(best); }
  }
  return mapping;
}

/** Lê a planilha (a biblioteca SheetJS é carregada só quando necessário). */
export async function parseSpreadsheet(file: File): Promise<Parsed> {
  const XLSX = await import("xlsx");
  const buf = await file.arrayBuffer();
  const isText = /\.(csv|txt)$/i.test(file.name) || file.type.startsWith("text/");
  let wb;
  try {
    if (isText) {
      // CSV: UTF-8 (com ou sem BOM) ou, se não for UTF-8 válido, Windows-1252 (Excel em português)
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
      } catch {
        text = new TextDecoder("windows-1252").decode(buf);
      }
      wb = XLSX.read(text.replace(/^﻿/, ""), { type: "string", raw: true });
    } else {
      if (/\.xls$/i.test(file.name)) {
        // .xls antigo pode usar codificações legadas (acentos)
        const cptable = await import("xlsx/dist/cpexcel.full.mjs");
        XLSX.set_cptable(cptable);
      }
      wb = XLSX.read(buf, { type: "array" });
    }
  } catch {
    throw new Error("Não foi possível ler a planilha. Use XLSX, XLS ou CSV.");
  }
  const sheet = wb.SheetNames.map((n) => wb.Sheets[n]).sort((a, b) => (XLSX.utils.decode_range(b["!ref"] || "A1").e.r) - (XLSX.utils.decode_range(a["!ref"] || "A1").e.r))[0];
  const raw: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, defval: "" });
  const rows = raw.map((r) => r.map(cell)).filter((r) => r.some(Boolean));
  if (!rows.length) throw new Error("A planilha está vazia.");
  if (rows.length > 3000) throw new Error("A planilha tem linhas demais (limite de 3000).");
  let hIdx = 0, hScore = -1;
  rows.slice(0, 10).forEach((r, i) => { const s = headerScore(r); if (s > hScore) { hScore = s; hIdx = i; } });
  const headerDetected = hScore > 0;
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(width - r.length).fill("")];
  const columns = headerDetected ? pad(rows[hIdx]).map((c, i) => c || `Coluna ${i + 1}`) : Array.from({ length: width }, (_, i) => `Coluna ${i + 1}`);
  const body = (headerDetected ? rows.slice(hIdx + 1) : rows).map(pad);
  return { columns, rows: body, headerDetected, mapping: headerDetected ? suggestMapping(columns) : { fullName: null, registration: null, classroom: null } };
}

/** Reconhece "1A", "1º A", "1° ano A", "1 ANO - B", "3ª série C" etc. como "1º A". */
export function canonicalClassName(s: string): string | null {
  const m = norm(s).match(/\b([1-3])\s*(?:o|a)?\s*(?:ano|serie|s)?\s*([abc])\b/);
  return m ? `${m[1]}º ${m[2].toUpperCase()}` : null;
}

export function findClassroom(name: string, classes: Classroom[]): Classroom | undefined {
  const canon = canonicalClassName(name);
  return classes.find((c) => (canon && canonicalClassName(c.name) === canon) || norm(c.name) === norm(name));
}

export type RowResult = {
  index: number;
  fullName: string;
  registration: string;
  classroomId: string | null;
  classroomLabel: string;
  action: "create" | "update" | "unchanged" | "skip";
  existingId?: string;
  errors: string[];
  warnings: string[];
};

export function validateRows(
  rows: { fullName: string; registration: string; classroom: string }[],
  classes: Classroom[],
  existing: Student[],
  fixedClassroomId: string | null,
): RowResult[] {
  const seenReg = new Map<string, number>();
  const seenName = new Map<string, number>();
  return rows.map((r, index) => {
    const res: RowResult = {
      index,
      fullName: r.fullName.replace(/\s+/g, " ").trim().slice(0, 200),
      registration: r.registration.trim().slice(0, 60),
      classroomId: fixedClassroomId,
      classroomLabel: "",
      action: "create",
      errors: [],
      warnings: [],
    };
    if (!res.fullName) res.errors.push("Nome ausente.");
    else if (res.fullName.length < 3) res.errors.push("Nome muito curto.");
    if (!fixedClassroomId) {
      const c = r.classroom ? findClassroom(r.classroom, classes) : undefined;
      if (!r.classroom) res.errors.push("Turma não informada.");
      else if (!c) res.errors.push(`Turma "${r.classroom}" não encontrada (use 1º a 3º, A a C).`);
      else res.classroomId = c.id;
    }
    res.classroomLabel = classes.find((c) => c.id === res.classroomId)?.name ?? r.classroom;
    if (res.registration) {
      const prev = seenReg.get(res.registration);
      if (prev !== undefined) res.errors.push(`Matrícula repetida na planilha (linha ${prev + 1}).`);
      else seenReg.set(res.registration, index);
    }
    const nk = `${res.classroomId}:${norm(res.fullName)}`;
    if (res.fullName && seenName.has(nk)) res.warnings.push(`Nome repetido na mesma turma (linha ${seenName.get(nk)! + 1}).`);
    else seenName.set(nk, index);

    const match =
      (res.registration && existing.find((s) => s.registration && s.registration === res.registration)) ||
      existing.find((s) => s.classroomId === res.classroomId && norm(s.fullName) === norm(res.fullName));
    if (match) {
      res.existingId = match.id;
      const same = norm(match.fullName) === norm(res.fullName) && match.classroomId === res.classroomId && (match.registration || "") === res.registration && match.active;
      res.action = same ? "unchanged" : "update";
      if (match.classroomId !== res.classroomId) res.warnings.push(`Estudante já cadastrado em outra turma; será transferido.`);
    }
    if (res.errors.length) res.action = "skip";
    return res;
  });
}
