import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowRight, BookOpenCheck, Camera, FileInput, FileUp, Plus } from "lucide-react";
import { db, type Evaluation, type Mode } from "../db/db";
import { fmtDate } from "../lib/format";
import { Alert, Badge, Button, Card, Empty, Modal, PageHeader, Spinner, useToast } from "../components/ui";
import { StepBar, countsFor, nextStep, stepDone, stepsFor, type Counts } from "../components/EvalSteps";
import { useMode } from "../components/mode";
import CoverScanner from "../components/CoverScanner";
import type { CoverData } from "../domain/cover";
import { importCover, readCoverFile } from "../services/cover";

export default function Home() {
  const mode = useMode();
  const t = useToast();
  const nav = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  const [choose, setChoose] = useState(false);
  const [camera, setCamera] = useState(false);
  const data = useLiveQuery(async () => {
    const evs = (await db.evaluations.orderBy("createdAt").reverse().toArray()).filter((e) => !e.archived);
    const classes = new Map((await db.classrooms.toArray()).map((c) => [c.id, c.name]));
    const counts = await Promise.all(evs.map(countsFor));
    const settings = await db.settings.get("app");
    const students = await db.students.count();
    return { evs, counts, classes, settings, students };
  }, []);
  if (!data) return <Spinner />;
  const { evs, counts, classes, settings, students } = data;
  const backupOld = evs.length > 0 && (!settings?.lastBackupAt || Date.now() - Date.parse(settings.lastBackupAt) > 14 * 864e5);
  const teacher = mode === "professor";

  const save = async (list: CoverData[]) => {
    let first: Awaited<ReturnType<typeof importCover>> | null = null;
    for (const d of list) {
      const r = await importCover(d);
      first ??= r;
      t.ok(`${r.isUpdate ? "Turma atualizada" : "Turma recebida"}: ${r.evaluation.title}, ${r.classroom} (${r.cards} cartões${r.withKey ? ", com gabarito" : ""}).`);
    }
    if (first) nav(`/avaliacoes/${first.evaluation.id}?aba=${first.evaluation.key ? "correcao" : "gabarito"}`);
  };
  const fromFile = async (f?: File) => {
    if (!f) return;
    setChoose(false);
    setReceiving("Abrindo o arquivo...");
    try {
      await save(await readCoverFile(f, setReceiving));
    } catch (e) {
      t.err(e);
    } finally {
      setReceiving(null);
    }
  };
  const receiveButton = (
    <Button icon={<FileInput className="h-4 w-4" />} loading={!!receiving} onClick={() => setChoose(true)}>Receber avaliação</Button>
  );

  return (
    <>
      <PageHeader
        title="Avaliações"
        subtitle={teacher
          ? "Leia a folha da turma entregue pela coordenação, corrija os cartões e baixe a planilha de notas."
          : "Crie a avaliação e imprima os cartões. A folha da turma, que vai junto, leva os dados para o aparelho do professor."}
        actions={teacher ? receiveButton : <Link to="/avaliacoes/nova"><Button icon={<Plus className="h-4 w-4" />}>Nova avaliação</Button></Link>}
      />
      {receiving && <div className="mb-4"><Alert tone="blue">{receiving}</Alert></div>}
      <input ref={fileRef} type="file" accept=".pdf,application/pdf,image/*" className="hidden" onChange={(e) => { fromFile(e.target.files?.[0]); e.target.value = ""; }} />
      <Modal open={choose} onClose={() => setChoose(false)} title="Receber avaliação">
        <p className="mb-4 text-sm text-gray-600">A coordenação entrega, junto com os cartões, a <b>folha da turma</b> (a página com vários QR Codes). Leia essa folha para o aparelho reconhecer a avaliação e os estudantes.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <button onClick={() => { setChoose(false); setCamera(true); }} className="flex flex-col items-start gap-1 rounded-lg border border-gray-200 p-4 text-left hover:border-marca-400">
            <span className="flex items-center gap-2 font-semibold text-gray-900"><Camera className="h-5 w-5 text-marca-700" /> Ler com a câmera</span>
            <span className="text-xs text-gray-500">Aponte para a folha da turma impressa.</span>
          </button>
          <button onClick={() => fileRef.current?.click()} className="flex flex-col items-start gap-1 rounded-lg border border-gray-200 p-4 text-left hover:border-marca-400">
            <span className="flex items-center gap-2 font-semibold text-gray-900"><FileUp className="h-5 w-5 text-marca-700" /> Abrir PDF ou foto</span>
            <span className="text-xs text-gray-500">O PDF dos cartões enviado pela coordenação, ou uma foto da folha da turma.</span>
          </button>
        </div>
      </Modal>
      {camera && <CoverScanner onClose={() => setCamera(false)} onRead={async (d) => { await save([d]); setCamera(false); }} />}
      {!teacher && students === 0 && (
        <div className="mb-4">
          <Alert tone="blue" title="Primeiro passo: cadastre os estudantes">
            As turmas 1º, 2º e 3º ano (A, B e C) já estão criadas. Em <Link to="/turmas" className="font-medium underline">Turmas</Link>, importe a planilha com os nomes ou digite-os.
          </Alert>
        </div>
      )}
      {backupOld && (
        <div className="mb-4">
          <Alert tone="amber" title="Faça um backup">
            Seus dados ficam apenas neste navegador. <Link to="/configuracoes" className="font-medium underline">Baixe um backup</Link> de vez em quando para não perder nada.
          </Alert>
        </div>
      )}
      {!evs.length ? (
        <Card>
          {teacher ? (
            <Empty icon={<FileInput className="h-10 w-10" />} title="Nenhuma avaliação recebida">
              <p className="mx-auto max-w-md text-sm text-gray-500">Junto com os cartões, a coordenação entrega a folha da turma (a página com vários QR Codes). Clique em Receber avaliação e leia essa folha com a câmera, ou abra o PDF dos cartões.</p>
              <div className="mt-3">{receiveButton}</div>
            </Empty>
          ) : (
            <Empty icon={<BookOpenCheck className="h-10 w-10" />} title="Nenhuma avaliação ainda">
              <div className="mt-2"><Link to="/avaliacoes/nova"><Button icon={<Plus className="h-4 w-4" />}>Criar a primeira avaliação</Button></Link></div>
            </Empty>
          )}
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {evs.map((e, i) => <EvalCard key={e.id} e={e} c={counts[i]} classes={classes} mode={mode} />)}
        </div>
      )}
    </>
  );
}

