// Folha da turma (dados em QR Codes) e máscara do gabarito.
import { describe, expect, it } from "vitest";
import type { Classroom, Evaluation, Sheet } from "../src/db/db";
import { CHUNK_BYTES, CoverCollector, QRS_PER_PAGE, coverData, decodeCover, encodeCover, planImport, teacherStudentId } from "../src/domain/cover";
import { maskPayload, newToken, qrMatrixBytes } from "../src/domain/qr";
import { findCodes } from "../src/omr/multiQr";

const AT = "2026-03-10T10:00:00.000Z";
const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");

const ev: Evaluation = {
  id: hex(32), title: "Prova de Matemática", subject: "Matemática", appliedOn: "2026-03-12", numQuestions: 20, numAlternatives: 5,
  scaleMode: "normalized", scaleMax: 10, decimals: 1, rounding: "half_up", annulledPolicy: "award", classroomIds: [], key: null,
  createdAt: AT, archived: false, history: [],
};
const cls: Classroom = { id: hex(32), name: "2º B", order: 4, createdAt: AT };
ev.classroomIds = [cls.id];

function sheets(n: number): Sheet[] {
  return Array.from({ length: n }, (_, i) => ({
    id: hex(32), evaluationId: ev.id, studentId: hex(32), classroomId: cls.id, token: newToken(), shortCode: "ABCD2345".slice(0, 8),
    layoutVersion: 1, numQuestions: 20, numAlternatives: 5, studentName: `Estudante Número ${String(i + 1).padStart(2, "0")} da Silva Santos`,
    registration: String(100000 + i), classroomName: cls.name, createdAt: AT, printCount: 0,
  }));
}

/** Desenha os QR Codes como na folha impressa (3 por linha, 56 mm), em `pxmm` pixels por milímetro. */
function renderPage(qrs: boolean[][][], pxmm: number) {
  const w = Math.round(210 * pxmm), h = Math.round(297 * pxmm);
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  qrs.forEach((m, i) => {
    const x0 = (15 + (i % 3) * 62) * pxmm, y0 = (88 + Math.floor(i / 3) * 62) * pxmm;
    const cell = (56 / (m.length + 8)) * pxmm;
    for (let r = 0; r < m.length; r++) for (let c = 0; c < m.length; c++) {
      if (!m[r][c]) continue;
      for (let y = Math.floor(y0 + (r + 4) * cell); y < Math.floor(y0 + (r + 5) * cell); y++)
        for (let x = Math.floor(x0 + (c + 4) * cell); x < Math.floor(x0 + (c + 5) * cell); x++) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
    }
  });
  return { data, w, h };
}

