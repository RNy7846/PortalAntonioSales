// Planilha de notas (XLSX com uma aba por turma + resumo) e CSV.
import type { Evaluation } from "../db/db";
import { SITUATION_LABEL, stats, type ResultRow } from "./results";
import { sectionRanges } from "./cadernos";
import { roundScore } from "./grading";

/** Colunas fixas. Num caderno por área entram, antes da nota geral, acertos e nota de cada disciplina. */
function head(ev: Evaluation) {
  const secs = sectionRanges(ev.sections);
  return [
    "Nº", "Matrícula", "Nome do estudante", "Turma", "Acertos", "Erros", "Em branco", "Marcação dupla",
    ...secs.flatMap((s) => [`${s.name} (acertos de ${s.count})`, `${s.name} (nota)`]),
    secs.length ? "Nota geral" : "Nota", "Situação", "Nota alterada (justificativa)",
  ];
}
/** Posições (a partir de 1) das colunas de nota. */
function scoreCols(ev: Evaluation) {
  const n = sectionRanges(ev.sections).length;
  return { sections: Array.from({ length: n }, (_, i) => 10 + i * 2), final: 9 + n * 2 };
}

function answersOf(r: ResultRow, n: number): string[] {
  const by = new Map((r.grade?.details ?? []).map((d) => [d.q, d]));
  return Array.from({ length: n }, (_, i) => {
    const d = by.get(i + 1);
    if (!r.grade || !d) return "";
    if (d.given === null) return "?";
    return d.given ? d.given.replace(",", "/") : "-";
  });
}

function rowValues(r: ResultRow, i: number, ev: Evaluation) {
  const g = r.grade;
  return [
    i + 1,
    r.student.registration || "",
    r.student.fullName,
    r.classroom.name,
    g && r.situation !== "no_key" ? g.correct : null,
    g && r.situation !== "no_key" ? g.wrong : null,
    g && r.situation !== "no_key" ? g.blank : null,
    g && r.situation !== "no_key" ? g.multiple : null,
    ...sectionRanges(ev.sections).flatMap((_, k) => {
      const x = g && r.situation !== "no_key" ? g.sections[k] : undefined;
      return [x ? x.correct : null, x ? x.score : null];
    }),
    g?.final ?? null,
    SITUATION_LABEL[r.situation],
    g?.override ? `${g.override.reason} (calculada: ${g.computed?.toFixed(ev.decimals).replace(".", ",")})` : "",
  ];
}

export function fileBase(ev: Evaluation, suffix = "") {
  const slug = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 50);
  return `notas_${slug(ev.title)}${suffix ? "_" + slug(suffix) : ""}`;
}

