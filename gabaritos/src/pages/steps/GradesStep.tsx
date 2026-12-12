import { useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { CloudUpload, Eye, FileSpreadsheet, FileText, Pencil, Share2 } from "lucide-react";
import { enviarNotasAoPortal } from "../../services/portal";
import { fmtDateTime } from "../../lib/format";
import { db, getSettings, type Evaluation } from "../../db/db";
import { buildCsv, buildXlsx, fileBase } from "../../domain/exportGrades";
import { maxScore } from "../../domain/grading";
import { sectionRanges } from "../../domain/cadernos";
import { SITUATION_LABEL, loadResults, stats, type ResultRow } from "../../domain/results";
import { fmtScore } from "../../lib/format";
import { setOverride } from "../../services/actions";
import { Alert, Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner, Table, Textarea, cx, saveBlob, td, th, useToast } from "../../components/ui";
import { useClassroom } from "../../components/EvalSteps";

const FILTERS: Record<string, string> = { all: "Todos", pending: "Revisão pendente", no_scan: "Sem cartão corrigido", override: "Nota alterada" };
const TONE: Record<ResultRow["situation"], "green" | "amber" | "red" | "slate"> = { ok: "green", pending: "amber", no_scan: "red", no_key: "slate" };

export default function GradesStep({ ev }: { ev: Evaluation }) {
  const t = useToast();
  const { classroomIds, classes, select, label, loading } = useClassroom(ev);
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("name");
  const [edit, setEdit] = useState<ResultRow | null>(null);
  const [sharing, setSharing] = useState(false);
  const [sending, setSending] = useState(false);
  // quando o navegador perde o "clique" enquanto o PDF é gerado, o arquivo fica pronto para um segundo toque
  const [ready, setReady] = useState<File | null>(null);
  // recarrega quando qualquer dado relevante muda
  const rows = useLiveQuery(async () => {
    await Promise.all([db.scans.where("evaluationId").equals(ev.id).count(), db.overrides.where("evaluationId").equals(ev.id).count()]);
    const all = await Promise.all(classroomIds.map((cid) => loadResults(ev, cid)));
    return all.flat();
  }, [ev, classroomIds.join()]);
  if (loading || !rows) return <Spinner />;
  const st = stats(rows, ev);
  const dec = ev.decimals;
  const secs = sectionRanges(ev.sections);
  let shown = rows.filter((r) => filter === "all" || (filter === "override" ? !!r.grade?.override : r.situation === filter));
  if (sort === "score") shown = [...shown].sort((a, b) => (b.grade?.final ?? -1) - (a.grade?.final ?? -1));

  const byClassNow = () => Promise.all(classes.filter((c) => classroomIds.includes(c.id)).map(async (c) => ({ name: c.name, rows: await loadResults(ev, c.id) })));
  const share = async (file: File) => {
    const data = { files: [file], title: `Notas - ${ev.title}` };
    if (!navigator.canShare?.(data)) {
      saveBlob(file, file.name);
      t.ok("Este navegador não abre o menu de compartilhar. O PDF foi baixado.");
      return;
    }
    try {
      await navigator.share(data);
      setReady(null);
    } catch (e) {
      const name = (e as { name?: string })?.name;
      if (name === "AbortError") return setReady(null);
      if (name === "NotAllowedError") return setReady(file);
      throw e;
    }
  };
  const sharePdf = async () => {
    setSharing(true);
    try {
      const [{ renderGradesPdf }, byClass, settings] = await Promise.all([import("../../domain/gradesPdf"), byClassNow(), getSettings()]);
      const blob = renderGradesPdf(ev, byClass, settings.schoolName).output("blob");
      await share(new File([blob], `${fileBase(ev, classroomIds.length === 1 ? label : "")}.pdf`, { type: "application/pdf" }));
    } catch (e) {
      t.err(e);
    } finally {
      setSharing(false);
    }
  };

  const sendToPortal = async () => {
    setSending(true);
    try {
      const r = await enviarNotasAoPortal(ev);
      t.ok(`${r.enviadas} nota(s) enviada(s) ao Portal.${r.faltam ? ` ${r.faltam} estudante(s) ainda sem nota: envie de novo depois de corrigir.` : ""}`);
    } catch (e) {
      t.err(e);
    } finally {
      setSending(false);
    }
  };

  const download = async (fmt: "xlsx" | "csv") => {
    try {
      const byClass = await byClassNow();
      if (fmt === "xlsx") saveBlob(await buildXlsx(ev, byClass, (await getSettings()).schoolName), `${fileBase(ev, classroomIds.length === 1 ? label : "")}.xlsx`);
      else saveBlob(buildCsv(ev, byClass.flatMap((c) => c.rows)), `${fileBase(ev, classroomIds.length === 1 ? label : "")}.csv`);
    } catch (e) {
      t.err(e);
    }
  };

  return (
    <div className="space-y-6">
      {!ev.key && <Alert tone="amber">Cadastre o gabarito (etapa 1) para calcular as notas.</Alert>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Box label="Com nota" value={`${st.graded} de ${st.students}`} />
        <Box label="Média" value={fmtScore(st.mean, 2)} />
        <Box label="Maior · menor" value={`${fmtScore(st.max, dec)} · ${fmtScore(st.min, dec)}`} />
        <Box label="Pendências" value={`${st.pending + st.noScan}`} hint={`${st.pending} revisão · ${st.noScan} sem cartão`} tone={st.pending + st.noScan ? "text-amber-700" : undefined} />
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="success" icon={<CloudUpload className="h-4 w-4" />} onClick={sendToPortal} loading={sending} disabled={!st.graded}>Enviar notas ao Portal</Button>
          <Button variant="secondary" icon={<Share2 className="h-4 w-4" />} onClick={sharePdf} loading={sharing} disabled={!rows.length}>Compartilhar notas (PDF)</Button>
          <Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => download("xlsx")} disabled={!rows.length}>Baixar planilha (Excel)</Button>
          <Button variant="secondary" icon={<FileText className="h-4 w-4" />} onClick={() => download("csv")} disabled={!rows.length}>Baixar CSV</Button>
          <div className="ml-auto">{select}</div>
        </div>
        <p className="mt-3 text-xs text-gray-500">
          <b>Enviar notas ao Portal</b> grava a nota, os acertos{secs.length ? ", a nota de cada disciplina" : ""} e o resultado de cada questão de todas as turmas desta avaliação
          {ev.portalProvaId ? " junto da prova no Portal, onde a Coordenação e a área acompanham o desempenho" : " no Portal (avaliação avulsa)"}. Só vai quem já tem nota; reenviar atualiza.
          {ev.portalSentAt ? ` Último envio: ${fmtDateTime(ev.portalSentAt)}.` : ""}
        </p>
        <p className="mt-1 text-xs text-gray-500">
          Compartilhar gera um PDF com as notas de {label} ({secs.length ? "nota de cada disciplina e nota geral" : "nota e acertos"} de cada estudante, e a média da turma) e abre o menu do
          celular para mandar por WhatsApp, e-mail etc. No computador, o PDF é baixado.</p>
        <p className="mt-1 text-xs text-gray-500">
          A planilha tem uma aba por turma (nº, matrícula, nome, acertos, erros, em branco, {secs.length ? "acertos e nota de cada disciplina, nota geral" : "nota"}, situação e a resposta de cada questão), com filtros,
          e uma aba de resumo com média, maior e menor nota{secs.length ? ", média de cada disciplina" : ""} e distribuição. Estudantes com pendência ficam destacados.
        </p>
      </Card>
      <Card padded={false}
        title={<div className="flex flex-wrap gap-1">{Object.entries(FILTERS).map(([k, v]) => (
          <button key={k} onClick={() => setFilter(k)} className={cx("rounded-full px-3 py-1 text-xs font-medium", filter === k ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200")}>{v}</button>
        ))}</div>}
        actions={<Select value={sort} onChange={(x) => setSort(x.target.value)} className="w-40 py-1.5"><option value="name">Ordenar: nome</option><option value="score">Ordenar: nota</option></Select>}>
        {!shown.length ? <Empty title={rows.length ? "Nenhum estudante neste filtro" : `Nenhum estudante em ${label}`} /> : (
          <Table>
            <thead><tr><th className={th}>Estudante</th><th className={th + " text-right"}>Acertos</th><th className={th + " text-right"}>Erros</th><th className={th + " text-right"}>Em branco</th>
              {secs.map((s) => <th key={s.name} className={th + " text-right"} title={`Questões ${s.from} a ${s.to}`}>{s.name}<span className="block font-normal normal-case text-gray-400">{s.from} a {s.to}</span></th>)}
              <th className={th + " text-right"}>{secs.length ? "Nota geral" : "Nota"}</th><th className={th}>Situação</th><th className={th}></th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((r) => {
                const g = r.grade;
                const show = g && r.situation !== "no_key";
                return (
                  <tr key={r.student.id} className={cx("hover:bg-gray-50", r.situation === "no_scan" && "bg-rose-50/40", r.situation === "pending" && "bg-amber-50/60")}>
                    <td className={td + (secs.length ? " min-w-[12rem]" : "")}>{r.student.fullName}<span className="block text-xs text-gray-500">{r.classroom.name}{r.student.registration ? ` · ${r.student.registration}` : ""}</span></td>
                    <td className={td + " text-right tabular-nums"}>{show ? g.correct : "-"}</td>
                    <td className={td + " text-right tabular-nums"}>{show ? g.wrong + g.multiple : "-"}</td>
                    <td className={td + " text-right tabular-nums"}>{show ? g.blank : "-"}</td>
                    {secs.map((s, i) => {
                      const x = show ? g.sections[i] : undefined;
                      return <td key={s.name} className={td + " whitespace-nowrap text-right tabular-nums"} title={x ? `${x.correct} de ${x.total} acertos` : undefined}>{x ? <>{fmtScore(x.score, dec)} <span className="text-xs text-gray-400">({x.correct}/{x.total})</span></> : "-"}</td>;
                    })}
                    <td className={td + " text-right text-base font-semibold tabular-nums"}>{fmtScore(g?.final, dec)}{g?.override && <span className="ml-1 text-[10px] font-normal text-violet-700" title={g.override.reason}>alterada</span>}</td>
                    <td className={td}><Badge tone={TONE[r.situation]}>{SITUATION_LABEL[r.situation]}</Badge></td>
                    <td className={td + " whitespace-nowrap text-right"}>
                      {r.scan && <Link to={`/avaliacoes/${ev.id}/leitura/${r.scan.id}`}><Button size="sm" variant="ghost" title="Ver cartão" aria-label="Ver cartão"><Eye className="h-4 w-4" /></Button></Link>}
                      {g?.computed !== null && g?.computed !== undefined && <Button size="sm" variant="ghost" title="Alterar nota" aria-label="Alterar nota" onClick={() => setEdit(r)}><Pencil className="h-4 w-4" /></Button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <Modal open={!!ready} onClose={() => setReady(null)} title="PDF das notas pronto"
        footer={<><Button variant="secondary" onClick={() => { saveBlob(ready!, ready!.name); setReady(null); }}>Baixar</Button>
          <Button icon={<Share2 className="h-4 w-4" />} onClick={() => ready && share(ready).catch((e) => t.err(e))}>Compartilhar</Button></>}>
        <p className="text-sm text-gray-600">O PDF ficou pronto. Toque em Compartilhar para escolher o aplicativo.</p>
      </Modal>
      {edit && <OverrideModal ev={ev} row={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function Box({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className={cx("mt-1 text-xl font-semibold tabular-nums", tone || "text-gray-900")}>{value}</p>
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

function OverrideModal({ ev, row, onClose }: { ev: Evaluation; row: ResultRow; onClose: () => void }) {
  const t = useToast();
  const g = row.grade!;
  const [score, setScore] = useState(String(g.final ?? "").replace(".", ","));
  const [reason, setReason] = useState("");
  const top = maxScore(ev);
  const save = async (back = false) => {
    const v = Number(score.replace(",", "."));
    if (!back && (Number.isNaN(v) || v < 0 || v > top)) return t.err(new Error(`Informe uma nota entre 0 e ${top}.`));
    await setOverride(ev.id, row.student.id, back ? null : v, reason.trim());
    t.ok(back ? "Voltou para a nota calculada." : "Nota alterada (a calculada fica registrada).");
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Alterar nota: ${row.student.fullName}`} footer={<>
      {g.override && <Button variant="ghost" className="mr-auto" onClick={() => save(true)} disabled={reason.trim().length < 3}>Voltar à nota calculada</Button>}
      <Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={() => save()} disabled={reason.trim().length < 3 || !score}>Salvar</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-gray-600">Nota calculada: <b>{fmtScore(g.computed, ev.decimals)}</b> ({g.correct} acerto(s), {g.points} de {g.maxPoints} pontos).</p>
        <Field label="Nova nota"><Input inputMode="decimal" value={score} onChange={(x) => setScore(x.target.value)} autoFocus /></Field>
        <Field label="Motivo (obrigatório)"><Textarea rows={2} value={reason} onChange={(x) => setReason(x.target.value)} placeholder="Ex.: recurso aceito na questão 7" /></Field>
      </div>
    </Modal>
  );
}
