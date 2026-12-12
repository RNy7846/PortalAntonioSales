import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { PortalImportCard } from "../components/PortalImport";
import { setMode, useMode } from "../components/mode";
import type { ProvaPreparada } from "../services/portal";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowDown, ArrowLeft, ArrowUp, ChevronDown, Plus, X } from "lucide-react";
import { db, newId, now, type Evaluation } from "../db/db";
import { ROUNDING_LABELS } from "../domain/grading";
import { CADERNOS, resequence, sectionRanges, totalQuestions, validateSections, type Section } from "../domain/cadernos";
import { computeLayout } from "../omr/layout";
import { Alert, Button, Card, Field, Input, PageHeader, Select, Textarea, cx, useToast } from "../components/ui";

export type EvalForm = Pick<Evaluation, "title" | "subject" | "area" | "sections" | "appliedOn" | "numQuestions" | "numAlternatives" | "instructions" | "scaleMode" | "scaleMax" | "decimals" | "rounding" | "annulledPolicy" | "classroomIds">;

export const EMPTY_FORM: EvalForm = {
  title: "", subject: "", area: "", sections: [], appliedOn: "", numQuestions: 10, numAlternatives: 5, instructions: "",
  scaleMode: "normalized", scaleMax: 10, decimals: 1, rounding: "half_step", annulledPolicy: "award", classroomIds: [],
};

const PRESETS = [10, 20, 30, 40];

/** Campos do formulário que vão para o banco (nomes das disciplinas sem espaços sobrando). */
export const formToEval = (v: EvalForm) => ({
  ...v, title: v.title.trim(), subject: v.subject?.trim() || undefined, appliedOn: v.appliedOn || undefined,
  instructions: v.instructions?.trim() || undefined, area: v.area?.trim() || undefined,
  sections: v.sections?.length ? sectionRanges(v.sections).map((s) => ({ name: s.name.trim(), from: s.from, to: s.to })) : undefined,
});

