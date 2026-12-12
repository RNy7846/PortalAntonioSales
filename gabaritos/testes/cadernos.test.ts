// Cadernos por área: faixas de questões por disciplina, nota de cada disciplina e planilha.
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import type { Evaluation } from "../src/db/db";
import { CADERNOS, inSequence, normalizeSections, resequence, sectionLegend, sectionOf, sectionRanges, totalQuestions, validateSections } from "../src/domain/cadernos";
import { coverData, planImport } from "../src/domain/cover";
import { buildCsv, buildXlsx } from "../src/domain/exportGrades";
import { gradeFor, roundScore, scoreAnswers } from "../src/domain/grading";
import { newToken } from "../src/domain/qr";
import type { ResultRow } from "../src/domain/results";

describe("cadernos da escola", () => {
  it("seguem a distribuição das avaliações bimestrais", () => {
    expect(CADERNOS.map((c) => [c.area, totalQuestions(c.sections)])).toEqual([
      ["Linguagens", 45], ["Ciências Humanas", 45], ["Matemática", 30], ["Ciências da Natureza", 45],
    ]);
    const lg = sectionRanges(CADERNOS[0].sections);
    expect(lg.map((r) => [r.name, r.from, r.to])).toEqual([
      ["Língua Portuguesa", 1, 15], ["Língua Espanhola", 16, 25], ["Língua Inglesa", 26, 35], ["Arte", 36, 40], ["Educação Física", 41, 45],
    ]);
    expect(sectionRanges(CADERNOS[1].sections).map((r) => `${r.from}-${r.to}`)).toEqual(["1-15", "16-30", "31-37", "38-45"]);
    expect(sectionOf(CADERNOS[1].sections, 37)?.name).toBe("Filosofia");
    expect(sectionLegend(CADERNOS[3].sections)).toBe("01-15 Biologia · 16-30 Física · 31-45 Química");
  });

  it("aceita os intervalos em qualquer ordem", () => {
    // caderno de Linguagens começando por Espanhol
    const lg = [
      { name: "Língua Portuguesa", from: 11, to: 25 }, { name: "Língua Espanhola", from: 1, to: 10 },
      { name: "Língua Inglesa", from: 26, to: 35 }, { name: "Arte", from: 36, to: 40 }, { name: "Educação Física", from: 41, to: 45 },
    ];
    expect(validateSections(lg, 45)).toBeNull();
    expect(sectionRanges(lg).map((r) => r.name)[0]).toBe("Língua Espanhola");
    expect(sectionOf(lg, 11)?.name).toBe("Língua Portuguesa");
    expect(sectionLegend(lg)).toBe("01-10 Língua Espanhola · 11-25 Língua Portuguesa · 26-35 Língua Inglesa · 36-40 Arte · 41-45 Educação Física");
    // setas: troca a ordem e refaz em sequência, mantendo as quantidades
    expect(resequence([lg[1], lg[0]])).toEqual([{ name: "Língua Espanhola", from: 1, to: 10 }, { name: "Língua Portuguesa", from: 11, to: 25 }]);
  });

  it("converte avaliações salvas só com a quantidade de cada disciplina", () => {
    const old = [{ name: "História", count: 15 }, { name: "Geografia", count: 10 }] as never;
    expect(normalizeSections(old)).toEqual([{ name: "História", from: 1, to: 15 }, { name: "Geografia", from: 16, to: 25 }]);
    expect(sectionRanges(old).map((r) => [r.from, r.to, r.count])).toEqual([[1, 15, 15], [16, 25, 10]]);
  });

  it("aponta buraco, sobreposição e total errado", () => {
    expect(validateSections([{ name: "", from: 1, to: 15 }])).toMatch(/nome/);
    expect(validateSections([{ name: "Arte", from: 5, to: 2 }])).toMatch(/Arte/);
    expect(validateSections([{ name: "Arte", from: 1, to: 2 }, { name: "arte ", from: 3, to: 4 }])).toMatch(/repetidas/);
    expect(validateSections([{ name: "História", from: 1, to: 10 }, { name: "Geografia", from: 13, to: 20 }])).toBe("Falta dizer de qual disciplina são as questões 11 a 12.");
    expect(validateSections([{ name: "História", from: 2, to: 10 }])).toBe("Falta dizer de qual disciplina são a questão 1.");
    expect(validateSections([{ name: "História", from: 1, to: 15 }, { name: "Geografia", from: 15, to: 30 }])).toBe("História e Geografia usam a questão 15 ao mesmo tempo.");
    expect(validateSections(inSequence([["Física", 15]]), 20)).toMatch(/até a questão 15, mas a avaliação tem 20/);
    expect(totalQuestions(inSequence([["A", 7], ["B", 8]]))).toBe(15);
  });
});

