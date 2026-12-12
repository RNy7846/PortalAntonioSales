import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, Check, CheckCheck, ChevronRight, UserCheck, ZoomIn, ZoomOut } from "lucide-react";
import { db } from "../db/db";
import { gradeFor } from "../domain/grading";
import { formatShortCode } from "../domain/qr";
import { ACTIVE } from "../domain/results";
import { ANSWER_STATUS, SCAN_STATUS, fmtScore, pct } from "../lib/format";
import { computeLayout, PAGE_H, PAGE_W } from "../omr/layout";
import { acceptAllSuggestions, assignSheet, resolveDuplicate, setAnswer } from "../services/actions";
import { Alert, Badge, BlobImage, Button, Card, Input, Spinner, Table, cx, td, th, useToast } from "../components/ui";

const REASONS: Record<string, string> = {
  baixa_confianca: "Leitura incerta",
  marcacao_fraca: "Marcação fraca",
  marcacao_incompleta: "Marcação incompleta",
  possivel_rasura: "Possível rasura",
  marcacao_dupla: "Marcação dupla",
  imagem_inadequada: "Foto com qualidade baixa",
};
const RESULT: Record<string, { label: string; cls: string }> = {
  correct: { label: "Certa", cls: "text-emerald-700" },
  wrong: { label: "Errada", cls: "text-rose-700" },
  blank: { label: "Em branco", cls: "text-gray-500" },
  multiple: { label: "Dupla", cls: "text-rose-700" },
  annulled: { label: "Anulada", cls: "text-gray-500" },
  pending: { label: "Pendente", cls: "text-amber-700" },
};

