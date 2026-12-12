import { normalizeSections } from "../../domain/cadernos";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Copy, History, ImageOff, Save, Trash2 } from "lucide-react";
import { db, newId, now, type Evaluation } from "../../db/db";
import { fmtDateTime } from "../../lib/format";
import { addHistory, deleteEvaluation, purgePhotos } from "../../services/actions";
import { Button, Card, useToast } from "../../components/ui";
import { EvaluationFields, formToEval, validateForm, type EvalForm } from "../EvaluationForm";
import { useMode } from "../../components/mode";

export default function AdjustStep({ ev }: { ev: Evaluation }) {
  const t = useToast();
  const nav = useNavigate();
  const teacher = useMode() === "professor";
  const locked = (useLiveQuery(() => db.sheets.where("evaluationId").equals(ev.id).count(), [ev.id]) ?? 0) > 0;
  const [v, setV] = useState<EvalForm>({
    title: ev.title, subject: ev.subject ?? "", area: ev.area ?? "", sections: normalizeSections(ev.sections) ?? [], appliedOn: ev.appliedOn ?? "", numQuestions: ev.numQuestions, numAlternatives: ev.numAlternatives,
    instructions: ev.instructions ?? "", scaleMode: ev.scaleMode, scaleMax: ev.scaleMax, decimals: ev.decimals, rounding: ev.rounding,
    annulledPolicy: ev.annulledPolicy, classroomIds: ev.classroomIds,
  });
  const problem = validateForm(v);

  const save = async () => {
    const structural = v.numQuestions !== ev.numQuestions || v.numAlternatives !== ev.numAlternatives;
    const fixedNow = locked || teacher;
    const data = formToEval(v);
    // a divisão por disciplina é da coordenação e fica fixa depois dos cartões
    if (fixedNow) Object.assign(data, { area: ev.area, sections: ev.sections });
    if (structural && locked) return t.err(new Error("Os cartões já foram gerados; duplique a avaliação para mudar a estrutura."));
    await db.evaluations.update(ev.id, { ...data, ...(structural ? { key: null } : {}) });
    await addHistory(ev.id, "Configuração alterada");
    t.ok(structural ? "Configuração salva. Refaça o gabarito, pois a quantidade de questões mudou." : "Configuração salva. As notas foram recalculadas.");
  };
  const duplicate = async () => {
    const id = newId();
    await db.evaluations.add({ ...ev, id, title: `${ev.title} (cópia)`, createdAt: now(), archived: false, importedAt: undefined, history: [{ at: now(), text: `Duplicada de "${ev.title}"` }] });
    t.ok("Avaliação duplicada (com o mesmo gabarito).");
    nav(`/avaliacoes/${id}?aba=gabarito`);
  };
  const remove = async () => {
    if (!confirm(`Excluir "${ev.title}" com cartões, fotos e notas? Esta ação não pode ser desfeita. (Dica: baixe a planilha e um backup antes.)`)) return;
    await deleteEvaluation(ev);
    t.ok("Avaliação excluída.");
    nav("/");
  };
  const photos = async () => {
    if (!confirm("Apagar as fotos desta avaliação? As respostas lidas e as notas continuam guardadas.")) return;
    const n = await purgePhotos(ev.id);
    await addHistory(ev.id, "Fotos apagadas");
    t.ok(`Fotos de ${n} leitura(s) apagadas.`);
  };

  return (
    <div className="space-y-6">
      <EvaluationFields v={v} set={setV} locked={locked} fixed={teacher} />
      <div className="flex items-center justify-end gap-3">
        {problem && <span className="text-xs text-gray-500">{problem}</span>}
        <Button icon={<Save className="h-4 w-4" />} onClick={save} disabled={!!problem}>Salvar alterações</Button>
      </div>
      <Card title="Outras ações">
        <div className="flex flex-wrap gap-2">
          {!teacher && <Button variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={duplicate}>Duplicar avaliação</Button>}
          <Button variant="secondary" icon={<ImageOff className="h-4 w-4" />} onClick={photos}>Apagar fotos</Button>
          <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={remove}>Excluir avaliação</Button>
        </div>
        {!teacher && <p className="mt-2 text-xs text-gray-500">Duplicar serve para reaplicar a mesma prova ou mudar a quantidade de questões.</p>}
      </Card>
      <Card title={<span className="flex items-center gap-2"><History className="h-4 w-4" /> Histórico</span>}>
        <ul className="max-h-80 space-y-1 overflow-auto text-sm text-gray-600">
          {[...(ev.history ?? [])].reverse().map((h, i) => <li key={i}><span className="text-xs text-gray-400">{fmtDateTime(h.at)}</span> - {h.text}</li>)}
        </ul>
      </Card>
    </div>
  );
}