// caderno pequeno: 3 de Português, 2 de Espanhol
const ev = {
  id: "e".repeat(32), title: "Bimestral - Linguagens", area: "Linguagens", numQuestions: 5, numAlternatives: 5, scaleMode: "normalized", scaleMax: 10, decimals: 1,
  rounding: "half_up", annulledPolicy: "award", classroomIds: ["c1"], createdAt: "", history: [],
  // de propósito fora de ordem: Espanhol nas questões 1-2, Português nas 3-5
  sections: [{ name: "Língua Portuguesa", from: 3, to: 5 }, { name: "Língua Espanhola", from: 1, to: 2 }],
  key: ["A", "B", "C", "D", "E"].map((c, i) => ({ q: i + 1, correct: c, weight: 1, annulled: false })),
} as Evaluation;
ev.rounding = "half_step";
const ans = (a: (string | null)[]) => a.map((f, i) => ({ q: i + 1, detected: f ?? "", status: "marked" as const, confidence: 1, scores: [], needsReview: f === null, final: f }));

describe("nota por disciplina", () => {
  it("calcula cada disciplina na escala da avaliação", () => {
    const g = gradeFor(ev, ans(["A", "B", "X", "D", ""]));
    expect(g.final).toBe(6);
    // na ordem do cartão; 1 de 3 = 3,33, que vira 3,5 pela tabela
    expect(g.sections.map((s) => [s.name, s.correct, s.total, s.score])).toEqual([
      ["Língua Espanhola", 2, 2, 10], ["Língua Portuguesa", 1, 3, 3.5],
    ]);
  });

  it("deixa a disciplina sem nota enquanto houver revisão nela", () => {
    const g = gradeFor(ev, ans(["A", "B", "C", null, "E"]));
    expect(g.sections[0].score).toBe(10);
    expect(g.sections[1].score).toBeNull();
    expect(g.final).toBeNull();
  });

  it("vai para a planilha e o CSV", async () => {
    const cls = { id: "c1", name: "1º A", order: 0, createdAt: "" };
    const st = { id: "s1", classroomId: "c1", fullName: "Estudante 1", registration: "1", active: true, createdAt: "" };
    const rows: ResultRow[] = [{ student: st, classroom: cls, grade: gradeFor(ev, ans(["A", "B", "X", "D", ""])), situation: "ok" }];
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await (await buildXlsx(ev, [{ name: "1º A", rows }], "Escola")).arrayBuffer());
    const ws = wb.getWorksheet("1º A")!;
    const h = ws.getRow(1).values as unknown[];
    expect(h.slice(9, 14)).toEqual(["Língua Espanhola (acertos de 2)", "Língua Espanhola (nota)", "Língua Portuguesa (acertos de 3)", "Língua Portuguesa (nota)", "Nota geral"]);
    expect((ws.getRow(2).values as unknown[]).slice(9, 14)).toEqual([2, 10, 1, 3.5, 6]);
    const resumo = wb.getWorksheet("Resumo")!;
    expect(resumo.getRow(4).getCell(9).value).toBe("Média Língua Espanhola");
    expect(resumo.getRow(5).getCell(10).value).toBe(3.5);
    expect(wb.getWorksheet("Gabarito")!.getRow(5).getCell(5).value).toBe("Língua Portuguesa");
    const tb = wb.getWorksheet("Tabela de notas")!;
    expect(tb.getRow(2).values).toEqual([, "Acertos", "5 questões (caderno)", "3 questões", "2 questões"]);
    expect(tb.getRow(4).values).toEqual([, 1, 2, 3.5, 5]);
    const csv = (await buildCsv(ev, rows).text()).replace(/^﻿/, "").split("\r\n");
    expect(csv[0]).toContain("Língua Portuguesa (nota);Nota geral");
    expect(csv[1]).toContain(";2;10;1;3,5;6;");
  });
});

