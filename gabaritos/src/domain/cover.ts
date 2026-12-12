// Folha da turma: página impressa junto com os cartões, com QR Codes que levam a avaliação, a lista de
// estudantes, os códigos dos cartões e o gabarito (se houver). O professor lê essa folha com a câmera
// (ou abre o PDF) e o aparelho dele passa a reconhecer os cartões da turma.
import type { Classroom, Evaluation, KeyItem, Sheet, Student } from "../db/db";
import { LAYOUT_VERSION } from "../omr/layout";
import { normalizeSections, validateSections } from "./cadernos";

export const COVER_VERSION = 1;
/** Bytes de dados por QR. Com o cabeçalho, cabe num QR versão 13 (69 módulos). */
export const CHUNK_BYTES = 320;
export const QRS_PER_PAGE = 9;
const MAGIC = [0x47, 0x42, 0x54]; // "GBT"
const HEADER = MAGIC.length + 1 + 4 + 2;

export type CoverData = {
  v: number;
  e: {
    id: string; t: string; s?: string; d?: string; i?: string;
    q: number; a: number; sm: Evaluation["scaleMode"]; sx: number; dc: number; r: Evaluation["rounding"]; ap: Evaluation["annulledPolicy"];
    /** área do caderno e divisão das questões por disciplina */
    ar?: string; sec?: [string, number, number][];
    /** prova do Portal (para o professor enviar as notas de volta) */
    pp?: string;
  };
  sc: string;
  c: { id: string; n: string };
  k: [string, number, number][] | null;
  /** [código do estudante, token do cartão, código curto, nome, matrícula] */
  st: [string, string, string, string, string][];
};

/** Código do estudante no aparelho do professor (o mesmo em todas as avaliações). */
export const teacherStudentId = (coordId: string) => coordId.slice(0, 16);

export function coverData(ev: Evaluation, classroom: Pick<Classroom, "id" | "name">, sheets: Sheet[], school: string): CoverData {
  const list = sheets
    .filter((s) => s.evaluationId === ev.id && s.classroomId === classroom.id && !s.revokedAt)
    .sort((a, b) => a.studentName.localeCompare(b.studentName, "pt-BR"));
  return {
    v: COVER_VERSION,
    e: {
      id: ev.id, t: ev.title, s: ev.subject || undefined, d: ev.appliedOn || undefined, i: ev.instructions || undefined,
      q: ev.numQuestions, a: ev.numAlternatives, sm: ev.scaleMode, sx: ev.scaleMax, dc: ev.decimals, r: ev.rounding, ap: ev.annulledPolicy,
      ar: ev.area || undefined, sec: ev.sections?.length ? normalizeSections(ev.sections)!.map((s) => [s.name, s.from, s.to]) : undefined,
      pp: ev.portalProvaId || undefined,
    },
    sc: school,
    c: { id: classroom.id.slice(0, 16), n: classroom.name },
    k: ev.key ? ev.key.map((k) => [k.correct, k.weight, k.annulled ? 1 : 0]) : null,
    st: list.map((s) => [teacherStudentId(s.studentId), s.token, s.shortCode, s.studentName, s.registration]),
  };
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** Divide os dados comprimidos em pedaços, um por QR Code. */
export async function encodeCover(data: CoverData): Promise<Uint8Array[]> {
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(data)), new CompressionStream("deflate"));
  const total = Math.ceil(packed.length / CHUNK_BYTES);
  if (total > 255) throw new Error("Turma grande demais para a folha da turma.");
  const id = crypto.getRandomValues(new Uint8Array(4));
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < total; i++) {
    const part = packed.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
    const c = new Uint8Array(HEADER + part.length);
    c.set(MAGIC, 0);
    c[3] = COVER_VERSION;
    c.set(id, 4);
    c[8] = i;
    c[9] = total;
    c.set(part, HEADER);
    chunks.push(c);
  }
  return chunks;
}

export type Chunk = { id: string; index: number; total: number; payload: Uint8Array };

