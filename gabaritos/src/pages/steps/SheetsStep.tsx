import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Download, FileText, Printer, RefreshCw, Search } from "lucide-react";
import { db, type Evaluation, type Sheet } from "../../db/db";
import { formatShortCode } from "../../domain/qr";
import { ACTIVE } from "../../domain/results";
import { ensureSheets, reissueSheet, sheetsPdf } from "../../services/actions";
import { Alert, Badge, Button, Card, Empty, Input, Modal, Spinner, Table, saveBlob, td, th, useToast } from "../../components/ui";
import { useClassroom } from "../../components/EvalSteps";
import { fileBase } from "../../domain/exportGrades";

export default function SheetsStep({ ev }: { ev: Evaluation }) {
  const t = useToast();
  const { classroomIds, select, label, loading } = useClassroom(ev);
  const data = useLiveQuery(async () => {
    const sheets = (await db.sheets.where("evaluationId").equals(ev.id).toArray()).filter((s) => !s.revokedAt && classroomIds.includes(s.classroomId));
    const corrected = new Set((await db.scans.where("evaluationId").equals(ev.id).toArray()).filter((s) => s.sheetId && ACTIVE.includes(s.status)).map((s) => s.sheetId));
    const students = (await db.students.where("classroomId").anyOf(classroomIds).toArray()).filter((s) => s.active).length;
    sheets.sort((a, b) => a.classroomName.localeCompare(b.classroomName) || a.studentName.localeCompare(b.studentName, "pt-BR"));
    return { sheets, corrected, students };
  }, [ev.id, classroomIds.join()]);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [reissue, setReissue] = useState<Sheet | null>(null);

  if (loading || !data) return <Spinner />;
  const { sheets, corrected, students } = data;
  const missing = students - sheets.length;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      t.err(e);
    } finally {
      setBusy(null);
    }
  };
  const generate = () => run("gen", async () => {
    const n = await ensureSheets(ev, classroomIds);
    t.ok(n ? `${n} cartão(ões) gerado(s).` : "Todos os estudantes já têm cartão.");
  });
  const pdf = (list: Sheet[], name: string, opts: { withCover?: boolean; coverOnly?: boolean } = {}, key = "pdf") =>
    run(key, async () => saveBlob(await sheetsPdf(ev, list, opts), name));
  const base = fileBase(ev, label).replace(/^notas_/, "");
  const list = sheets.filter((s) => !filter || (s.studentName + s.registration + s.shortCode).toLowerCase().includes(filter.toLowerCase().replace("-", "")));

  return (
    <div className="space-y-6">
      {students === 0 && <Alert tone="amber" title="Nenhum estudante nesta(s) turma(s)">Cadastre os estudantes em Turmas antes de gerar os cartões.</Alert>}
      <Card title={`Cartões-resposta: ${label}`} actions={select}>
        {!sheets.length ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <Printer className="h-10 w-10 text-gray-300" />
            <p className="text-sm text-gray-600">Gere um cartão para cada estudante, com o nome e um QR Code de identificação.</p>
            <Button icon={<Printer className="h-4 w-4" />} onClick={generate} loading={busy === "gen"} disabled={!students}>Gerar cartões ({students})</Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Button icon={<Download className="h-4 w-4" />} loading={busy === "pdf"} onClick={() => pdf(sheets, `cartoes_${base}.pdf`, { withCover: true })}>Baixar PDF para imprimir ({sheets.length})</Button>
              <Button variant="secondary" icon={<FileText className="h-4 w-4" />} loading={busy === "cover"} onClick={() => pdf(sheets, `folha_da_turma_${base}.pdf`, { coverOnly: true }, "cover")}>Só a folha da turma e a máscara</Button>
              {missing > 0 && <Button variant="secondary" onClick={generate} loading={busy === "gen"}>Gerar para {missing} estudante(s) novo(s)</Button>}
            </div>
            <div className="mt-3 space-y-1 text-xs text-gray-500">
              <p>Imprima em A4, escala 100% ("tamanho real"), sem ajustar à página. Baixar de novo não muda os QR Codes.</p>
              <p>Cada turma começa pela <b>folha da turma</b> e pela <b>máscara do gabarito</b>, que vão para o professor junto com os cartões. O professor lê a folha da turma com a câmera e o aparelho dele já reconhece os cartões. {ev.key ? "O gabarito cadastrado vai junto e a máscara sai preenchida." : "Sem gabarito cadastrado, a máscara sai em branco para o professor preencher."}</p>
              <p>Se mudar o gabarito ou emitir nova via depois de imprimir, baixe de novo só a folha da turma e a máscara.</p>
            </div>
          </>
        )}
      </Card>
      {sheets.length > 0 && (
        <Card title={`${sheets.length} cartão(ões)`} padded={false}
          actions={<div className="relative"><Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-gray-400" /><Input className="w-56 py-1.5 pl-8" placeholder="Buscar estudante..." value={filter} onChange={(x) => setFilter(x.target.value)} /></div>}>
          {!list.length ? <Empty title="Nenhum cartão encontrado" /> : (
            <Table>
              <thead><tr><th className={th}>Estudante</th><th className={th}>Turma</th><th className={th}>Código</th><th className={th}>Situação</th><th className={th}></th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {list.map((s) => (
                  <tr key={s.id} className="hover:bg-gray-50">
                    <td className={td}>{s.studentName}{s.registration && <span className="block text-xs text-gray-500">{s.registration}</span>}</td>
                    <td className={td}>{s.classroomName}</td>
                    <td className={td + " font-mono text-xs"}>{formatShortCode(s.shortCode)}</td>
                    <td className={td}>{corrected.has(s.id) ? <Badge tone="green">Corrigido</Badge> : <Badge>Aguardando foto</Badge>}</td>
                    <td className={td + " whitespace-nowrap text-right"}>
                      <Button size="sm" variant="ghost" icon={<Printer className="h-4 w-4" />} onClick={() => pdf([s], `cartao_${s.studentName.replace(/\s+/g, "_")}.pdf`)}>Reimprimir</Button>
                      {!corrected.has(s.id) && <Button size="sm" variant="ghost" icon={<RefreshCw className="h-4 w-4" />} onClick={() => setReissue(s)} title="Use se o cartão foi perdido">Nova via</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}
      <Modal open={!!reissue} onClose={() => setReissue(null)} title="Emitir nova via"
        footer={<><Button variant="secondary" onClick={() => setReissue(null)}>Cancelar</Button>
          <Button variant="danger" onClick={() => run("re", async () => { await reissueSheet(reissue!); setReissue(null); t.ok("Nova via criada. O cartão anterior deixou de valer."); })}>Cancelar o cartão atual e criar outro</Button></>}>
        <p className="text-sm text-gray-600">Use só se o cartão de <b>{reissue?.studentName}</b> foi perdido ou danificado. O cartão atual deixará de ser aceito; depois baixe e imprima a nova via.</p>
      </Modal>
    </div>
  );
}