describe("folha da turma", () => {
  it("leva a divisão por disciplina para o professor", () => {
    const sheets = [{
      id: "x", evaluationId: ev.id, studentId: "s".repeat(32), classroomId: "c1", token: newToken(), shortCode: "ABCD2345", layoutVersion: 2,
      numQuestions: 5, numAlternatives: 5, studentName: "Estudante 1", registration: "1", classroomName: "1º A", createdAt: "", printCount: 0,
    }];
    const d = JSON.parse(JSON.stringify(coverData(ev, { id: "c1", name: "1º A" }, sheets, "E")));
    const p = planImport(d, { classrooms: [], sheets: [], at: "2027-01-01" });
    expect(p.evaluation.area).toBe("Linguagens");
    expect(p.evaluation.sections).toEqual(ev.sections);
    // uma divisão que não fecha com o total de questões é ignorada
    d.e.sec = [["Língua Portuguesa", 1, 4]];
    expect(planImport(d, { classrooms: [], sheets: [], at: "2027-01-01" }).evaluation.sections).toBeUndefined();
  });
});

// Tabelas da escola (EEMTI Antônio Sales): nota pelo número de acertos
const TABELAS: Record<number, number[]> = {
  30: [0, 0.5, 0.5, 1, 1.5, 1.5, 2, 2.5, 2.5, 3, 3.5, 3.5, 4, 4.5, 4.5, 5, 5.5, 5.5, 6, 6.5, 6.5, 7, 7.5, 7.5, 8, 8.5, 8.5, 9, 9.5, 9.5, 10],
  15: [0, 0.5, 1.5, 2, 2.5, 3.5, 4, 4.5, 5.5, 6, 6.5, 7.5, 8, 8.5, 9.5, 10],
  8: [0, 1.5, 2.5, 4, 5, 6.5, 7.5, 9, 10],
  7: [0, 1.5, 3, 4.5, 5.5, 7, 8.5, 10],
};

describe("pontuação pela tabela da escola", () => {
  it.each(Object.keys(TABELAS).map(Number))("avaliação com %i questões", (n) => {
    const key = Array.from({ length: n }, (_, i) => ({ q: i + 1, correct: "A", weight: 1, annulled: false }));
    const opts = { scaleMode: "normalized", scaleMax: 10, decimals: 1, rounding: "half_step", annulledPolicy: "award" } as const;
    TABELAS[n].forEach((nota, acertos) => {
      const answers = Object.fromEntries(key.map((k) => [k.q, k.q <= acertos ? "A" : "B"]));
      expect(scoreAnswers(answers, key, opts).computed, `${acertos} acertos`).toBe(nota);
      expect(roundScore((acertos / n) * 10, 1, "half_step")).toBe(nota);
    });
  });

  it("é o padrão das avaliações novas e dos cadernos", async () => {
    const { EMPTY_FORM } = await import("../src/pages/EvaluationForm");
    expect(EMPTY_FORM.rounding).toBe("half_step");
    expect(EMPTY_FORM.scaleMax).toBe(10);
  });
});
