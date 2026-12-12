// Correção: comparação com o gabarito, pontuação, nota e arredondamento.
import type { DetectedAnswer, Evaluation, KeyItem, Override } from "../db/db";
import { keyFor, sectionRanges } from "./cadernos";

export const ROUNDING_LABELS: Record<Evaluation["rounding"], string> = {
  half_up: "Normal (0,5 para cima)",
  half_even: "0,5 para o par",
  down: "Truncar",
  up: "Sempre para cima",
  half_step: "Tabela da escola (0,5 mais próximo)",
};

const EPS = 1e-9;

export function roundScore(v: number, decimals: number, mode: Evaluation["rounding"]): number {
  if (mode === "half_step") return Math.floor(v * 2 + 0.5 + EPS) / 2;
  const f = 10 ** decimals;
  const x = v * f;
  let r: number;
  switch (mode) {
    case "down":
      r = Math.floor(x + EPS);
      break;
    case "up":
      r = Math.ceil(x - EPS);
      break;
    case "half_even": {
      const fl = Math.floor(x);
      const frac = x - fl;
      if (Math.abs(frac - 0.5) < 1e-7) r = fl % 2 === 0 ? fl : fl + 1;
      else r = Math.round(x);
      break;
    }
    default:
      r = Math.floor(x + 0.5 + EPS);
  }
  return r / f;
}

export const parseLetters = (s: string | null | undefined) =>
  new Set((s ?? "").split(",").map((x) => x.trim().toUpperCase()).filter(Boolean));

export type QResult = "correct" | "wrong" | "blank" | "multiple" | "annulled" | "pending";
export type GradeCalc = {
  correct: number;
  wrong: number;
  blank: number;
  multiple: number;
  annulled: number;
  pending: number;
  points: number;
  maxPoints: number;
  computed: number | null; // nulo enquanto houver questão aguardando revisão
  details: { q: number; given: string | null; correct: string; result: QResult; points: number }[];
};

type ScoreOpts = Pick<Evaluation, "scaleMode" | "scaleMax" | "decimals" | "rounding" | "annulledPolicy">;

/** answers: questão -> "" (branco), "A", "B,D" (múltipla) ou null (aguardando revisão). */
export function scoreAnswers(answers: Record<number, string | null>, key: KeyItem[], o: ScoreOpts): GradeCalc {
  const c: GradeCalc = { correct: 0, wrong: 0, blank: 0, multiple: 0, annulled: 0, pending: 0, points: 0, maxPoints: 0, computed: null, details: [] };
  for (const item of [...key].sort((a, b) => a.q - b.q)) {
    const given = item.q in answers ? answers[item.q] : null;
    const d = { q: item.q, given, correct: item.correct, result: "pending" as QResult, points: 0 };
    if (item.annulled) {
      c.annulled++;
      d.result = "annulled";
      if (o.annulledPolicy === "award") {
        c.points += item.weight;
        c.maxPoints += item.weight;
        d.points = item.weight;
      }
      c.details.push(d);
      continue;
    }
    c.maxPoints += item.weight;
    const set = given === null ? null : parseLetters(given);
    const correct = parseLetters(item.correct);
    if (set === null) {
      c.pending++;
    } else if (set.size === 0) {
      c.blank++;
      d.result = "blank";
    } else if (set.size > 1) {
      c.multiple++;
      d.result = "multiple";
    } else if ([...set].every((x) => correct.has(x))) {
      c.correct++;
      c.points += item.weight;
      d.result = "correct";
      d.points = item.weight;
    } else {
      c.wrong++;
      d.result = "wrong";
    }
    c.details.push(d);
  }
  const raw = o.scaleMode === "points" ? c.points : c.maxPoints > 0 ? (c.points / c.maxPoints) * o.scaleMax : 0;
  c.computed = c.pending > 0 ? null : roundScore(raw, o.decimals, o.rounding);
  return c;
}

export function answersMap(list: DetectedAnswer[] | undefined): Record<number, string | null> {
  const m: Record<number, string | null> = {};
  for (const a of list ?? []) m[a.q] = a.final;
  return m;
}

/** Nota de uma disciplina do caderno, na mesma escala da avaliação. */
export type SectionGrade = { name: string; from: number; to: number; correct: number; total: number; points: number; maxPoints: number; score: number | null };
export type StudentGrade = GradeCalc & { final: number | null; override?: Override; status: "ok" | "pending" | "no_key"; sections: SectionGrade[] };

export function gradeFor(ev: Evaluation, answers: DetectedAnswer[] | undefined, override?: Override): StudentGrade {
  if (!ev.key) {
    return { correct: 0, wrong: 0, blank: 0, multiple: 0, annulled: 0, pending: 0, points: 0, maxPoints: 0, computed: null, details: [], final: null, status: "no_key", sections: [] };
  }
  const map = answersMap(answers);
  const c = scoreAnswers(map, ev.key, ev);
  const final = c.computed === null ? null : override ? override.score : c.computed;
  const sections = sectionRanges(ev.sections).map((r): SectionGrade => {
    const s = scoreAnswers(map, keyFor(ev.key!, r), ev);
    return { name: r.name, from: r.from, to: r.to, correct: s.correct, total: r.count, points: s.points, maxPoints: s.maxPoints, score: s.computed };
  });
  return { ...c, final, override, status: c.pending > 0 ? "pending" : "ok", sections };
}

export function maxScore(ev: Evaluation): number {
  if (ev.scaleMode === "normalized") return ev.scaleMax;
  return (ev.key ?? []).filter((k) => !k.annulled || ev.annulledPolicy === "award").reduce((s, k) => s + k.weight, 0);
}