function NumIn({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return <Input type="number" min={1} max={150} className="w-20 py-1" value={value || ""} aria-label={label}
    onChange={(e) => onChange(Math.max(0, Math.floor(Number(e.target.value))))} />;
}

function CadernoCard({ v, set, fixed }: { v: EvalForm; set: (v: EvalForm) => void; fixed?: boolean }) {
  const sections = v.sections ?? [];
  const pick = (area: string | null) => {
    if (!area) return set({ ...v, area: "", sections: [] });
    const c = CADERNOS.find((x) => x.area === area)!;
    const s = c.sections.map((x) => ({ ...x }));
    set({
      ...v, area, subject: area, sections: s, numQuestions: totalQuestions(s), scaleMode: "normalized", scaleMax: 10, rounding: "half_step",
      title: v.title.trim() ? v.title : `Avaliação Bimestral - ${area}`,
    });
  };
  const put = (s: Section[]) => set({ ...v, sections: s, numQuestions: totalQuestions(s) || v.numQuestions });
  const change = (i: number, patch: Partial<Section>) => put(sections.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: number) => {
    const s = [...sections];
    [s[i], s[i + d]] = [s[i + d], s[i]];
    put(resequence(s));
  };
  const add = () => {
    const last = totalQuestions(sections);
    put([...sections, { name: "", from: last + 1, to: last + 5 }]);
  };
  const problem = validateSections(sections);
  const choices = [...CADERNOS.map((c) => ({ area: c.area, n: totalQuestions(c.sections) })), { area: null, n: 0 }];
  const shown = fixed ? sectionRanges(sections) : sections.map((s) => ({ ...s, count: s.to - s.from + 1 }));
  return (
    <Card title="Caderno de prova">
      {fixed ? (
        <p className="mb-3 text-sm text-gray-600">
          {sections.length ? <>Os intervalos de cada disciplina foram definidos pela coordenação e não podem mais mudar.</> : <>Avaliação de uma disciplina só, sem divisão por disciplina.</>}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {choices.map((c) => {
              const on = c.area ? v.area === c.area : !sections.length;
              return (
                <button type="button" key={c.area ?? "avulsa"} onClick={() => pick(c.area)}
                  className={cx("rounded-lg px-3 py-2 text-left text-sm ring-1", on ? "bg-marca-600 text-white ring-marca-700" : "bg-white text-gray-700 ring-gray-300 hover:bg-gray-50")}>
                  <span className="block font-medium">{c.area ?? "Prova avulsa"}</span>
                  <span className="text-xs opacity-80">{c.area ? `${c.n} questões` : "Sem divisão por disciplina"}</span>
                </button>
              );
            })}
          </div>
          {sections.length > 0 && (
            <p className="mt-3 text-xs text-gray-500">
              Informe de qual questão até qual questão vai cada disciplina neste caderno (a ordem muda de uma prova para outra). As setas trocam a
              ordem e refazem os intervalos em sequência. Depois que os cartões forem gerados, os intervalos ficam fixos.
            </p>
          )}
        </>
      )}
      {sections.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr><th className="px-3 py-2 text-left font-medium">Disciplina</th><th className="px-3 py-2 text-left font-medium">Da questão</th><th className="px-3 py-2 text-left font-medium">Até a questão</th><th className="px-3 py-2 text-left font-medium">Questões</th>{!fixed && <th />}</tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((r, i) => (
                <tr key={i}>
                  <td className="min-w-[10rem] px-3 py-1.5">{fixed ? r.name : <Input className="py-1" value={r.name} onChange={(e) => change(i, { name: e.target.value })} aria-label={`Nome da disciplina ${i + 1}`} />}</td>
                  <td className="px-3 py-1.5">{fixed ? r.from : <NumIn value={r.from} onChange={(n) => change(i, { from: n })} label={`${r.name}: da questão`} />}</td>
                  <td className="px-3 py-1.5">{fixed ? r.to : <NumIn value={r.to} onChange={(n) => change(i, { to: n })} label={`${r.name}: até a questão`} />}</td>
                  <td className="px-3 py-1.5 tabular-nums text-gray-600">{r.count > 0 ? r.count : "-"}</td>
                  {!fixed && (
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      <button type="button" className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Subir ${r.name}`}><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30" disabled={i === sections.length - 1} onClick={() => move(i, 1)} aria-label={`Descer ${r.name}`}><ArrowDown className="h-4 w-4" /></button>
                      <button type="button" className="rounded p-1 text-gray-500 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-30" disabled={sections.length === 1} onClick={() => put(sections.filter((_, j) => j !== i))} aria-label={`Remover ${r.name}`}><X className="h-4 w-4" /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-gray-50"><tr><td className="px-3 py-2 font-medium" colSpan={3}>Total de questões</td><td className="px-3 py-2 font-semibold">{totalQuestions(sections)}</td>{!fixed && <td />}</tr></tfoot>
          </table>
        </div>
      )}
      {!fixed && problem && <div className="mt-3"><Alert tone="amber">{problem}</Alert></div>}
      {!fixed && sections.length > 0 && (
        <Button variant="ghost" size="sm" className="mt-2" icon={<Plus className="h-4 w-4" />} onClick={add}>Adicionar disciplina</Button>
      )}
    </Card>
  );
}

export function EvaluationFields({ v, set, locked, fixed }: { v: EvalForm; set: (v: EvalForm) => void; locked?: boolean; fixed?: boolean }) {
  const hasSections = !!v.sections?.length;
  const classes = useLiveQuery(() => db.classrooms.orderBy("order").toArray(), []);
  const counts = useLiveQuery(async () => {
    const m: Record<string, number> = {};
    await db.students.each((s) => { if (s.active) m[s.classroomId] = (m[s.classroomId] ?? 0) + 1; });
    return m;
  }, []);
  const subjects = useLiveQuery(async () => [...new Set((await db.evaluations.toArray()).map((e) => e.subject).filter(Boolean))], []);
  const [advanced, setAdvanced] = useState(false);
  const up = <K extends keyof EvalForm>(k: K) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    set({ ...v, [k]: typeof EMPTY_FORM[k] === "number" ? Number(e.target.value) : e.target.value });

  return (
    <div className="space-y-4">
      <CadernoCard v={v} set={set} fixed={fixed || locked} />
      <Card>
        <div className="grid gap-5 md:grid-cols-2">
          <Field label="Nome da avaliação" className="md:col-span-2">
            <Input value={v.title} onChange={up("title")} placeholder="Ex.: Avaliação Bimestral de Matemática" autoFocus />
          </Field>
          <Field label="Turmas" className="md:col-span-2" hint="A mesma prova pode ser aplicada em várias turmas.">
            <div className="flex flex-wrap gap-2">
              {classes?.map((c) => {
                const on = v.classroomIds.includes(c.id);
                return (
                  <button type="button" key={c.id} onClick={() => set({ ...v, classroomIds: on ? v.classroomIds.filter((x) => x !== c.id) : [...v.classroomIds, c.id] })}
                    className={cx("rounded-full px-3 py-1.5 text-sm ring-1", on ? "bg-marca-600 text-white ring-marca-700" : "bg-white text-gray-700 ring-gray-300 hover:bg-gray-50")}>
                    {c.name} <span className="opacity-70">({counts?.[c.id] ?? 0})</span>
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label="Quantidade de questões" hint={hasSections ? "Até a última questão das disciplinas." : undefined}>
            {hasSections ? <Input value={v.numQuestions} disabled className="w-24" /> : <div className="flex gap-2">
              <Input type="number" min={1} max={150} value={v.numQuestions} disabled={locked} className="w-24" onChange={up("numQuestions")} />
              {PRESETS.map((p) => (
                <button type="button" disabled={locked} key={p} onClick={() => set({ ...v, numQuestions: p })}
                  className={cx("rounded-lg px-3 text-sm ring-1", v.numQuestions === p ? "bg-gray-800 text-white ring-gray-800" : "ring-gray-300 hover:bg-gray-50", locked && "opacity-50")}>{p}</button>
              ))}
            </div>}
          </Field>
          <Field label="Alternativas por questão">
            <Select value={v.numAlternatives} disabled={locked} onChange={up("numAlternatives")}>
              {[2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n} (A-{"ABCDEFGH"[n - 1]})</option>)}
            </Select>
          </Field>
          <Field label={hasSections ? "Área de conhecimento" : "Disciplina (opcional)"}>
            <Input list="subjects" value={v.subject ?? ""} onChange={up("subject")} placeholder="Matemática" />
            <datalist id="subjects">{subjects?.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
          <Field label="Data (opcional)"><Input type="date" value={v.appliedOn ?? ""} onChange={up("appliedOn")} /></Field>
        </div>
        {locked && <div className="mt-4"><Alert tone="amber">Os cartões já foram gerados: a quantidade de questões e de alternativas não pode mais mudar. Duplique a avaliação se precisar.</Alert></div>}
        <p className="mt-4 text-xs text-gray-500">Padrão da escola: nota de 0 a 10 pela tabela de acertos (acertos divididos pelo total de questões, vezes 10, arredondado para o 0,5 mais próximo), todas as questões com o mesmo valor. Nos cadernos, cada disciplina tem a sua nota pela mesma tabela.</p>
      </Card>
      <button type="button" onClick={() => setAdvanced(!advanced)} className="flex items-center gap-1 text-sm font-medium text-gray-600 hover:text-gray-900">
        <ChevronDown className={cx("h-4 w-4 transition", advanced && "rotate-180")} /> Opções avançadas (escala da nota, arredondamento, instruções)
      </button>
      {advanced && (
        <Card>
          <div className="grid gap-4 md:grid-cols-4">
            <Field label="Escala da nota">
              <Select value={v.scaleMode === "points" ? "points" : String(v.scaleMax)} onChange={(e) => {
                const val = e.target.value;
                if (val === "points") set({ ...v, scaleMode: "points" });
                else if (val === "custom") set({ ...v, scaleMode: "normalized", scaleMax: [10, 100].includes(v.scaleMax) ? 20 : v.scaleMax });
                else set({ ...v, scaleMode: "normalized", scaleMax: Number(val) });
              }}>
                <option value="10">0 a 10</option>
                <option value="100">0 a 100</option>
                <option value="points">Soma dos pontos</option>
                {v.scaleMode === "normalized" && ![10, 100].includes(v.scaleMax) && <option value={String(v.scaleMax)}>0 a {v.scaleMax}</option>}
                <option value="custom">Outra...</option>
              </Select>
            </Field>
            {v.scaleMode === "normalized" && ![10, 100].includes(v.scaleMax) && <Field label="Nota máxima"><Input type="number" min={1} value={v.scaleMax} onChange={up("scaleMax")} /></Field>}
            <Field label="Casas decimais"><Select value={v.decimals} onChange={up("decimals")}>{[0, 1, 2].map((d) => <option key={d} value={d}>{d}</option>)}</Select></Field>
            <Field label="Arredondamento">
              <Select value={v.rounding} onChange={up("rounding")}>
                {Object.entries(ROUNDING_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Questão anulada">
              <Select value={v.annulledPolicy} onChange={up("annulledPolicy")}>
                <option value="award">Todos ganham o ponto</option>
                <option value="exclude">Sai do total</option>
              </Select>
            </Field>
            <Field label="Instruções extras no cartão" className="md:col-span-3" hint="Até 180 caracteres.">
              <Textarea rows={1} maxLength={180} value={v.instructions ?? ""} onChange={up("instructions")} />
            </Field>
          </div>
          <p className="mt-3 text-xs text-gray-500">Valores diferentes por questão são definidos no gabarito.</p>
        </Card>
      )}
    </div>
  );
}

export function validateForm(v: EvalForm): string | null {
  if (v.title.trim().length < 3) return "Informe o nome da avaliação.";
  if (!v.classroomIds.length) return "Selecione ao menos uma turma.";
  const sec = validateSections(v.sections, v.sections?.length ? v.numQuestions : undefined);
  if (sec) return sec;
  try {
    computeLayout(v.numQuestions, v.numAlternatives);
  } catch (e) {
    return (e as Error).message;
  }
  return null;
}

export default function EvaluationForm() {
  const nav = useNavigate();
  const t = useToast();
  const mode = useMode();
  const [params] = useSearchParams();
  const [v, setV] = useState<EvalForm>(EMPTY_FORM);
  const [doPortal, setDoPortal] = useState<ProvaPreparada | null>(null);
  const problem = validateForm(v);
  // o gabarito do Portal só vale se a quantidade de questões continuar a mesma da prova
  const keyDoPortal = doPortal && doPortal.key.length === v.numQuestions ? doPortal.key : null;
  const save = async () => {
    const id = newId();
    const at = now();
    const origem = doPortal ? `Avaliação criada a partir da prova "${doPortal.pacote.prova.titulo}" do Portal${keyDoPortal ? ", com o gabarito do caderno impresso" : ""}` : "Avaliação criada";
    await db.evaluations.add({
      ...formToEval(v), id, key: keyDoPortal, createdAt: at, history: [{ at, text: origem }],
      portalProvaId: doPortal?.pacote.prova.id,
    });
    t.ok(keyDoPortal ? "Avaliação criada com o gabarito do Portal. Agora gere os cartões." : "Avaliação criada. Agora informe o gabarito.");
    nav(`/avaliacoes/${id}?aba=${keyDoPortal ? "cartoes" : "gabarito"}`);
  };
  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/" className="mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" /> Avaliações</Link>
      <PageHeader title="Nova avaliação" />
      {mode === "professor" && (
        <div className="mb-4">
          <Alert tone="amber" title="Este aparelho está no modo Professor">
            Os cartões são gerados no modo Coordenação. <button className="font-medium underline" onClick={() => setMode("coordenacao")}>Usar o modo Coordenação neste aparelho</button>
          </Alert>
        </div>
      )}
      <div className="mb-4">
        <PortalImportCard vinculada={doPortal} abrirComId={params.get("portal")}
          onPronta={(p) => { setDoPortal(p); setV({ ...EMPTY_FORM, ...p.campos, sections: p.campos.sections ?? [], classroomIds: p.classroomIds }); }}
          onDesvincular={() => { setDoPortal(null); setV(EMPTY_FORM); }} />
      </div>
      {doPortal && !keyDoPortal && <div className="mb-4"><Alert tone="amber">A quantidade de questões mudou: o gabarito do Portal não será usado. Informe o gabarito depois de criar.</Alert></div>}
      <EvaluationFields v={v} set={setV} />
      <div className="mt-6 flex items-center justify-end gap-3">
        {problem && <span className="text-xs text-gray-500">{problem}</span>}
        <Button onClick={save} disabled={!!problem}>Criar avaliação</Button>
      </div>
    </div>
  );
}