function EvalCard({ e, c, classes, mode }: { e: Evaluation; c: Counts; classes: Map<string, string>; mode: Mode }) {
  const steps = stepsFor(mode);
  const next = nextStep(steps, c);
  const allDone = steps.every((s) => s.optional || stepDone(s.key, c));
  const doneLabel = mode === "professor" ? "Ver notas" : "Cartões prontos";
  return (
    <Link to={`/avaliacoes/${e.id}?aba=${next}`} className="group rounded-lg border border-gray-200 bg-white p-5 transition hover:border-marca-300 hover:shadow">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-gray-900 group-hover:text-marca-800">{e.title}</p>
          <p className="mt-0.5 truncate text-xs text-gray-500">
            {e.classroomIds.map((id) => classes.get(id)).filter(Boolean).join(", ")} · {e.numQuestions} {e.numQuestions === 1 ? "questão" : "questões"}{e.appliedOn ? ` · ${fmtDate(e.appliedOn)}` : ""}
          </p>
        </div>
        {c.attention > 0 && <Badge tone="amber">{c.attention} p/ revisar</Badge>}
      </div>
      <div className="mt-4"><StepBar steps={steps} counts={c} compact /></div>
      <div className="mt-3 flex items-center justify-between text-sm">
        <span className="text-gray-500">{c.corrected ? `${c.corrected} corrigido(s)` : `${c.sheets} cartão(ões)`}{c.queued ? ` · ${c.queued} na fila` : ""}</span>
        <span className="inline-flex items-center gap-1 font-medium text-marca-700">{allDone ? doneLabel : steps.find((s) => s.key === next)!.label} <ArrowRight className="h-4 w-4" /></span>
      </div>
    </Link>
  );
}
