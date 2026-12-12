// "Trazer prova do Portal": escolhe uma prova aprovada e preenche a nova avaliação com o gabarito impresso,
// as disciplinas e as turmas (com os alunos da lista oficial). A avaliação avulsa continua igual a antes.
import { useEffect, useState } from "react";
import { CloudDownload, Link2, RefreshCw } from "lucide-react";
import type { ProvaPortal } from "../portal/portal";
import { prepararProvaDoPortal, provasDoPortal, type ProvaPreparada } from "../services/portal";
import { fmtDate } from "../lib/format";
import { Alert, Badge, Button, Card, Empty, Modal, Spinner, useToast } from "./ui";

export function PortalImportCard({ vinculada, onPronta, onDesvincular, abrirComId }: {
  vinculada: ProvaPreparada | null;
  onPronta: (p: ProvaPreparada) => void;
  onDesvincular: () => void;
  abrirComId?: string | null;
}) {
  const t = useToast();
  const [aberto, setAberto] = useState(false);
  const [provas, setProvas] = useState<ProvaPortal[] | null>(null);
  const [carregando, setCarregando] = useState<string | null>(null);

  const listar = async () => {
    setProvas(null);
    try {
      setProvas(await provasDoPortal());
    } catch (e) {
      t.err(e);
      setProvas([]);
    }
  };
  const escolher = async (id: string) => {
    setCarregando(id);
    try {
      const p = await prepararProvaDoPortal(id);
      onPronta(p);
      setAberto(false);
      t.ok(`Prova trazida do Portal: ${p.pacote.prova.titulo}. Confira e crie a avaliação.`);
    } catch (e) {
      t.err(e);
    } finally {
      setCarregando(null);
    }
  };

  // link "Gerar cartões" do Portal abre direto com a prova
  useEffect(() => {
    if (abrirComId) escolher(abrirComId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrirComId]);

  if (vinculada) {
    const p = vinculada.pacote;
    const disc = p.questoes.filter((q) => q.tipo !== "objetiva").length;
    return (
      <Card title={<span className="flex items-center gap-2"><Link2 className="h-4 w-4 text-marca-700" /> Prova do Portal</span>}
        actions={<Button variant="ghost" size="sm" onClick={onDesvincular}>Fazer avulsa</Button>}>
        <p className="text-sm text-gray-700"><b>{p.prova.titulo}</b> · {p.prova.serie} · {p.prova.bimestre}</p>
        <p className="mt-1 text-sm text-gray-600">
          {p.questoes.length} {p.questoes.length === 1 ? "questão" : "questões"}{disc ? ` (${disc} discursiva${disc > 1 ? "s" : ""})` : ""}, gabarito do caderno impresso
          {p.prova.embaralhar_alternativas ? " com as alternativas embaralhadas" : ""}. Turmas {p.turmas.map((x) => `${x.nome} (${x.alunos.length} alunos)`).join(", ")}.
        </p>
        {vinculada.alunos.novos + vinculada.alunos.atualizados > 0 && (
          <p className="mt-1 text-xs text-gray-500">Lista de alunos atualizada pelo Portal: {vinculada.alunos.novos} novo(s), {vinculada.alunos.atualizados} atualizado(s).</p>
        )}
        {vinculada.avisos.map((a) => <div key={a} className="mt-3"><Alert tone="amber">{a}</Alert></div>)}
      </Card>
    );
  }

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-gray-800">A prova foi montada no Portal?</p>
            <p className="text-xs text-gray-500">Traga o gabarito impresso, as disciplinas e os alunos das turmas sem digitar nada. Para uma prova feita fora do Portal, preencha abaixo (avaliação avulsa).</p>
          </div>
          <Button icon={<CloudDownload className="h-4 w-4" />} loading={!!carregando && !aberto} onClick={() => { setAberto(true); listar(); }}>Trazer prova do Portal</Button>
        </div>
      </Card>
      <Modal open={aberto} onClose={() => setAberto(false)} title="Provas aprovadas no Portal" wide
        footer={<Button variant="ghost" icon={<RefreshCw className="h-4 w-4" />} onClick={listar}>Atualizar lista</Button>}>
        {!provas ? <Spinner /> : !provas.length ? (
          <Empty title="Nenhuma prova disponível">
            Aparecem aqui as provas <b>aprovadas para impressão</b> ou <b>impressas</b> que você pode corrigir: todas para a Coordenação; as da sua área e as suas para professores e PCAs.
          </Empty>
        ) : (
          <ul className="divide-y divide-gray-100">
            {provas.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900">{p.titulo}</p>
                  <p className="text-xs text-gray-500">
                    {p.area} · {p.serie} · {p.turmas.join(", ") || "sem turma"} · {p.bimestre}{p.data_aplicacao ? ` · ${fmtDate(p.data_aplicacao)}` : ""}
                    {p.tipo_caderno === "Area_Consolidada" ? " · caderno da área" : ` · ${p.autor_nome}`}
                  </p>
                </div>
                <Badge tone={p.status === "Impressa" ? "green" : "blue"}>{p.status}</Badge>
                <Button size="sm" loading={carregando === p.id} disabled={!!carregando} onClick={() => escolher(p.id)}>Usar esta prova</Button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