export default function ScanReview() {
  const { id: evId, scanId } = useParams();
  const nav = useNavigate();
  const t = useToast();
  const data = useLiveQuery(async () => {
    const scan = await db.scans.get(scanId!);
    if (!scan) return null;
    const ev = await db.evaluations.get(scan.evaluationId);
    const sheet = scan.sheetId ? await db.sheets.get(scan.sheetId) : undefined;
    const override = sheet ? await db.overrides.get(`${scan.evaluationId}:${sheet.studentId}`) : undefined;
    const dupOf = scan.duplicateOfId ? await db.scans.get(scan.duplicateOfId) : undefined;
    return { scan, ev: ev!, sheet, override, dupOf };
  }, [scanId]);
  const [view, setView] = useState<"overlay" | "original">("overlay");
  const [zoom, setZoom] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [onlyReview, setOnlyReview] = useState(true);

  const lay = useMemo(() => (data?.ev ? computeLayout(data.ev.numQuestions, data.ev.numAlternatives) : null), [data?.ev]);
  if (data === undefined) return <Spinner />;
  if (data === null) return <p className="text-sm text-rose-600">Foto não encontrada.</p>;
  const { scan, ev, sheet, override, dupOf } = data;
  const backTo = `/avaliacoes/${evId}?aba=correcao`;
  const answers = scan.answers ?? [];
  const pending = answers.filter((a) => a.final === null);
  const grade = answers.length ? gradeFor(ev, answers, override) : null;
  const details = new Map((grade?.details ?? []).map((d) => [d.q, d]));
  const shown = answers.filter((a) => !onlyReview || a.needsReview);
  const letters = "ABCDEFGH".slice(0, ev.numAlternatives).split("");
  const keyBy = new Map((ev.key ?? []).map((k) => [k.q, k]));

  const box = (() => {
    if (!lay || selected === null || view !== "overlay") return null;
    const b = lay.bubbles.filter((x) => x.q === selected);
    if (!b.length) return null;
    return {
      left: ((b[0].cx - lay.radius - 9) / PAGE_W) * 100,
      top: ((b[0].cy - lay.radius - 1.5) / PAGE_H) * 100,
      width: ((b[b.length - 1].cx - b[0].cx + 2 * lay.radius + 11) / PAGE_W) * 100,
      height: ((2 * lay.radius + 3) / PAGE_H) * 100,
    };
  })();

  const nextToReview = async () => {
    const list = await db.scans.where("evaluationId").equals(ev.id).filter((s) => s.id !== scan.id && ["needs_review", "unidentified", "duplicate"].includes(s.status)).sortBy("createdAt");
    if (list[0]) {
      nav(`/avaliacoes/${ev.id}/leitura/${list[0].id}`);
      setOnlyReview(true);
    } else {
      t.ok("Não há mais cartões para revisar.");
      nav(backTo);
    }
  };
  const q = scan.quality ?? {};
  const problems = (q.problems as string[] | undefined) ?? [];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Link to={backTo} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" /> Voltar para a correção</Link>
        <Button variant="secondary" size="sm" onClick={nextToReview}>Próximo para revisar <ChevronRight className="h-4 w-4" /></Button>
      </div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{sheet?.studentName ?? "Estudante não identificado"}</h1>
          <p className="text-sm text-gray-500">{sheet ? `${sheet.classroomName} · ` : ""}{ev.title} · {scan.fileName}</p>
        </div>
        <Badge tone={SCAN_STATUS[scan.status]?.tone}>{SCAN_STATUS[scan.status]?.label}</Badge>
      </div>

      {scan.status === "duplicate" && scan.duplicateReason === "same_sheet" && (
        <div className="mb-4">
          <Alert tone="amber" title="Este estudante já tem um cartão corrigido">
            <p>Escolha qual foto vale. A outra fica guardada no histórico.{dupOf && <> <Link className="underline" to={`/avaliacoes/${ev.id}/leitura/${dupOf.id}`}>Ver a foto anterior</Link>.</>}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => resolveDuplicate(scan.id, "use_new")}>Usar esta foto</Button>
              <Button size="sm" variant="secondary" onClick={() => resolveDuplicate(scan.id, "keep_old")}>Manter a anterior</Button>
            </div>
          </Alert>
        </div>
      )}
      {scan.status === "unidentified" && <AssignPanel evId={ev.id} scanId={scan.id} />}
      {(problems.length > 0 || (scan.warnings?.length ?? 0) > 0) && (
        <div className="mb-4">
          <Alert tone={problems.length ? "red" : "amber"} title={problems.length ? "Foto com qualidade baixa: confira todas as questões" : "Avisos da leitura"}>
            <ul className="list-inside list-disc">{(scan.warnings ?? []).map((w) => <li key={w}>{w}</li>)}</ul>
          </Alert>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Card padded={false}
          title={<div className="flex gap-1">{(["overlay", "original"] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={cx("rounded-md px-2.5 py-1 text-xs font-medium", view === v ? "bg-gray-800 text-white" : "text-gray-600 hover:bg-gray-100")}>{v === "overlay" ? "Leitura" : "Foto original"}</button>
          ))}</div>}
          actions={<Button size="sm" variant="ghost" onClick={() => setZoom(!zoom)} aria-label="Zoom">{zoom ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}</Button>}>
          <div className={cx("overflow-auto bg-gray-100", zoom && "max-h-[80vh]")}>
            <div className={cx("relative", zoom ? "w-[200%]" : "w-full")}>
              <BlobImage id={`${scan.id}:${view}`} alt="Cartão" className="block w-full" />
              {box && <div className="pointer-events-none absolute rounded border-2 border-marca-600 bg-marca-500/10" style={{ left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }} />}
            </div>
          </div>
          {view === "overlay" && <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500">Verde: marcação lida · vermelho: dupla · laranja: precisa de conferência.</p>}
        </Card>

        <div className="space-y-4">
          {grade && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="grid grid-cols-4 gap-4 text-center text-sm">
                  <div><p className="text-xl font-semibold text-emerald-700">{grade.correct}</p><p className="text-xs text-gray-500">acertos</p></div>
                  <div><p className="text-xl font-semibold text-rose-700">{grade.wrong + grade.multiple}</p><p className="text-xs text-gray-500">erros</p></div>
                  <div><p className="text-xl font-semibold text-gray-600">{grade.blank}</p><p className="text-xs text-gray-500">em branco</p></div>
                  <div><p className="text-xl font-semibold text-amber-700">{grade.pending}</p><p className="text-xs text-gray-500">a revisar</p></div>
                </div>
                <div className="text-right">
                  <p className="text-3xl font-semibold tabular-nums text-gray-900">{grade.final === null ? "-" : fmtScore(grade.final, ev.decimals)}</p>
                  <p className="text-xs text-gray-500">{!ev.key ? "sem gabarito" : grade.pending ? "nota depois da revisão" : `${grade.points} de ${grade.maxPoints} pontos`}</p>
                </div>
              </div>
            </Card>
          )}
          {answers.length ? (
            <Card padded={false} title={`Respostas (${pending.length} a revisar)`}
              actions={<>
                <label className="flex items-center gap-1.5 text-xs text-gray-600"><input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} /> Só as que precisam de revisão</label>
                {pending.length > 0 && <Button size="sm" variant="secondary" icon={<CheckCheck className="h-4 w-4" />} onClick={() => confirm("Aceitar a leitura sugerida em todas as questões pendentes?") && acceptAllSuggestions(scan.id)}>Aceitar sugestões</Button>}
              </>}>
              <div className="max-h-[70vh] overflow-auto">
                <Table>
                  <thead className="sticky top-0 z-10"><tr><th className={th}>Q</th><th className={th}>Leitura</th><th className={th}>Confiança</th><th className={th}>Resposta do estudante</th><th className={th}>Gabarito</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {shown.map((a) => {
                      const det = details.get(a.q);
                      const finalSet = (a.final ?? "").split(",").filter(Boolean);
                      const k = keyBy.get(a.q);
                      return (
                        <tr key={a.q} onMouseEnter={() => setSelected(a.q)} className={cx(a.final === null && "bg-amber-50", selected === a.q && "outline outline-2 -outline-offset-2 outline-marca-400")}>
                          <td className={td + " font-semibold tabular-nums"}>{String(a.q).padStart(2, "0")}</td>
                          <td className={td}>
                            <span className="font-mono font-semibold">{a.detected ? a.detected.replace(",", "/") : "-"}</span>
                            <div className="mt-0.5"><Badge tone={ANSWER_STATUS[a.status]?.tone}>{ANSWER_STATUS[a.status]?.label}</Badge></div>
                            {a.reason && a.needsReview && <p className="mt-0.5 text-[11px] text-amber-700">{REASONS[a.reason] ?? a.reason}</p>}
                          </td>
                          <td className={td + " tabular-nums"} title={a.scores.map((s, i) => `${letters[i]}=${Math.round(s * 100)}%`).join(" ")}>
                            <span className={a.confidence >= 0.85 ? "text-emerald-700" : a.confidence >= 0.6 ? "text-amber-700" : "text-rose-700"}>{pct(a.confidence)}</span>
                          </td>
                          <td className={td}>
                            <div className="flex flex-wrap gap-1">
                              {letters.map((l) => (
                                <button key={l} title="Ctrl+clique para registrar marcação dupla" onClick={(e) => {
                                  const multi = e.ctrlKey || e.metaKey;
                                  const next = multi ? (finalSet.includes(l) ? finalSet.filter((x) => x !== l) : [...finalSet, l]) : [l];
                                  setAnswer(scan.id, a.q, next.sort().join(","));
                                }} className={cx("h-7 w-7 rounded-full text-xs font-semibold ring-1", finalSet.includes(l) ? (finalSet.length > 1 ? "bg-rose-600 text-white ring-rose-600" : "bg-marca-600 text-white ring-marca-700") : "bg-white text-gray-600 ring-gray-300 hover:bg-marca-50")}>{l}</button>
                              ))}
                              <button onClick={() => setAnswer(scan.id, a.q, "")} className={cx("h-7 rounded-full px-2 text-[11px] font-medium ring-1", a.final === "" ? "bg-gray-700 text-white ring-gray-700" : "bg-white text-gray-600 ring-gray-300 hover:bg-gray-50")}>branco</button>
                              {a.final === null && a.detected && <Button size="sm" variant="ghost" onClick={() => setAnswer(scan.id, a.q, a.detected)} title="Aceitar a leitura sugerida"><Check className="h-4 w-4" /></Button>}
                            </div>
                            {a.resolution === "manual" && <p className="mt-0.5 text-[11px] text-marca-700">corrigida por você</p>}
                          </td>
                          <td className={td}>
                            {k ? <span className="font-mono">{k.annulled ? "anulada" : k.correct.replace(",", "/")}</span> : "-"}
                            {det && <p className={cx("text-[11px] font-medium", RESULT[det.result]?.cls)}>{RESULT[det.result]?.label}</p>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
                {!shown.length && <p className="p-6 text-center text-sm text-gray-500">Nada para revisar neste cartão. <button className="text-marca-700 underline" onClick={() => setOnlyReview(false)}>Ver todas as respostas</button></p>}
              </div>
            </Card>
          ) : (
            <Alert tone="red" title="Sem leitura">{scan.errorMessage}</Alert>
          )}
        </div>
      </div>
    </>
  );
}

function AssignPanel({ evId, scanId }: { evId: string; scanId: string }) {
  const [q, setQ] = useState("");
  const sheets = useLiveQuery(async () => {
    const all = (await db.sheets.where("evaluationId").equals(evId).toArray()).filter((s) => !s.revokedAt);
    const done = new Set((await db.scans.where("evaluationId").equals(evId).toArray()).filter((s) => s.sheetId && ACTIVE.includes(s.status)).map((s) => s.sheetId));
    return all.filter((s) => !done.has(s.id)).sort((a, b) => a.studentName.localeCompare(b.studentName, "pt-BR"));
  }, [evId]);
  const list = (sheets ?? []).filter((s) => !q || (s.studentName + s.registration + s.shortCode + s.classroomName).toLowerCase().includes(q.toLowerCase().replace("-", "")));
  return (
    <Card className="mb-4" title={<span className="flex items-center gap-2"><UserCheck className="h-4 w-4" /> De quem é este cartão?</span>}>
      <p className="mb-3 text-sm text-gray-600">O cartão não foi reconhecido (QR ilegível ou cartão que não estava na folha da turma, como uma nova via). Veja na foto o <b>nome</b> (ou o <b>código</b> abaixo do QR, ex.: ABCD-2345) e escolha o estudante. As respostas já foram lidas.</p>
      <Input placeholder="Buscar por nome, turma ou código" value={q} onChange={(e) => setQ(e.target.value)} className="mb-3" />
      <div className="max-h-60 overflow-auto">
        {!list.length ? <p className="text-sm text-gray-500">Nenhum cartão aguardando foto corresponde à busca.</p> : (
          <ul className="divide-y divide-gray-100">
            {list.slice(0, 60).map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>{s.studentName} <span className="text-xs text-gray-500">· {s.classroomName} · <span className="font-mono">{formatShortCode(s.shortCode)}</span></span></span>
                <Button size="sm" onClick={() => assignSheet(scanId, s.id)}>É este</Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
