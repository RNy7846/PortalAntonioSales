import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import type { Evaluation } from "../src/db/db";
import { buildCsv, buildXlsx } from "../src/domain/exportGrades";
import { gradeFor } from "../src/domain/grading";
import type { ResultRow } from "../src/domain/results";

const ev = {
  id: "e", title: "Prova de Teste", numQuestions: 3, numAlternatives: 5, scaleMode: "normalized", scaleMax: 10, decimals: 1,
  rounding: "half_up", annulledPolicy: "award", classroomIds: ["c1"], createdAt: "", history: [],
  key: [{ q: 1, correct: "A", weight: 1, annulled: false }, { q: 2, correct: "B", weight: 1, annulled: false }, { q: 3, correct: "C", weight: 1, annulled: false }],
} as Evaluation;
const cls = { id: "c1", name: "1º A", order: 0, createdAt: "" };
const st = (i: number) => ({ id: `s${i}`, classroomId: "c1", fullName: `Estudante ${i}`, registration: `${i}`, active: true, createdAt: "" });
const ans = (a: (string | null)[]) => a.map((f, i) => ({ q: i + 1, detected: f ?? "", status: "marked" as const, confidence: 1, scores: [], needsReview: f === null, final: f }));
const rows: ResultRow[] = [
  { student: st(1), classroom: cls, grade: gradeFor(ev, ans(["A", "B", "D"])), situation: "ok" },
  { student: st(2), classroom: cls, grade: gradeFor(ev, ans(["A", null, ""])), situation: "pending" },
  { student: st(3), classroom: cls, grade: null, situation: "no_scan" },
];

describe("planilha de notas", () => {
  it("gera XLSX com aba da turma, resumo e gabarito", async () => {
    const blob = await buildXlsx(ev, [{ name: "1º A", rows }], "Escola Teste");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await blob.arrayBuffer());
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Resumo", "1º A", "Gabarito"]);
    const ws = wb.getWorksheet("1º A")!;
    expect(ws.getRow(1).getCell(3).value).toBe("Nome do estudante");
    expect(ws.getRow(2).getCell(9).value).toBe(6.7);
    expect(ws.getRow(3).getCell(10).value).toBe("Revisão pendente");
    expect(ws.getRow(4).getCell(10).value).toBe("Sem cartão corrigido");
    expect(ws.getRow(2).getCell(14).value).toBe("D");
    expect(ws.autoFilter).toBeTruthy();
  });
  it("gera CSV com ; e vírgula decimal", async () => {
    const text = await buildCsv(ev, rows).text();
    const lines = text.replace(/^﻿/, "").split("\r\n");
    expect(lines[0].split(";")[2]).toBe("Nome do estudante");
    expect(lines[1]).toContain(";6,7;");
  });
});
