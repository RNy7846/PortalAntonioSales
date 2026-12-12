import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ScanLine, Save } from "lucide-react";
import { db, type Evaluation, type KeyItem } from "../../db/db";
import { addHistory } from "../../services/actions";
import { readImageOnce } from "../../services/processing";
import { MASK_PREFIX, maskPayload, parseToken } from "../../domain/qr";
import { sectionRanges } from "../../domain/cadernos";
import { Alert, Button, Card, Field, Input, Table, cx, td, th, useToast } from "../../components/ui";

type Row = { q: number; correct: string[]; weight: number; annulled: boolean };

export default function AnswerKeyStep({ ev }: { ev: Evaluation }) {
  const t = useToast();
  const letters = "ABCDEFGH".slice(0, ev.numAlternatives).split("");
  const fromKey = (k: KeyItem[] | null): Row[] =>
    Array.from({ length: ev.numQuestions }, (_, i) => {
      const it = k?.find((x) => x.q === i + 1);
      return { q: i + 1, correct: it ? it.correct.split(",").filter(Boolean) : [], weight: it?.weight ?? 1, annulled: it?.annulled ?? false };
    });
  const [rows, setRows] = useState<Row[]>(() => fromKey(ev.key));
  const [seq, setSeq] = useState("");
  const [dirty, setDirty] = useState(false);
  const [reading, setReading] = useState(false);
  const [check, setCheck] = useState<number[]>([]);
  const maskRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!dirty) setRows(fromKey(ev.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev.key, ev.numQuestions]);

  const edit = (f: (r: Row[]) => Row[]) => {
    setRows(f);
    setDirty(true);
  };
  const toggle = (q: number, l: string, multi: boolean) =>
    edit((rs) => rs.map((r) => (r.q !== q ? r : { ...r, correct: multi ? (r.correct.includes(l) ? r.correct.filter((x) => x !== l) : [...r.correct, l].sort()) : r.correct.length === 1 && r.correct[0] === l ? [] : [l] })));
  const applySeq = () => {
    const s = seq.toUpperCase().replace(/[^A-H]/g, "");
    edit((rs) => rs.map((r, i) => (s[i] && letters.includes(s[i]) ? { ...r, correct: [s[i]] } : r)));
  };
  const readMask = async (file?: File) => {
    if (!file) return;
    setReading(true);
    try {
      const res = await readImageOnce(file, ev);
      if (!res.ok) throw new Error(res.message);
      if (res.qrText && parseToken(res.qrText)) throw new Error("Esta é a foto de um cartão de estudante. Fotografe a máscara do gabarito.");
      if (res.qrText?.startsWith(MASK_PREFIX) && res.qrText !== maskPayload(ev.id)) throw new Error("Esta máscara é de outra avaliação.");
      const doubt = res.answers.filter((a) => a.needsReview || !a.detected).map((a) => a.q);
      edit((rs) => rs.map((r) => {
        const a = res.answers.find((x) => x.q === r.q);
        return a && a.detected ? { ...r, correct: a.detected.split(",").filter((l) => letters.includes(l)) } : r;
      }));
      setCheck(doubt);
      if (!res.qrText) t.warn("O QR Code da máscara não foi lido. Confira se a foto é da máscara desta avaliação.");
      t.ok(doubt.length ? "Máscara lida. Confira as questões destacadas e salve." : "Máscara lida. Confira e clique em Salvar gabarito.");
    } catch (e) {
      t.err(e);
    } finally {
      setReading(false);
    }
  };
  const starts = new Map(sectionRanges(ev.sections).map((r) => [r.from, r]));
  const missing = rows.filter((r) => !r.annulled && !r.correct.length).length;
  const total = useMemo(() => rows.filter((r) => !r.annulled).reduce((a, r) => a + (Number(r.weight) || 0), 0), [rows]);

  const save = async () => {
    const corrected = await db.scans.where("evaluationId").equals(ev.id).filter((s) => ["read", "reviewed", "needs_review"].includes(s.status)).count();
    if (ev.key && corrected && !confirm(`Já existem ${corrected} cartão(ões) corrigido(s). As notas serão recalculadas com o novo gabarito. Continuar?`)) return;
    if (total <= 0) return t.err(new Error("A soma dos valores das questões válidas deve ser maior que zero."));
    await db.evaluations.update(ev.id, { key: rows.map((r) => ({ q: r.q, correct: r.correct.join(","), weight: Number(r.weight) || 0, annulled: r.annulled })) });
    await addHistory(ev.id, ev.key ? "Gabarito alterado (notas recalculadas)" : "Gabarito cadastrado");
    setDirty(false);
    setCheck([]);
    t.ok(ev.key ? "Gabarito atualizado. As notas foram recalculadas." : "Gabarito salvo.");
  };

  return (
    <Card title="Respostas corretas" actions={<Button icon={<Save className="h-4 w-4" />} onClick={save} disabled={missing > 0 || !dirty}>{ev.key && !dirty ? "Salvo" : "Salvar gabarito"}</Button>}>
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-gray-50 p-3">
        <Button variant="secondary" icon={<ScanLine className="h-4 w-4" />} loading={reading} onClick={() => maskRef.current?.click()}>Ler a máscara</Button>
        <span className="text-xs text-gray-500">Fotografe a máscara do gabarito (a folha que vem antes dos cartões, com as respostas certas pintadas) e confira o resultado antes de salvar.</span>
        <input ref={maskRef} type="file" accept="image/*" className="hidden" onChange={(e) => { readMask(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {check.length > 0 && <div className="mb-4"><Alert tone="amber">Confira na máscara as questões {check.join(", ")}: marcação fraca, dupla ou em branco.</Alert></div>}
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Field label="Preenchimento rápido" hint={`Digite as respostas em sequência, ex.: ${"ACEBDABCDE".slice(0, Math.min(10, ev.numQuestions))}`} className="flex-1">
          <Input value={seq} onChange={(x) => setSeq(x.target.value)} placeholder="ACEBD..." />
        </Field>
        <Button variant="secondary" onClick={applySeq} disabled={!seq}>Aplicar</Button>
      </div>
      <p className="mb-3 text-xs text-gray-500">
        Clique na alternativa correta. <b>Ctrl+clique</b> aceita mais de uma resposta. Total de pontos: <b>{total.toLocaleString("pt-BR")}</b>
        {missing > 0 && <span className="text-amber-700"> · faltam {missing} questão(ões)</span>}
      </p>
      <div className="max-h-[60vh] overflow-auto rounded-lg border border-gray-200">
        <Table>
          <thead className="sticky top-0"><tr><th className={th}>Questão</th><th className={th}>Resposta correta</th><th className={th}>Valor</th><th className={th}>Anulada</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((r) => (
              <Fragment key={r.q}>
              {starts.has(r.q) && (
                <tr className="bg-gray-100"><td colSpan={4} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-gray-600">
                  {starts.get(r.q)!.name} <span className="font-normal normal-case">(questões {starts.get(r.q)!.from} a {starts.get(r.q)!.to})</span>
                </td></tr>
              )}
              <tr className={r.annulled ? "bg-gray-50 opacity-70" : check.includes(r.q) ? "bg-amber-50" : ""}>
                <td className={td + " font-semibold tabular-nums"}>{String(r.q).padStart(2, "0")}</td>
                <td className={td}>
                  <div className="flex gap-1">
                    {letters.map((l) => (
                      <button key={l} type="button" disabled={r.annulled} onClick={(x) => toggle(r.q, l, x.ctrlKey || x.metaKey)}
                        className={cx("h-8 w-8 rounded-full text-sm font-semibold ring-1 transition", r.correct.includes(l) ? "bg-marca-600 text-white ring-marca-700" : "bg-white text-gray-600 ring-gray-300 hover:bg-marca-50")}>{l}</button>
                    ))}
                  </div>
                </td>
                <td className={td + " w-28"}><Input type="number" step="0.25" min={0} className="py-1" value={r.weight} onChange={(x) => edit((rs) => rs.map((y) => (y.q === r.q ? { ...y, weight: Number(x.target.value) } : y)))} /></td>
                <td className={td}><input type="checkbox" checked={r.annulled} onChange={(x) => edit((rs) => rs.map((y) => (y.q === r.q ? { ...y, annulled: x.target.checked } : y)))} aria-label={`Anular questão ${r.q}`} /></td>
              </tr>
              </Fragment>
            ))}
          </tbody>
        </Table>
      </div>
      <p className="mt-3 text-xs text-gray-500">O gabarito pode ser corrigido depois: as notas são recalculadas automaticamente e a alteração fica no histórico.</p>
    </Card>
  );
}
