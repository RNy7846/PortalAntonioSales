// PDF das notas para compartilhar.
import { describe, expect, it } from "vitest";
import type { Evaluation } from "../src/db/db";
import { inSequence } from "../src/domain/cadernos";
import { gradeFor } from "../src/domain/grading";
import { renderGradesPdf } from "../src/domain/gradesPdf";
import type { ResultRow } from "../src/domain/results";

const sections = inSequence([["Língua Espanhola", 10], ["Língua Portuguesa", 15], ["Língua Inglesa", 10], ["Arte", 5], ["Educação Física", 5]]);
const ev = {
  id: "e", title: "Avaliação Bimestral - Linguagens", area: "Linguagens", numQuestions: 45, numAlternatives: 5, scaleMode: "normalized", scaleMax: 10,
  decimals: 1, rounding: "half_step", annulledPolicy: "award", classroomIds: ["c1"], createdAt: "", history: [], sections,
  key: Array.from({ length: 45 }, (_, i) => ({ q: i + 1, correct: "A", weight: 1, annulled: false })),
} as Evaluation;
const cls = { id: "c1", name: "2º B", order: 0, createdAt: "" };
const st = (i: number) => ({ id: `s${i}`, classroomId: "c1", fullName: `Estudante ${String(i).padStart(2, "0")}`, registration: "", active: true, createdAt: "" });
// acerta as questões 1..n
const ans = (n: number) => Array.from({ length: 45 }, (_, i) => ({ q: i + 1, detected: "", status: "marked" as const, confidence: 1, scores: [], needsReview: false, final: i < n ? "A" : "B" }));

/** Textos escritos no PDF, na ordem (lidos do PDF sem compressão). */
function texts(rows: ResultRow[], e = ev) {
  const doc = renderGradesPdf(e, [{ name: "2º B", rows }], "Escola Teste", new Date(2027, 2, 10, 9, 30), false);
  const raw = doc.output();
  const out = [...raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1"));
  return { doc, out };
}

describe("PDF das notas", () => {
  it("mostra a nota de cada disciplina e a nota geral", () => {
    const rows: ResultRow[] = [
      { student: st(1), classroom: cls, grade: gradeFor(ev, ans(18)), situation: "ok" },
      { student: st(2), classroom: cls, grade: null, situation: "no_scan" },
    ];
    const { doc, out } = texts(rows);
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(297, 0); // 5 disciplinas: folha deitada
    expect(out).toContain("Avaliação Bimestral - Linguagens");
    expect(out).toContain("Turma 2º B");
    // nome da disciplina quebra em duas linhas no cabeçalho, sem cortar
    const h = out.indexOf("Língua");
    expect(out.slice(h, h + 3)).toEqual(["Língua", "Espanhola", "(1 a 10)"]);
    expect(out).toContain("(41 a 45)");
    // 18 acertos: Espanhol 10/10, Português 8/15 = 5,33 -> 5,5, o resto 0; geral 18/45 = 4
    const i = out.indexOf("Estudante 01");
    expect(out.slice(i + 1, i + 9)).toEqual(["10,0", "5,5", "0,0", "0,0", "0,0", "4,0", "18/45", "2"]); // sem observação
    const j = out.indexOf("Estudante 02");
    expect(out.slice(j + 1, j + 9)).toEqual(["-", "-", "-", "-", "-", "-", "-", "Sem cartão"]);
    expect(out.some((t) => t.includes("média geral: 4,00"))).toBe(true);
    expect(out.some((t) => t.startsWith("Médias: Língua Espanhola 10,00"))).toBe(true);
    expect(out.some((t) => t.includes("tabela da escola") && t.includes("10/03/2027"))).toBe(true);
  });

  it("quebra a turma em várias páginas e numera", () => {
    const rows: ResultRow[] = Array.from({ length: 70 }, (_, k) => ({ student: st(k + 1), classroom: cls, grade: gradeFor(ev, ans(k % 46)), situation: "ok" as const }));
    const { doc, out } = texts(rows);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(out).toContain("Turma 2º B (continuação)");
    expect(out).toContain(`Página 1 de ${doc.getNumberOfPages()}`);
    expect(out).toContain("Estudante 70");
  });

  it("prova avulsa fica em pé, com uma coluna de nota", () => {
    const solo = { ...ev, sections: undefined, area: undefined, subject: "Matemática" } as Evaluation;
    const { doc, out } = texts([{ student: st(1), classroom: cls, grade: gradeFor(solo, ans(45)), situation: "ok" }], solo);
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(210, 0);
    expect(out).toContain("Nota");
    expect(out).not.toContain("geral");
    const i = out.indexOf("Estudante 01");
    expect(out.slice(i + 1, i + 3)).toEqual(["10,0", "45/45"]);
  });
});
