// Integração com o Portal Pedagógico: prova aprovada -> avaliação, notas -> lote, e o vínculo na folha da turma.
import { describe, expect, it } from "vitest";
import type { Classroom, Evaluation, Sheet, Student } from "../src/db/db";
import type { PacoteCorrecao } from "../src/portal/portal";
import { loteDeNotas, pacoteParaAvaliacao } from "../src/domain/portal";
import { gradeFor } from "../src/domain/grading";
import { coverData, decodeCover, encodeCover, planImport, CoverCollector } from "../src/domain/cover";
import { validateSections } from "../src/domain/cadernos";
import { newToken } from "../src/domain/qr";
import type { ResultRow } from "../src/domain/results";

const q = (numero: number, disciplina: string, gabarito: string, tipo: "objetiva" | "discursiva" = "objetiva", alternativas = 5) =>
  ({ numero, questao_id: `q${numero}`, disciplina, descritor: `D${numero}`, tipo, gabarito: tipo === "objetiva" ? gabarito : "", alternativas: tipo === "objetiva" ? alternativas : 0 });

const pacote = (questoes: PacoteCorrecao["questoes"], extra: Partial<PacoteCorrecao["prova"]> = {}): PacoteCorrecao => ({
  versao: 1, escola: "E.E.M.T.I. Antônio Sales",
  prova: { id: "caderno1", titulo: "Caderno de Ciências da Natureza", tipo_caderno: "Area_Consolidada", area: "Ciências da Natureza",
    disciplinas: ["Física", "Química", "Biologia"], serie: "2ª Série", turmas: ["2º A"], bimestre: "4º Bimestre", ano_letivo: 2026,
    data_aplicacao: "2026-12-16", valor: "10,0", embaralhar_alternativas: true, ...extra },
  questoes,
  turmas: [{ nome: "2º A", alunos: [{ matricula: "0012", nome: "Bruno Alves" }] }],
});

describe("prova do Portal -> avaliação", () => {
  it("caderno da área: disciplinas pela ordem das questões, gabarito impresso e padrão da escola", () => {
    const r = pacoteParaAvaliacao(pacote([q(1, "Física", "B"), q(2, "Física", "D"), q(3, "Química", "A"), q(4, "Biologia", "E"), q(5, "Biologia", "C")]));
    expect(r.campos.sections).toEqual([{ name: "Física", from: 1, to: 2 }, { name: "Química", from: 3, to: 3 }, { name: "Biologia", from: 4, to: 5 }]);
    expect(validateSections(r.campos.sections, r.campos.numQuestions)).toBeNull();
    expect(r.campos).toMatchObject({ numQuestions: 5, numAlternatives: 5, area: "Ciências da Natureza", title: "Caderno de Ciências da Natureza",
      appliedOn: "2026-12-16", scaleMode: "normalized", scaleMax: 10, rounding: "half_step", annulledPolicy: "award" });
    expect(r.key.map((k) => k.correct).join("")).toBe("BDAEC");
    expect(r.avisos).toEqual([]);
  });

  it("discursiva fica no cartão com o número dela, anulada e fora da nota", () => {
    const r = pacoteParaAvaliacao(pacote([q(1, "Matemática", "C"), q(2, "Matemática", "", "discursiva"), q(3, "Matemática", "A", "objetiva", 4)],
      { tipo_caderno: "Disciplina", area: "Matemática", disciplinas: ["Matemática"] }));
    expect(r.campos.sections).toBeUndefined();
    expect(r.campos.subject).toBe("Matemática");
    expect(r.campos.annulledPolicy).toBe("exclude");
    expect(r.key[1]).toEqual({ q: 2, correct: "", weight: 1, annulled: true });
    expect(r.avisos[0]).toMatch(/questão 2 é discursiva/);
    // o aluno que acertou as duas objetivas tira 10 (a discursiva não conta)
    const ev = { ...r.campos, id: "e", classroomIds: [], key: r.key, createdAt: "", history: [] } as Evaluation;
    const answers = [1, 2, 3].map((n) => ({ q: n, detected: "", status: "marked" as const, confidence: 1, scores: [], needsReview: false, final: ["C", "", "A"][n - 1] }));
    expect(gradeFor(ev, answers).final).toBe(10);
  });

  it("disciplina que aparece em dois blocos: nota só no total, com aviso", () => {
    const r = pacoteParaAvaliacao(pacote([q(1, "Física", "A"), q(2, "Química", "B"), q(3, "Física", "C")]));
    expect(r.campos.sections).toBeUndefined();
    expect(r.avisos.join(" ")).toMatch(/não estão juntas/);
  });

  it("questão objetiva sem gabarito fica anulada; prova só discursiva não tem cartão", () => {
    const r = pacoteParaAvaliacao(pacote([q(1, "Física", ""), q(2, "Física", "B"), q(3, "Física", "x")]));
    expect(r.key.filter((k) => k.annulled).map((k) => k.q)).toEqual([1, 3]);
    expect(r.avisos.join(" ")).toMatch(/As questões 1 e 3 estão sem gabarito/);
    expect(() => pacoteParaAvaliacao(pacote([q(1, "Física", "", "discursiva")]))).toThrow(/só tem questões discursivas/);
  });
});

