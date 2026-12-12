import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertTriangle, FileUp, Trash2 } from "lucide-react";
import { db, newId, now } from "../db/db";
import { FIELD_LABELS, parseSpreadsheet, validateRows, type Field as F, type Parsed } from "../domain/importStudents";
import { Alert, Badge, Button, Field, Input, Modal, Select, Table, cx, td, th, useToast } from "./ui";

const ACTION: Record<string, { label: string; tone: "green" | "blue" | "slate" | "red" | "amber" }> = {
  create: { label: "Novo", tone: "green" },
  update: { label: "Atualizar", tone: "amber" },
  unchanged: { label: "Já cadastrado", tone: "slate" },
  skip: { label: "Com erro", tone: "red" },
};

/** Importação em 3 passos: arquivo, colunas, conferência (editável) e confirmação. */
export default function ImportWizard({ classroomId, onClose }: { classroomId?: string; onClose: () => void }) {
  const t = useToast();
  const classes = useLiveQuery(() => db.classrooms.orderBy("order").toArray(), []) ?? [];
  const existing = useLiveQuery(() => db.students.toArray(), []) ?? [];
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<Record<F, number | null>>({ fullName: null, registration: null, classroom: null });
  const [rows, setRows] = useState<{ fullName: string; registration: string; classroom: string }[]>([]);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const p = await parseSpreadsheet(file);
      setParsed(p);
      setMapping(p.mapping);
      setStep(2);
    } catch (e) {
      t.err(e);
    } finally {
      setBusy(false);
    }
  };
  const toRows = () => {
    if (!parsed) return;
    const g = (r: string[], f: F) => (mapping[f] !== null ? r[mapping[f]!] ?? "" : "");
    setRows(parsed.rows.map((r) => ({ fullName: g(r, "fullName"), registration: g(r, "registration"), classroom: g(r, "classroom") })));
    setStep(3);
  };
  const results = useMemo(() => validateRows(rows, classes, existing, classroomId ?? null), [rows, classes, existing, classroomId]);
  const errors = results.filter((r) => r.errors.length).length;
  const counts = Object.fromEntries(Object.keys(ACTION).map((k) => [k, results.filter((r) => r.action === k).length]));
  const toRemove = useMemo(() => {
    if (!replace || !classroomId) return [];
    const keep = new Set(results.map((r) => r.existingId).filter(Boolean));
    return existing.filter((s) => s.classroomId === classroomId && s.active && !keep.has(s.id));
  }, [replace, classroomId, results, existing]);

  const commit = async () => {
    if (toRemove.length && !confirm(`${toRemove.length} estudante(s) que não estão na planilha sairão desta turma. Continuar?`)) return;
    setBusy(true);
    try {
      let created = 0, updated = 0;
      await db.transaction("rw", db.students, async () => {
        for (const r of results) {
          if (r.action === "create") {
            await db.students.add({ id: newId(), classroomId: r.classroomId!, fullName: r.fullName, registration: r.registration, active: true, createdAt: now() });
            created++;
          } else if (r.action === "update" && r.existingId) {
            await db.students.update(r.existingId, { fullName: r.fullName, registration: r.registration, classroomId: r.classroomId!, active: true });
            updated++;
          }
        }
        for (const s of toRemove) await db.students.update(s.id, { active: false });
      });
      t.ok(`Importação concluída: ${created} novo(s), ${updated} atualizado(s)${toRemove.length ? `, ${toRemove.length} removido(s) da turma` : ""}.`);
      onClose();
    } catch (e) {
      t.err(e);
    } finally {
      setBusy(false);
    }
  };
  const edit = (i: number, f: keyof (typeof rows)[number], v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [f]: v } : r)));

  return (
    <Modal open wide onClose={onClose} title={`Importar estudantes (passo ${step} de 3)`}
      footer={<>
        {step > 1 && <Button variant="secondary" onClick={() => setStep((s) => (s - 1) as 1 | 2)}>Voltar</Button>}
        {step === 2 && <Button onClick={toRows} disabled={mapping.fullName === null || (!classroomId && mapping.classroom === null)}>Conferir</Button>}
        {step === 3 && <Button onClick={commit} loading={busy} disabled={errors > 0 || !rows.length}>Importar {rows.length} estudante(s)</Button>}
      </>}>
      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm text-gray-600">Escolha uma planilha <b>XLSX, XLS ou CSV</b> com os nomes dos estudantes{classroomId ? "" : " e a turma de cada um (ex.: 1º A, 2B, 3 ano C)"}. A matrícula é opcional. Não precisa seguir um modelo: as colunas são reconhecidas automaticamente.</p>
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-gray-300 p-10 text-gray-500 hover:border-marca-400 hover:bg-marca-50">
            <FileUp className="h-8 w-8" />
            <span className="text-sm font-medium">{busy ? "Lendo a planilha..." : "Clique para escolher o arquivo"}</span>
            <input type="file" className="hidden" accept=".xlsx,.xls,.csv,.txt" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </label>
        </div>
      )}
      {step === 2 && parsed && (
        <div className="space-y-4">
          {!parsed.headerDetected && <Alert tone="amber">Não encontrei o cabeçalho: indique qual coluna tem cada informação.</Alert>}
          <div className="grid gap-4 sm:grid-cols-3">
            {(Object.keys(FIELD_LABELS) as F[]).filter((f) => !(classroomId && f === "classroom")).map((f) => (
              <Field key={f} label={FIELD_LABELS[f]}>
                <Select value={mapping[f] ?? ""} onChange={(e) => setMapping({ ...mapping, [f]: e.target.value === "" ? null : Number(e.target.value) })}>
                  <option value="">(não usar)</option>
                  {parsed.columns.map((c, i) => <option key={i} value={i}>{c}</option>)}
                </Select>
              </Field>
            ))}
          </div>
          <p className="text-xs text-gray-500">Primeiras linhas ({parsed.rows.length} no total):</p>
          <Table>
            <thead><tr>{parsed.columns.map((c, i) => <th key={i} className={th}>{c}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100">{parsed.rows.slice(0, 5).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={td}>{v}</td>)}</tr>)}</tbody>
          </Table>
        </div>
      )}
      {step === 3 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {Object.entries(ACTION).map(([k, v]) => (counts[k] ? <Badge key={k} tone={v.tone}>{v.label}: {counts[k]}</Badge> : null))}
            {classroomId && <label className="ml-auto flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Substituir a lista (tirar da turma quem não está na planilha)</label>}
          </div>
          {toRemove.length > 0 && <Alert tone="amber" title={`${toRemove.length} sairão da turma`}>{toRemove.map((s) => s.fullName).join(", ")}</Alert>}
          {errors > 0 && <Alert tone="red">Corrija ou remova as {errors} linha(s) em vermelho. Os campos podem ser editados aqui.</Alert>}
          <div className="max-h-[50vh] overflow-auto rounded-lg border border-gray-200">
            <Table>
              <thead className="sticky top-0"><tr><th className={th}>#</th><th className={th}>Nome</th><th className={th}>Matrícula</th>{!classroomId && <th className={th}>Turma</th>}<th className={th}>Situação</th><th className={th}></th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {results.map((r, i) => (
                  <tr key={i} className={cx(r.errors.length ? "bg-rose-50" : r.warnings.length ? "bg-amber-50/60" : "")}>
                    <td className={td + " text-xs text-gray-400"}>{i + 1}</td>
                    <td className={td}><Input className="py-1" value={rows[i].fullName} onChange={(e) => edit(i, "fullName", e.target.value)} /></td>
                    <td className={td + " w-36"}><Input className="py-1" value={rows[i].registration} onChange={(e) => edit(i, "registration", e.target.value)} /></td>
                    {!classroomId && <td className={td + " w-28"}><Input className="py-1" value={rows[i].classroom} onChange={(e) => edit(i, "classroom", e.target.value)} /><span className="text-[11px] text-gray-500">{r.classroomId ? `Turma: ${r.classroomLabel}` : ""}</span></td>}
                    <td className={td + " min-w-[12rem]"}>
                      <Badge tone={ACTION[r.action].tone}>{ACTION[r.action].label}</Badge>
                      {[...r.errors, ...r.warnings].map((m, k) => <p key={k} className={cx("mt-1 flex items-start gap-1 text-xs", k < r.errors.length ? "text-rose-700" : "text-amber-700")}><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{m}</p>)}
                    </td>
                    <td className={td}><Button size="sm" variant="ghost" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label="Remover linha"><Trash2 className="h-4 w-4" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </div>
      )}
    </Modal>
  );
}
