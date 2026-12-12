import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Check } from "lucide-react";
import { db, type Evaluation, type Mode } from "../db/db";
import { Select, cx } from "./ui";

export type StepKey = "gabarito" | "cartoes" | "correcao" | "notas";
export type Step = { key: StepKey; label: string; hint: string; optional?: boolean };

const COORD_STEPS: Step[] = [
  { key: "gabarito", label: "Gabarito", hint: "Opcional, vai na máscara", optional: true },
  { key: "cartoes", label: "Cartões", hint: "Folha da turma, máscara e cartões" },
];
const TEACHER_STEPS: Step[] = [
  { key: "gabarito", label: "Gabarito", hint: "Respostas corretas" },
  { key: "correcao", label: "Correção", hint: "Câmera ou fotos" },
  { key: "notas", label: "Notas", hint: "Conferir e compartilhar" },
];

export const stepsFor = (mode: Mode): Step[] => (mode === "professor" ? TEACHER_STEPS : COORD_STEPS);

export type Counts = { hasKey: boolean; sheets: number; scans: number; queued: number; attention: number; corrected: number };

export async function countsFor(ev: Evaluation): Promise<Counts> {
  const [sheets, scans] = await Promise.all([
    db.sheets.where("evaluationId").equals(ev.id).filter((s) => !s.revokedAt).count(),
    db.scans.where("evaluationId").equals(ev.id).toArray(),
  ]);
  const by = (...st: string[]) => scans.filter((s) => st.includes(s.status)).length;
  return {
    hasKey: !!ev.key,
    sheets,
    scans: scans.filter((s) => !["discarded", "superseded"].includes(s.status)).length,
    queued: by("queued", "processing"),
    attention: by("needs_review", "unidentified", "duplicate", "error"),
    corrected: by("read", "reviewed"),
  };
}

export function useCounts(ev: Evaluation | undefined) {
  return useLiveQuery(() => (ev ? countsFor(ev) : undefined), [ev]);
}

export function stepDone(key: StepKey, c?: Counts): boolean {
  if (!c) return false;
  switch (key) {
    case "gabarito":
      return c.hasKey;
    case "cartoes":
      return c.sheets > 0;
    case "correcao":
    case "notas":
      return c.scans > 0 && c.queued === 0 && c.attention === 0 && (key === "correcao" || c.hasKey);
  }
}

export function nextStep(steps: Step[], c?: Counts): StepKey {
  return steps.find((s) => !s.optional && !stepDone(s.key, c))?.key ?? steps[steps.length - 1].key;
}

export function StepBar({ steps, counts, current, onSelect, compact }: { steps: Step[]; counts?: Counts; current?: StepKey; onSelect?: (k: StepKey) => void; compact?: boolean }) {
  if (compact) {
    return (
      <div className="flex items-center gap-1" aria-label="Etapas">
        {steps.map((s) => <div key={s.key} title={s.label} className={cx("h-1.5 flex-1 rounded-full", stepDone(s.key, counts) ? "bg-emerald-500" : "bg-gray-200")} />)}
      </div>
    );
  }
  return (
    <nav className={cx("mb-6 grid gap-2", steps.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3")} aria-label="Etapas da avaliação">
      {steps.map((s, i) => {
        const done = stepDone(s.key, counts);
        const active = current === s.key;
        return (
          <button key={s.key} onClick={() => onSelect?.(s.key)}
            className={cx("flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition", active ? "border-marca-600 bg-marca-50 ring-1 ring-marca-600" : "border-gray-200 bg-white hover:border-gray-300")}>
            <span className={cx("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold", done ? "bg-emerald-500 text-white" : active ? "bg-marca-600 text-white" : "bg-gray-100 text-gray-500")}>
              {done ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <span className="min-w-0">
              <span className={cx("block text-sm font-semibold", active ? "text-marca-900" : "text-gray-800")}>{s.label}</span>
              <span className="block truncate text-xs text-gray-500">{s.hint}</span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/** Turma selecionada (?turma=...; "todas" = todas as turmas da avaliação). */
export function useClassroom(ev: Evaluation, allowAll = true) {
  const [sp, setSp] = useSearchParams();
  const classes = useLiveQuery(() => db.classrooms.bulkGet(ev.classroomIds).then((l) => l.filter(Boolean).sort((a, b) => a!.order - b!.order) as NonNullable<(typeof l)[number]>[]), [ev.classroomIds.join()]);
  const param = sp.get("turma");
  const multi = (classes?.length ?? 0) > 1;
  const value = classes?.find((c) => c.id === param)?.id ?? (multi && allowAll ? "todas" : classes?.[0]?.id ?? "");
  useEffect(() => {
    if (classes && param !== value && !(param === "todas" && multi && allowAll)) {
      const n = new URLSearchParams(sp);
      n.set("turma", value);
      setSp(n, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, param, classes]);
  const classroomIds = value === "todas" ? (classes ?? []).map((c) => c.id) : value ? [value] : [];
  const select = multi ? (
    <label className="flex items-center gap-2 text-sm text-gray-600">
      Turma
      <Select className="w-40 py-1.5" value={value} onChange={(e) => { const n = new URLSearchParams(sp); n.set("turma", e.target.value); setSp(n); }}>
        {allowAll && <option value="todas">Todas</option>}
        {classes!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
    </label>
  ) : null;
  return { classroomIds, classes: classes ?? [], select, loading: !classes, label: value === "todas" ? "todas as turmas" : classes?.find((c) => c.id === value)?.name ?? "" };
}
