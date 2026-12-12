import { describe, expect, it } from "vitest";
import type { Classroom, Evaluation, KeyItem, Student } from "../src/db/db";
import { roundScore, scoreAnswers, gradeFor } from "../src/domain/grading";
import { canonicalClassName, findClassroom, suggestMapping, validateRows } from "../src/domain/importStudents";
import { newShortCode, newToken, parseToken, qrMatrix, qrPayload } from "../src/domain/qr";
import { LayoutError, computeLayout, GRID_BOTTOM, GRID_LEFT, GRID_RIGHT, GRID_TOP, MARKERS, MARKER_SIZE, QR_SIZE, QR_Y } from "../src/omr/layout";
import { classify } from "../src/omr/marks";
import { DEFAULT_OMR } from "../src/db/db";
import { homography, project } from "../src/omr/geometry";

const opts = { scaleMode: "normalized" as const, scaleMax: 10, decimals: 1, rounding: "half_up" as const, annulledPolicy: "award" as const };
const key = (spec: string[], weights?: number[], annulled: number[] = []): KeyItem[] =>
  spec.map((c, i) => ({ q: i + 1, correct: c, weight: weights?.[i] ?? 1, annulled: annulled.includes(i + 1) }));

describe("cálculo de notas", () => {
  it("conta acertos, erros, branco e dupla", () => {
    const c = scoreAnswers({ 1: "A", 2: "C", 3: "C", 4: "", 5: "B,E" }, key(["A", "B", "C", "D", "E"]), opts);
    expect([c.correct, c.wrong, c.blank, c.multiple, c.pending]).toEqual([2, 1, 1, 1, 0]);
    expect(c.computed).toBe(4);
  });
  it("pesos e escala por soma de pontos", () => {
    const k = key(["A", "B"], [2, 0.5]);
    expect(scoreAnswers({ 1: "A", 2: "A" }, k, { ...opts, scaleMode: "points", decimals: 2 }).computed).toBe(2);
    expect(scoreAnswers({ 1: "A", 2: "B" }, k, { ...opts, scaleMax: 100, decimals: 0 }).computed).toBe(100);
  });
  it("anuladas: todos ganham ou sai do total", () => {
    const k = key(["A", "B", "C"], undefined, [2]);
    expect(scoreAnswers({ 1: "A", 2: "", 3: "D" }, k, opts).points).toBe(2);
    const ex = scoreAnswers({ 1: "A", 2: "", 3: "D" }, k, { ...opts, annulledPolicy: "exclude" });
    expect([ex.points, ex.maxPoints, ex.computed]).toEqual([1, 2, 5]);
  });
  it("mais de uma resposta aceita", () => {
    const k = key(["A,C", "B"]);
    expect(scoreAnswers({ 1: "C", 2: "B" }, k, opts).correct).toBe(2);
    expect(scoreAnswers({ 1: "A,C", 2: "B" }, k, opts).multiple).toBe(1);
  });
  it("questão pendente impede a nota", () => {
    const c = scoreAnswers({ 1: "A", 2: null }, key(["A", "B"]), opts);
    expect(c.pending).toBe(1);
    expect(c.computed).toBeNull();
  });
  it.each([
    [6.65, 1, "half_up", 6.7], [6.65, 1, "half_even", 6.6], [6.69, 1, "down", 6.6], [6.61, 1, "up", 6.7],
    [6.74, 1, "half_step", 6.5], [6.75, 1, "half_step", 7], [6.666, 2, "half_up", 6.67], [6.5, 0, "half_up", 7],
    [(3 / 7) * 10, 2, "half_up", 4.29], [0.1 + 0.2, 1, "half_up", 0.3],
  ] as const)("arredonda %s com %s casas (%s) = %s", (v, d, m, exp) => {
    expect(roundScore(v, d, m)).toBe(exp);
  });
  it("nota alterada manualmente prevalece, mas a calculada é mantida", () => {
    const ev = { ...opts, key: key(["A", "B"]) } as unknown as Evaluation;
    const g = gradeFor(ev, [{ q: 1, detected: "A", status: "marked", confidence: 1, scores: [], needsReview: false, final: "A" }, { q: 2, detected: "", status: "blank", confidence: 1, scores: [], needsReview: false, final: "" }], { id: "x", evaluationId: "e", studentId: "s", score: 7, reason: "recurso", at: "" });
    expect(g.computed).toBe(5);
    expect(g.final).toBe(7);
  });
});

describe("turmas e importação", () => {
  const classes: Classroom[] = ["1º A", "1º B", "1º C", "2º A", "2º B", "2º C", "3º A", "3º B", "3º C"].map((name, i) => ({ id: `c${i}`, name, order: i, createdAt: "" }));
  it.each([["1A", "1º A"], ["1º B", "1º B"], ["1° ano C", "1º C"], ["2 ANO - A", "2º A"], ["3ª série B", "3º B"], ["3o c", "3º C"], ["2B", "2º B"], ["4A", null], ["1º ano", null]])("reconhece %s", (txt, exp) => {
    expect(canonicalClassName(txt)).toBe(exp);
  });
  it("encontra a turma cadastrada", () => {
    expect(findClassroom("2b", classes)?.name).toBe("2º B");
  });
  it("sugere colunas pelo cabeçalho", () => {
    expect(suggestMapping(["Nº", "Nome do Aluno", "Matrícula", "Turma"])).toEqual({ fullName: 1, registration: 2, classroom: 3 });
  });
  it("valida linhas: erros, duplicidades e estudantes já cadastrados", () => {
    const existing: Student[] = [{ id: "s1", classroomId: "c0", fullName: "Ana Souza", registration: "10", active: true, createdAt: "" }];
    const res = validateRows(
      [
        { fullName: "Ana Souza", registration: "10", classroom: "1A" },
        { fullName: "Bruno Lima", registration: "11", classroom: "1º A" },
        { fullName: "Carla", registration: "11", classroom: "1A" },
        { fullName: "", registration: "", classroom: "1A" },
        { fullName: "Davi Melo", registration: "", classroom: "5Z" },
        { fullName: "Ana Souza", registration: "10", classroom: "2A" },
      ],
      classes, existing, null,
    );
    expect(res.map((r) => r.action)).toEqual(["unchanged", "create", "skip", "skip", "skip", "skip"]);
    expect(res[2].errors[0]).toMatch(/repetida/);
    expect(res[4].errors[0]).toMatch(/não encontrada/);
  });
});