describe("notas -> Portal", () => {
  it("envia só quem tem nota, com acertos por questão e nota por disciplina", () => {
    const { campos, key } = pacoteParaAvaliacao(pacote([q(1, "Física", "B"), q(2, "Física", "D"), q(3, "Química", "A")]));
    const ev = { ...campos, id: "av1", title: campos.title, classroomIds: ["c1"], key, createdAt: "", history: [], portalProvaId: "caderno1" } as Evaluation;
    const classroom: Classroom = { id: "c1", name: "2º A", order: 0, createdAt: "" };
    const st = (id: string, nome: string, reg: string): Student => ({ id, classroomId: "c1", fullName: nome, registration: reg, active: true, createdAt: "" });
    const ans = (v: (string | null)[]) => v.map((final, i) => ({ q: i + 1, detected: "", status: "marked" as const, confidence: 1, scores: [], needsReview: final === null, final }));
    const row = (s: Student, a: (string | null)[] | null): ResultRow => {
      const grade = a ? gradeFor(ev, ans(a)) : null;
      return { student: s, classroom, grade, situation: !grade ? "no_scan" : grade.status === "pending" ? "pending" : "ok" };
    };
    const lote = loteDeNotas(ev, [row(st("s1", "Bruno Alves", "0012"), ["B", "A", ""]), row(st("s2", "Carla", ""), ["B", null, "A"]), row(st("s3", "Davi", "9"), null)]);
    expect(lote.avaliacao).toEqual({ id: "av1", titulo: "Caderno de Ciências da Natureza", prova_id: "caderno1" });
    expect(lote.resultados).toHaveLength(1);
    expect(lote.resultados[0]).toMatchObject({ turma: "2º A", matricula: "0012", aluno: "Bruno Alves", acertos: 1, total_questoes: 3, resultado_questoes: "CEB", respostas: ["B", "A", ""], nota_maxima: 10 });
    expect(lote.resultados[0].disciplinas.map((d) => [d.nome, d.acertos, d.total])).toEqual([["Física", 1, 2], ["Química", 0, 1]]);
  });
});

describe("folha da turma leva o vínculo com o Portal", () => {
  it("o aparelho do professor sabe para qual prova do Portal mandar as notas", async () => {
    const ev: Evaluation = { id: "a".repeat(32), title: "Prova", numQuestions: 3, numAlternatives: 5, scaleMode: "normalized", scaleMax: 10, decimals: 1,
      rounding: "half_step", annulledPolicy: "award", classroomIds: ["c".repeat(32)], key: null, createdAt: "", history: [], portalProvaId: "caderno1" };
    const cls = { id: "c".repeat(32), name: "2º A" };
    const sheet: Sheet = { id: "s1", evaluationId: ev.id, studentId: "d".repeat(32), classroomId: cls.id, token: newToken(), shortCode: "ABCD2345", layoutVersion: 1,
      numQuestions: 3, numAlternatives: 5, studentName: "Bruno Alves", registration: "0012", classroomName: "2º A", createdAt: "", printCount: 0 };
    const col = new CoverCollector();
    for (const c of await encodeCover(coverData(ev, cls, [sheet], "Escola"))) col.add(c);
    const d = await decodeCover(col.complete()!);
    const plan = planImport(d, { classrooms: [], sheets: [], at: "2026-12-11T10:00:00Z" });
    expect(plan.evaluation.portalProvaId).toBe("caderno1");
    expect(plan.students[0].registration).toBe("0012");
  });
});
