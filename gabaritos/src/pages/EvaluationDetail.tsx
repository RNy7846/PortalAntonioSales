import { Link, useParams, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, ArrowRight, Settings2 } from "lucide-react";
import { db } from "../db/db";
import { fmtDate } from "../lib/format";
import { Button, Spinner, cx } from "../components/ui";
import { StepBar, nextStep, stepDone, stepsFor, useCounts, type StepKey } from "../components/EvalSteps";
import { useMode } from "../components/mode";
import AnswerKeyStep from "./steps/AnswerKeyStep";
import SheetsStep from "./steps/SheetsStep";
import CorrectionStep from "./steps/CorrectionStep";
import GradesStep from "./steps/GradesStep";
import AdjustStep from "./steps/AdjustStep";

export default function EvaluationDetail() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const ev = useLiveQuery(() => db.evaluations.get(id!), [id]);
  const classes = useLiveQuery(() => db.classrooms.toArray(), []);
  const counts = useCounts(ev);
  const mode = useMode();
  const steps = stepsFor(mode);
  if (ev === undefined || !classes) return <Spinner />;
  if (!ev) return <p className="text-sm text-rose-600">Avaliação não encontrada.</p>;
  const asked = sp.get("aba") as StepKey | "ajustes" | null;
  const tab = asked === "ajustes" || steps.some((s) => s.key === asked) ? asked! : nextStep(steps, counts);
  const go = (k: string) => {
    const n = new URLSearchParams(sp);
    n.set("aba", k);
    setSp(n);
    window.scrollTo({ top: 0 });
  };
  const idx = steps.findIndex((s) => s.key === tab);
  const next = idx >= 0 && idx < steps.length - 1 ? steps[idx + 1] : null;
  const names = ev.classroomIds.map((cid) => classes.find((c) => c.id === cid)?.name).filter(Boolean).join(", ");

  return (
    <>
      <Link to="/" className="mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" /> Avaliações</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{ev.title}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {names || "Sem turma"} · {ev.numQuestions} {ev.numQuestions === 1 ? "questão" : "questões"} (A-{"ABCDEFGH"[ev.numAlternatives - 1]}){ev.subject ? ` · ${ev.subject}` : ""}{ev.appliedOn ? ` · ${fmtDate(ev.appliedOn)}` : ""}
          </p>
        </div>
        <button onClick={() => go("ajustes")} className={cx("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm", tab === "ajustes" ? "bg-gray-800 text-white" : "text-gray-600 hover:bg-gray-100")}>
          <Settings2 className="h-4 w-4" /> Ajustes
        </button>
      </div>
      <StepBar steps={steps} counts={counts} current={tab === "ajustes" ? undefined : tab} onSelect={go} />
      {tab === "gabarito" && <AnswerKeyStep ev={ev} />}
      {tab === "cartoes" && <SheetsStep ev={ev} />}
      {tab === "correcao" && <CorrectionStep ev={ev} />}
      {tab === "notas" && <GradesStep ev={ev} />}
      {tab === "ajustes" && <AdjustStep ev={ev} />}
      {next && (stepDone(tab as StepKey, counts) || steps[idx]?.optional) && (
        <div className="mt-6 flex justify-end">
          <Button onClick={() => go(next.key)}>Próxima etapa: {next.label} <ArrowRight className="h-4 w-4" /></Button>
        </div>
      )}
    </>
  );
}