describe("folha da turma", () => {
  it("codifica e decodifica a turma inteira", async () => {
    const list = sheets(45);
    const d = coverData({ ...ev, key: [{ q: 1, correct: "A", weight: 1, annulled: false }] }, cls, list, "Escola Estadual");
    const chunks = await encodeCover(d);
    expect(chunks.length).toBeLessThanOrEqual(QRS_PER_PAGE);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(CHUNK_BYTES + 10);
    const col = new CoverCollector();
    // fora de ordem e com repetição, como acontece com a câmera
    for (const c of [...chunks].reverse()) col.add(c);
    expect(col.add(chunks[0])).toBe(false);
    const back = await decodeCover(col.complete()!);
    expect(back).toEqual(JSON.parse(JSON.stringify(d)));
    expect(back.st).toHaveLength(45);
    expect(back.k).toEqual([["A", 1, 0]]);
  });

  it("não completa com um pedaço faltando", async () => {
    const chunks = await encodeCover(coverData(ev, cls, sheets(40), ""));
    expect(chunks.length).toBeGreaterThan(1);
    const col = new CoverCollector();
    chunks.slice(1).forEach((c) => col.add(c));
    expect(col.complete()).toBeNull();
    expect(col.progress()).toEqual({ got: chunks.length - 1, total: chunks.length });
    expect(col.add(new Uint8Array([1, 2, 3]))).toBe(false);
  });

  it.each([[8, true], [5, false]])("acha todos os QR Codes de uma página impressa (%s px/mm)", async (pxmm, thorough) => {
    const chunks = await encodeCover(coverData(ev, cls, sheets(45), "Escola"));
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    const page = renderPage(chunks.map(qrMatrixBytes), pxmm);
    const codes = findCodes(page.data, page.w, page.h, thorough);
    const col = new CoverCollector();
    codes.forEach((c) => col.add(c.bytes));
    expect(col.progress()).toEqual({ got: chunks.length, total: chunks.length });
    expect((await decodeCover(col.complete()!)).st).toHaveLength(45);
  });

  it("recusa dados que não são da folha", async () => {
    await expect(decodeCover(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(/folha da turma/);
  });
});

describe("recebimento no aparelho do professor", () => {
  const local: Classroom[] = [{ id: "x".repeat(32), name: "2° B", order: 0, createdAt: AT }];

  it("cria a avaliação e usa a turma de mesmo nome", async () => {
    const list = sheets(3);
    const d = await decodeCover((await encodeCover(coverData(ev, cls, list, "E"))).reduce((col, c) => (col.add(c), col), new CoverCollector()).complete()!);
    const p = planImport(d, { classrooms: local, sheets: [], at: AT });
    expect(p.newClassroom).toBeNull();
    expect(p.isUpdate).toBe(false);
    expect(p.evaluation.classroomIds).toEqual([local[0].id]);
    expect(p.evaluation.importedAt).toBe(AT);
    expect(p.evaluation.key).toBeNull();
    expect(p.sheets.map((s) => s.token)).toEqual([...list].sort((a, b) => a.studentName.localeCompare(b.studentName, "pt-BR")).map((s) => s.token));
    expect(p.sheets.every((s) => s.classroomId === local[0].id)).toBe(true);
    expect(p.students.map((s) => s.id)).toEqual(p.sheets.map((s) => s.studentId));
    expect(p.sheets[0].studentId).toBe(teacherStudentId(list.find((s) => s.token === p.sheets[0].token)!.studentId));
  });

  it("ler de novo mantém os cartões, o gabarito local e cancela a via antiga", () => {
    const list = sheets(2);
    const d = coverData(ev, cls, list, "E");
    const first = planImport(d, { classrooms: [], sheets: [], at: AT });
    expect(first.newClassroom?.name).toBe("2º B");
    const key = [{ q: 1, correct: "B", weight: 1, annulled: false }];
    const saved = { ...first.evaluation, key };
    // nova via para o primeiro estudante
    const reissued = { ...list[0], id: hex(32), token: newToken() };
    const d2 = coverData({ ...ev, key: [{ q: 1, correct: "C", weight: 1, annulled: false }] }, cls, [reissued, list[1]], "E");
    const second = planImport(d2, { classrooms: [first.newClassroom!], evaluation: saved, sheets: first.sheets, at: AT });
    expect(second.isUpdate).toBe(true);
    expect(second.evaluation.key).toEqual(key);
    const kept = first.sheets.find((s) => s.token === list[1].token)!;
    expect(second.sheets.find((s) => s.token === list[1].token)!.id).toBe(kept.id);
    expect(second.revoke).toEqual([first.sheets.find((s) => s.token === list[0].token)!.id]);
  });

  it("recusa no aparelho que criou a avaliação e com outro número de questões", () => {
    const d = coverData(ev, cls, sheets(1), "E");
    expect(() => planImport(d, { classrooms: [], evaluation: ev, sheets: [], at: AT })).toThrow(/criada neste aparelho/);
    const imported = { ...ev, importedAt: AT, numQuestions: 30 };
    expect(() => planImport(d, { classrooms: [], evaluation: imported, sheets: [], at: AT })).toThrow(/quantidade de questões/);
  });
});

describe("máscara do gabarito", () => {
  it("tem código fixo por avaliação", () => {
    const a = maskPayload(ev.id);
    expect(a).toMatch(/^GBM:[A-Z2-7]{16}$/);
    expect(maskPayload(ev.id)).toBe(a);
    expect(maskPayload(hex(32))).not.toBe(a);
  });
});