describe("cartão e QR", () => {
  it.each([[1, 2], [10, 5], [20, 5], [40, 5], [45, 4], [60, 5], [90, 5], [100, 4], [120, 5], [150, 2], [25, 8]])("layout de %i questões x %i alternativas cabe sem sobreposição", (nq, na) => {
    const lay = computeLayout(nq, na);
    expect(lay.bubbles.length).toBe(nq * na);
    for (const b of lay.bubbles) {
      expect(b.cx - b.r).toBeGreaterThanOrEqual(GRID_LEFT);
      expect(b.cx + b.r).toBeLessThanOrEqual(GRID_RIGHT);
      expect(b.cy - b.r).toBeGreaterThanOrEqual(GRID_TOP);
      expect(b.cy + b.r).toBeLessThanOrEqual(GRID_BOTTOM);
    }
    let min = Infinity;
    for (let i = 0; i < lay.bubbles.length; i++) for (let j = i + 1; j < lay.bubbles.length; j++) {
      const a = lay.bubbles[i], b = lay.bubbles[j];
      min = Math.min(min, Math.hypot(a.cx - b.cx, a.cy - b.cy));
    }
    expect(min).toBeGreaterThanOrEqual(2 * lay.radius + 1);
    expect(MARKERS[0][1] + MARKER_SIZE).toBeLessThan(GRID_TOP);
    expect(QR_Y + QR_SIZE).toBeLessThan(GRID_TOP);
  });
  it("recusa layouts impossíveis", () => {
    expect(() => computeLayout(151, 5)).toThrow(LayoutError);
    expect(() => computeLayout(150, 8)).toThrow(LayoutError);
  });
  it("tokens únicos, sem dados pessoais, QR versão 1", () => {
    const toks = new Set(Array.from({ length: 20000 }, newToken));
    expect(toks.size).toBe(20000);
    const tk = [...toks][0];
    expect(parseToken(qrPayload(tk))).toBe(tk);
    expect(parseToken("https://exemplo.com")).toBeNull();
    expect(qrMatrix(qrPayload(tk)).length).toBe(21);
    expect(new Set(Array.from({ length: 2000 }, newShortCode)).size).toBeGreaterThan(1990);
  });
});

describe("leitura: classificação e geometria", () => {
  const P = DEFAULT_OMR;
  it("classifica marcada, branco, dupla, rasura, fraca e incompleta", () => {
    expect(classify([0.02, 0.9, 0.03, 0.01, 0], [0, 1, 0, 0, 0], [0, 1, 0, 0, 0], "ABCDE", P)).toMatchObject({ detected: "B", status: "marked", needsReview: false });
    expect(classify([0.02, 0.03, 0.03, 0.01, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], "ABCDE", P)).toMatchObject({ detected: "", status: "blank", needsReview: false });
    expect(classify([0.95, 0.02, 0.92, 0.01, 0], [1, 0, 1, 0, 0], [1, 0, 1, 0, 0], "ABCDE", P)).toMatchObject({ detected: "A,C", status: "multiple", needsReview: true });
    expect(classify([0.95, 0.3, 0.02, 0.01, 0], [1, 0, 0, 0, 0], [1, 0.9, 0, 0, 0], "ABCDE", P)).toMatchObject({ status: "erasure", needsReview: true });
    expect(classify([0.4, 0.02, 0.02, 0.01, 0], [0.1, 0, 0, 0, 0], [0.9, 0, 0, 0, 0], "ABCDE", P)).toMatchObject({ detected: "A", status: "weak", needsReview: true });
    expect(classify([0.45, 0.02, 0.02, 0.01, 0], [0.45, 0, 0, 0, 0], [0.45, 0, 0, 0, 0], "ABCDE", P)).toMatchObject({ status: "incomplete", needsReview: true });
  });
  it("homografia recupera uma perspectiva conhecida", () => {
    const src: [number, number][] = [[0, 0], [100, 0], [100, 140], [0, 140], [50, 70]];
    const truth = [1.2, 0.1, 30, -0.05, 1.1, 20, 0.0004, 0.0002, 1];
    const dst = src.map(([x, y]) => project(truth, x, y));
    const h = homography(src, dst)!;
    for (const [x, y] of [[10, 10], [90, 130], [33, 77]]) {
      const [a, b] = project(h, x, y), [c, d] = project(truth, x, y);
      expect(Math.hypot(a - c, b - d)).toBeLessThan(1e-6);
    }
  });
});
