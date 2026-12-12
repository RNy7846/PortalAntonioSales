// Banco de dados local (IndexedDB, via Dexie). Todos os dados ficam no navegador deste computador.
import Dexie, { type Table } from "dexie";
import { nomeBanco } from "../portal/sessao";

export type OMRParams = {
  filledMin: number;
  blankMax: number;
  erasureMin: number;
  reviewConfidence: number;
  minSharpness: number;
};
export const DEFAULT_OMR: OMRParams = { filledMin: 0.7, blankMax: 0.15, erasureMin: 0.2, reviewConfidence: 0.85, minSharpness: 25 };

/** Coordenação: cadastra turmas, cria as avaliações e imprime os cartões com a folha da turma.
 *  Professor: lê a folha da turma, corrige os cartões e baixa a planilha de notas. */
export type Mode = "coordenacao" | "professor";
export const MODE_LABEL: Record<Mode, string> = { coordenacao: "Coordenação", professor: "Professor" };

export type AppSettings = { id: "app"; schoolName: string; omr: OMRParams; createdAt: string; lastBackupAt?: string; mode?: Mode };

export type Classroom = { id: string; name: string; order: number; year?: string; createdAt: string };

export type Student = { id: string; classroomId: string; fullName: string; registration: string; active: boolean; createdAt: string };

export type KeyItem = { q: number; correct: string; weight: number; annulled: boolean };

export type Evaluation = {
  id: string;
  title: string;
  subject?: string;
  /** Área de conhecimento do caderno de prova (Linguagens, Ciências Humanas...). */
  area?: string;
  /** Intervalo de questões de cada disciplina (ex.: Língua Espanhola de 1 a 10, Língua Portuguesa de
   *  11 a 25...). Definido pela coordenação; fica fixo depois que os cartões são gerados. */
  sections?: { name: string; from: number; to: number }[];
  appliedOn?: string;
  numQuestions: number;
  numAlternatives: number;
  instructions?: string;
  scaleMode: "normalized" | "points";
  scaleMax: number;
  decimals: number;
  rounding: "half_up" | "half_even" | "down" | "up" | "half_step";
  annulledPolicy: "award" | "exclude";
  classroomIds: string[];
  key: KeyItem[] | null;
  createdAt: string;
  archived?: boolean;
  history: { at: string; text: string }[];
  /** Quando a avaliação foi recebida pela folha da turma (professor). */
  importedAt?: string;
  /** Prova do Portal de onde vieram o gabarito, as disciplinas e os alunos (vazio = avaliação avulsa). */
  portalProvaId?: string;
  /** Última vez que as notas foram enviadas ao Portal. */
  portalSentAt?: string;
};

export type Sheet = {
  id: string;
  evaluationId: string;
  studentId: string;
  classroomId: string;
  token: string;
  shortCode: string;
  layoutVersion: number;
  numQuestions: number;
  numAlternatives: number;
  studentName: string;
  registration: string;
  classroomName: string;
  createdAt: string;
  revokedAt?: string;
  printCount: number;
};

export type AnswerStatus = "marked" | "blank" | "multiple" | "weak" | "incomplete" | "erasure";
export type DetectedAnswer = {
  q: number;
  detected: string; // "", "A", "B,D"
  status: AnswerStatus;
  confidence: number;
  scores: number[];
  needsReview: boolean;
  reason?: string;
  final: string | null; // nulo = aguardando revisão
  resolution?: "auto" | "manual" | "confirmed";
  reviewedAt?: string;
};

export type ScanStatus =
  | "queued" | "processing" | "read" | "needs_review" | "reviewed" | "unidentified" | "duplicate" | "error" | "discarded" | "superseded";

export type Scan = {
  id: string;
  evaluationId: string;
  fileName: string;
  sha256: string;
  status: ScanStatus;
  errorMessage?: string;
  sheetId?: string;
  identifiedBy?: "qr" | "manual";
  duplicateOfId?: string;
  duplicateReason?: "same_file" | "same_sheet";
  createdAt: string;
  processedAt?: string;
  ms?: number;
  quality?: Record<string, unknown>;
  warnings?: string[];
  answers?: DetectedAnswer[];
  attempts: number;
};

export type Override = {
  id: string; // `${evaluationId}:${studentId}`
  evaluationId: string;
  studentId: string;
  score: number;
  reason: string;
  at: string;
};

export type StoredBlob = { id: string; blob: Blob };

class GabaritosDB extends Dexie {
  settings!: Table<AppSettings, string>;
  classrooms!: Table<Classroom, string>;
  students!: Table<Student, string>;
  evaluations!: Table<Evaluation, string>;
  sheets!: Table<Sheet, string>;
  scans!: Table<Scan, string>;
  overrides!: Table<Override, string>;
  blobs!: Table<StoredBlob, string>;

  constructor() {
    // um banco por pessoa logada no Portal (num computador compartilhado, cada um vê só o seu)
    super(nomeBanco());
    this.version(1).stores({
      settings: "id",
      classrooms: "id, order",
      students: "id, classroomId, registration",
      evaluations: "id, createdAt",
      sheets: "id, evaluationId, &token, [evaluationId+studentId], studentId",
      scans: "id, evaluationId, status, sheetId, sha256, createdAt",
      overrides: "id, evaluationId",
      blobs: "id",
    });
  }
}

export const db = new GabaritosDB();

export const newId = () => crypto.randomUUID().replace(/-/g, "");
export const now = () => new Date().toISOString();

export const DEFAULT_CLASSES = ["1º A", "1º B", "1º C", "2º A", "2º B", "2º C", "3º A", "3º B", "3º C"];

/** Primeira execução: cria configurações e as turmas 1º a 3º ano, A a C. O modo vem do perfil no Portal. */
export async function ensureSetup(initialMode?: Mode, schoolName = ""): Promise<void> {
  await db.transaction("rw", db.settings, db.classrooms, async () => {
    const current = await db.settings.get("app");
    if (current && !current.mode && initialMode) await db.settings.update("app", { mode: initialMode });
    if (!current) {
      await db.settings.put({ id: "app", schoolName, omr: { ...DEFAULT_OMR }, createdAt: now(), mode: initialMode });
      if ((await db.classrooms.count()) === 0) {
        await db.classrooms.bulkAdd(DEFAULT_CLASSES.map((name, i) => ({ id: newId(), name, order: i, year: String(new Date().getFullYear()), createdAt: now() })));
      }
    }
  });
  // Pede ao navegador para não apagar os dados automaticamente quando faltar espaço.
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* sem suporte */
  }
}

export async function getSettings(): Promise<AppSettings> {
  return (await db.settings.get("app")) ?? { id: "app", schoolName: "", omr: { ...DEFAULT_OMR }, createdAt: now() };
}

/** Recupera processamentos interrompidos (aba fechada durante a correção). */
export async function recoverInterrupted(): Promise<void> {
  await db.scans.where("status").equals("processing").modify((s) => {
    s.status = s.attempts >= 3 ? "error" : "queued";
    if (s.status === "error") s.errorMessage = "A leitura foi interrompida várias vezes. Tente de novo ou envie outra foto.";
  });
}