export async function buildXlsx(ev: Evaluation, byClass: { name: string; rows: ResultRow[] }[], school: string): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Gabaritos";
  const numFmt = ev.decimals === 0 ? "0" : "0." + "0".repeat(ev.decimals);
  const qHead = Array.from({ length: ev.numQuestions }, (_, i) => `Q${i + 1}`);
  const blue = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E79" } } as const;

  // Resumo
  const rs = wb.addWorksheet("Resumo");
  rs.addRow([ev.title]).font = { bold: true, size: 14 };
  rs.addRow([[school, ev.subject, ev.appliedOn ? ev.appliedOn.split("-").reverse().join("/") : ""].filter(Boolean).join(" · ")]).font = { color: { argb: "FF555555" } };
  rs.addRow([]);
  const secs = sectionRanges(ev.sections);
  const h = rs.addRow(["Turma", "Estudantes", "Com nota", "Revisão pendente", "Sem cartão corrigido", "Média", "Maior nota", "Menor nota", ...secs.map((s) => `Média ${s.name}`)]);
  h.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = blue; c.alignment = { wrapText: true, vertical: "middle" }; });
  for (const cls of byClass) {
    const st = stats(cls.rows, ev);
    const means = secs.map((_, k) => {
      const v = cls.rows.map((r) => (r.situation === "ok" ? r.grade?.sections[k]?.score : null)).filter((x): x is number => typeof x === "number");
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    });
    const r = rs.addRow([cls.name, st.students, st.graded, st.pending, st.noScan, st.mean, st.max, st.min, ...means]);
    [6, 7, 8, ...secs.map((_, k) => 9 + k)].forEach((i) => (r.getCell(i).numFmt = ev.decimals === 0 ? "0.0" : "0." + "0".repeat(Math.max(2, ev.decimals))));
  }
  rs.addRow([]);
  rs.addRow(["Distribuição das notas (todas as turmas)"]).font = { bold: true };
  const all = stats(byClass.flatMap((c) => c.rows), ev);
  for (const b of all.bins) rs.addRow([`${b.from.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} a ${b.to.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}`, b.count]);
  rs.columns.forEach((c, i) => (c.width = i === 0 ? 34 : 14));

  // Uma aba por turma
  for (const cls of byClass) {
    const ws = wb.addWorksheet(cls.name.replace(/[\\/*?:[\]]/g, "-").slice(0, 31), { views: [{ state: "frozen", xSplit: 3, ySplit: 1 }] });
    const HEAD = head(ev);
    const cols = scoreCols(ev);
    const headRow = ws.addRow([...HEAD, ...qHead]);
    headRow.eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = blue;
      c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });
    headRow.height = secs.length ? 45 : 30;
    cls.rows.forEach((r, i) => {
      const row = ws.addRow([...rowValues(r, i, ev), ...answersOf(r, ev.numQuestions)]);
      row.getCell(cols.final).numFmt = numFmt;
      row.getCell(cols.final).font = { bold: true };
      for (const c of cols.sections) row.getCell(c).numFmt = numFmt;
      const color = r.situation === "no_scan" ? "FFF8D7DA" : r.situation === "pending" ? "FFFFF3CD" : null;
      if (color) row.eachCell({ includeEmpty: true }, (c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } }));
      row.eachCell({ includeEmpty: true }, (c) => (c.border = { bottom: { style: "thin", color: { argb: "FFD0D7DE" } } }));
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, cls.rows.length + 1), column: HEAD.length + qHead.length } };
    const widths = [5, 13, 38, 9, 8, 7, 9, 9, ...secs.flatMap(() => [10, 10]), 8, 20, 34];
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    for (let i = 0; i < qHead.length; i++) ws.getColumn(HEAD.length + i + 1).width = 5;
    const st = stats(cls.rows, ev);
    ws.addRow([]);
    const sum = ws.addRow(["", "", `Média: ${st.mean === null ? "-" : st.mean.toFixed(2).replace(".", ",")}   Maior: ${st.max ?? "-"}   Menor: ${st.min ?? "-"}   Estudantes: ${st.students}`]);
    sum.font = { italic: true, color: { argb: "FF555555" } };
  }

  // Gabarito
  if (ev.key) {
    const gk = wb.addWorksheet("Gabarito");
    const gh = gk.addRow(["Questão", "Resposta", "Valor", "Anulada", ...(secs.length ? ["Disciplina"] : [])]);
    gh.font = { bold: true };
    ev.key.forEach((k) => gk.addRow([k.q, k.correct.replace(",", "/"), k.weight, k.annulled ? "Sim" : "Não", ...(secs.length ? [secs.find((r) => k.q >= r.from && k.q <= r.to)?.name ?? ""] : [])]));
    if (secs.length) gk.getColumn(5).width = 24;
  }
  // Tabela de acertos para nota (uma coluna por tamanho de disciplina), para conferência
  if (secs.length && ev.scaleMode === "normalized") {
    const sizes = [...new Set([ev.numQuestions, ...secs.map((s) => s.count)])].sort((x, y) => y - x);
    const tb = wb.addWorksheet("Tabela de notas");
    tb.addRow(["Nota pelo número de acertos (questões de mesmo valor, sem anuladas)"]).font = { bold: true };
    const th2 = tb.addRow(["Acertos", ...sizes.map((n) => `${n} questões${n === ev.numQuestions ? " (caderno)" : ""}`)]);
    th2.font = { bold: true };
    for (let c = 0; c <= sizes[0]; c++) {
      const r = tb.addRow([c, ...sizes.map((n) => (c <= n ? roundScore((c / n) * ev.scaleMax, ev.decimals, ev.rounding) : null))]);
      for (let i = 0; i < sizes.length; i++) r.getCell(i + 2).numFmt = numFmt;
    }
    tb.getColumn(1).width = 10;
    sizes.forEach((_, i) => (tb.getColumn(i + 2).width = 18));
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function buildCsv(ev: Evaluation, rows: ResultRow[]): Blob {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const qHead = Array.from({ length: ev.numQuestions }, (_, i) => `Q${i + 1}`);
  const lines = [[...head(ev), ...qHead].join(";")];
  rows.forEach((r, i) => lines.push([...rowValues(r, i, ev), ...answersOf(r, ev.numQuestions)].map(esc).join(";")));
  return new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
}