export function parseChunk(bytes: ArrayLike<number>): Chunk | null {
  if (bytes.length <= HEADER || bytes[0] !== MAGIC[0] || bytes[1] !== MAGIC[1] || bytes[2] !== MAGIC[2]) return null;
  const total = bytes[9], index = bytes[8];
  if (!total || index >= total) return null;
  const id = Array.from({ length: 4 }, (_, i) => bytes[4 + i].toString(16).padStart(2, "0")).join("");
  return { id, index, total, payload: Uint8Array.from(Array.prototype.slice.call(bytes, HEADER)) };
}

/** Junta os pedaços lidos (de vários quadros da câmera ou páginas do PDF). */
export class CoverCollector {
  private sets = new Map<string, Map<number, Chunk>>();
  private last: string | null = null;

  /** Devolve true se o pedaço era novo. */
  add(bytes: ArrayLike<number>): boolean {
    const c = parseChunk(bytes);
    if (!c) return false;
    let m = this.sets.get(c.id);
    if (!m) this.sets.set(c.id, (m = new Map()));
    this.last = c.id;
    if (m.has(c.index)) return false;
    m.set(c.index, c);
    return true;
  }

  progress(): { got: number; total: number } | null {
    const id = this.completeId() ?? this.last;
    const m = id ? this.sets.get(id) : undefined;
    if (!m) return null;
    return { got: m.size, total: [...m.values()][0].total };
  }

  private completeId(): string | null {
    for (const [id, m] of this.sets) if (m.size && m.size === [...m.values()][0].total) return id;
    return null;
  }

  private assemble(id: string): Uint8Array {
    const parts = [...this.sets.get(id)!.values()].sort((a, b) => a.index - b.index).map((c) => c.payload);
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  /** Bytes completos e na ordem, ou null se ainda falta algum pedaço. */
  complete(): Uint8Array | null {
    const id = this.completeId();
    return id ? this.assemble(id) : null;
  }

  /** Todas as folhas completas (um PDF com várias turmas tem uma folha por turma). */
  completeAll(): Uint8Array[] {
    return [...this.sets.entries()].filter(([, m]) => m.size && m.size === [...m.values()][0].total).map(([id]) => this.assemble(id));
  }

  /** Quais códigos (1, 2, 3...) já foram lidos na folha em andamento. */
  readIndexes(): number[] {
    const id = this.last;
    return id ? [...this.sets.get(id)!.keys()].map((i) => i + 1).sort((a, b) => a - b) : [];
  }
}

const bad = () => new Error("Não foi possível entender a folha da turma. Leia de novo ou peça outra cópia à coordenação.");

export async function decodeCover(packed: Uint8Array): Promise<CoverData> {
  let d: CoverData;
  try {
    d = JSON.parse(new TextDecoder().decode(await pipe(packed, new DecompressionStream("deflate"))));
  } catch {
    throw bad();
  }
  if (!d || typeof d.v !== "number") throw bad();
  if (d.v > COVER_VERSION) throw new Error("Esta folha foi gerada por uma versão mais nova do aplicativo. Recarregue a página e tente de novo.");
  const e = d.e;
  if (!e || typeof e.id !== "string" || typeof e.t !== "string" || !Number.isInteger(e.q) || !Number.isInteger(e.a) || !d.c || !Array.isArray(d.st)) throw bad();
  for (const s of d.st) if (!Array.isArray(s) || s.length < 5 || !/^[A-Z2-7]{16}$/.test(s[1])) throw bad();
  if (!d.st.length) throw new Error("A folha da turma não tem nenhum cartão.");
  return d;
}

const sameName = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/[°ª]/g, "º").replace(/\s+/g, "");
  return n(a) === n(b);
};

export type ImportPlan = {
  evaluation: Evaluation;
  newClassroom: Classroom | null;
  students: Student[];
  sheets: Sheet[];
  revoke: string[];
  classroomName: string;
  isUpdate: boolean;
  /** A turma já tinha sido recebida para esta avaliação. */
  classKnown: boolean;
};

/** Decide o que gravar no aparelho do professor. A turma é reaproveitada pelo nome ("1º A"). Ler a
 *  mesma folha de novo, ou a de outra turma da mesma avaliação, só atualiza, sem perder fotos e notas. */
