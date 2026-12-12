// Monta o resultado de cada estudante (cartão, leitura vigente, nota) a partir do banco local.
import { db, type Classroom, type Evaluation, type Override, type Scan, type Sheet, type Student } from "../db/db";
import { gradeFor, type StudentGrade } from "./grading";

export const ACTIVE: Scan["status"][] = ["read", "needs_review", "reviewed"];

export type ResultRow = {
  student: Student;
  classroom: Classroom;
  sheet?: Sheet;
  scan?: Scan;
  grade: StudentGrade | null; // nulo = sem cartão corrigido
  situation: "ok" | "pending" | "no_scan" | "no_key";
};

export const SITUATION_LABEL: Record<ResultRow["situation"], string> = {
  ok: "Corrigido",
  pending: "Revisão pendente",
  no_scan: "Sem cartão corrigido",
  no_key: "Sem gabarito",
};

export async function loadResults(ev: Evaluation, classroomId?: string): Promise<ResultRow[]> {
  const classIds = classroomId ? [classroomId] : ev.classroomIds;
  const [classes, sheets, scans, overrides] = await Promise.all([
    db.classrooms.bulkGet(classIds),
    db.sheets.where("evaluationId").equals(ev.id).toArray(),
    db.scans.where("evaluationId").equals(ev.id).toArray(),
    db.overrides.where("evaluationId").equals(ev.id).toArray(),
  ]);
  const classMap = new Map((classes.filter(Boolean) as Classroom[]).map((c) => [c.id, c]));
  const students = (await db.students.where("classroomId").anyOf(classIds).toArray()).filter((s) => s.active);
  const sheetByStudent = new Map<string, Sheet>();
  for (const sh of sheets) if (!sh.revokedAt) sheetByStudent.set(sh.studentId, sh);
  // estudantes que saíram da turma mas já têm cartão corrigido continuam aparecendo
  const activeScanBySheet = new Map<string, Scan>();
  for (const sc of scans) if (sc.sheetId && ACTIVE.includes(sc.status)) activeScanBySheet.set(sc.sheetId, sc);
  const ovMap = new Map<string, Override>(overrides.map((o) => [o.studentId, o]));
  const known = new Set(students.map((s) => s.id));
  for (const sh of sheets) {
    if (!sh.revokedAt && classIds.includes(sh.classroomId) && !known.has(sh.studentId) && activeScanBySheet.has(sh.id)) {
      const st = await db.students.get(sh.studentId);
      if (st) { students.push(st); known.add(st.id); }
    }
  }
  const rows: ResultRow[] = students.map((st) => {
    const sheet = sheetByStudent.get(st.id);
    const scan = sheet ? activeScanBySheet.get(sheet.id) : undefined;
    const classroom = classMap.get(sheet?.classroomId ?? st.classroomId) ?? classMap.get(st.classroomId)!;
    const grade = scan ? gradeFor(ev, scan.answers, ovMap.get(st.id)) : null;
    const situation: ResultRow["situation"] = !scan ? "no_scan" : grade!.status === "no_key" ? "no_key" : grade!.status === "pending" ? "pending" : "ok";
    return { student: st, classroom, sheet, scan, grade, situation };
  });
  return rows.filter((r) => r.classroom).sort((a, b) => a.classroom.name.localeCompare(b.classroom.name) || a.student.fullName.localeCompare(b.student.fullName, "pt-BR"));
}

export function stats(rows: ResultRow[], ev: Evaluation) {
  const scores = rows.map((r) => r.grade?.final).filter((v): v is number => v !== null && v !== undefined);
  const top = ev.scaleMode === "normalized" ? ev.scaleMax : Math.max(1, ...scores);
  const step = top / 10;
  const bins = Array.from({ length: 10 }, (_, i) => {
    const lo = i * step, hi = (i + 1) * step;
    return { from: lo, to: hi, count: scores.filter((s) => (s >= lo && s < hi) || (i === 9 && s === hi)).length };
  });
  return {
    students: rows.length,
    graded: scores.length,
    pending: rows.filter((r) => r.situation === "pending").length,
    noScan: rows.filter((r) => r.situation === "no_scan").length,
    mean: scores.length ? scores.reduce((s, x) => s + x, 0) / scores.length : null,
    max: scores.length ? Math.max(...scores) : null,
    min: scores.length ? Math.min(...scores) : null,
    bins,
  };
}