export function planImport(d: CoverData, local: { classrooms: Classroom[]; evaluation?: Evaluation; sheets: Sheet[]; at: string }): ImportPlan {
  const { at } = local;
  if (local.evaluation && !local.evaluation.importedAt) {
    throw new Error("Esta avaliação foi criada neste aparelho. A folha da turma serve para o aparelho do professor.");
  }
  if (local.evaluation && (local.evaluation.numQuestions !== d.e.q || local.evaluation.numAlternatives !== d.e.a)) {
    throw new Error("A quantidade de questões desta folha é diferente da avaliação já recebida.");
  }
  const found = local.classrooms.find((c) => c.id === d.c.id) ?? local.classrooms.find((c) => sameName(c.name, d.c.n));
  const order = Math.max(-1, ...local.classrooms.map((c) => c.order)) + 1;
  const newClassroom: Classroom | null = found ? null : { id: d.c.id, name: d.c.n, order, createdAt: at };
  const classroomId = found?.id ?? d.c.id;

  const byToken = new Map(local.sheets.map((s) => [s.token, s]));
  // um cartão já conhecido mantém o estudante que já está no aparelho
  const rows = d.st.map(([id, token, shortCode, name, reg]) => [byToken.get(token)?.studentId ?? id, token, shortCode, name, reg] as const);
  const incoming = new Set(rows.map((s) => s[1]));
  const studentsIn = new Set(rows.map((s) => s[0]));
  const students: Student[] = rows.map(([id, , , name, reg]) => ({ id, classroomId, fullName: name, registration: reg, active: true, createdAt: at }));
  const sheets: Sheet[] = rows.map(([sid, token, shortCode, name, reg]) => ({
    id: byToken.get(token)?.id ?? `t${token}`, evaluationId: d.e.id, studentId: sid, classroomId, token, shortCode,
    layoutVersion: LAYOUT_VERSION, numQuestions: d.e.q, numAlternatives: d.e.a, studentName: name, registration: reg,
    classroomName: found?.name ?? d.c.n, createdAt: byToken.get(token)?.createdAt ?? at, printCount: 0,
  }));
  // cartão antigo do mesmo estudante (antes de uma nova via) deixa de valer
  const revoke = local.sheets.filter((s) => !s.revokedAt && studentsIn.has(s.studentId) && !incoming.has(s.token)).map((s) => s.id);

  const secIn = Array.isArray(d.e.sec) ? d.e.sec.map(([name, from, to]) => ({ name: String(name), from: Number(from), to: Number(to) })) : undefined;
  const sec = secIn && !validateSections(secIn, d.e.q) ? secIn : undefined;
  const key: KeyItem[] | null = d.k ? d.k.map(([correct, weight, annulled], i) => ({ q: i + 1, correct, weight, annulled: !!annulled })) : null;
  let evaluation: Evaluation;
  if (local.evaluation) {
    const prev = local.evaluation;
    evaluation = {
      ...prev,
      classroomIds: prev.classroomIds.includes(classroomId) ? prev.classroomIds : [...prev.classroomIds, classroomId],
      key: prev.key ?? key,
      // a divisão por disciplina vem sempre da coordenação
      area: d.e.ar ?? prev.area, sections: sec ?? prev.sections, portalProvaId: d.e.pp ?? prev.portalProvaId,
      history: [...(prev.history ?? []), { at, text: prev.classroomIds.includes(classroomId) ? `Folha da turma ${d.c.n} lida de novo` : `Turma ${d.c.n} recebida pela folha da turma` }],
    };
  } else {
    evaluation = {
      id: d.e.id, title: d.e.t, subject: d.e.s, area: d.e.ar, sections: sec, appliedOn: d.e.d, instructions: d.e.i, numQuestions: d.e.q, numAlternatives: d.e.a,
      scaleMode: d.e.sm, scaleMax: d.e.sx, decimals: d.e.dc, rounding: d.e.r, annulledPolicy: d.e.ap,
      classroomIds: [classroomId], key, createdAt: at, importedAt: at, archived: false, portalProvaId: d.e.pp,
      history: [{ at, text: `Recebida pela folha da turma ${d.c.n}` }],
    };
  }
  return {
    evaluation, newClassroom, students, sheets, revoke, classroomName: found?.name ?? d.c.n,
    isUpdate: !!local.evaluation, classKnown: !!local.evaluation?.classroomIds.includes(classroomId),
  };
}
