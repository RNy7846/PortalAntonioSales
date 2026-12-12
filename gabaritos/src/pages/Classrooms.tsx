import { useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight, CloudDownload, Plus, Upload } from "lucide-react";
import { atualizarTurmasDoPortal } from "../services/portal";
import { db, newId, now } from "../db/db";
import { Button, Field, Input, Modal, PageHeader, Spinner, useToast } from "../components/ui";
import ImportWizard from "../components/ImportWizard";

export default function Classrooms() {
  const t = useToast();
  const data = useLiveQuery(async () => {
    const classes = await db.classrooms.orderBy("order").toArray();
    const counts: Record<string, number> = {};
    await db.students.each((s) => { if (s.active) counts[s.classroomId] = (counts[s.classroomId] ?? 0) + 1; });
    return { classes, counts };
  }, []);
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const syncPortal = async () => {
    setSyncing(true);
    try {
      const r = await atualizarTurmasDoPortal();
      t.ok(`Turmas do Portal: ${r.turmas} turma(s), ${r.novos} aluno(s) novo(s), ${r.atualizados} atualizado(s), ${r.desativados} fora da lista.`);
    } catch (e) {
      t.err(e);
    } finally {
      setSyncing(false);
    }
  };
  const [name, setName] = useState("");
  if (!data) return <Spinner />;
  const add = async () => {
    if (data.classes.some((c) => c.name.toLowerCase() === name.trim().toLowerCase())) return t.err(new Error("Já existe uma turma com esse nome."));
    await db.classrooms.add({ id: newId(), name: name.trim(), order: data.classes.length, year: String(new Date().getFullYear()), createdAt: now() });
    setName("");
    setAdding(false);
  };
  const grades = ["1º", "2º", "3º"];
  const others = data.classes.filter((c) => !grades.some((g) => c.name.startsWith(g)));
  return (
    <>
      <PageHeader title="Turmas" subtitle="As turmas e os alunos vêm da lista oficial do Portal. Clique numa turma para ver os estudantes."
        actions={<>
          <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Outra turma</Button>
          <Button variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => setImporting(true)}>Importar planilha</Button>
          <Button icon={<CloudDownload className="h-4 w-4" />} loading={syncing} onClick={syncPortal}>Atualizar do Portal</Button>
        </>} />
      <div className="space-y-6">
        {[...grades.map((g) => ({ title: `${g} ano`, list: data.classes.filter((c) => c.name.startsWith(g)) })), { title: "Outras", list: others }].filter((grp) => grp.list.length).map((grp) => (
          <section key={grp.title}>
            <h2 className="mb-2 text-sm font-semibold text-gray-600">{grp.title}</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {grp.list.map((c) => (
                <Link key={c.id} to={`/turmas/${c.id}`} className="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-4 hover:border-marca-300">
                  <div>
                    <p className="text-lg font-semibold text-gray-900">{c.name}</p>
                    <p className="text-sm text-gray-500">{data.counts[c.id] ?? 0} estudante(s)</p>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
      {importing && <ImportWizard onClose={() => setImporting(false)} />}
      <Modal open={adding} onClose={() => setAdding(false)} title="Nova turma" footer={<><Button variant="secondary" onClick={() => setAdding(false)}>Cancelar</Button><Button onClick={add} disabled={!name.trim()}>Criar</Button></>}>
        <Field label="Nome da turma"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: 9º A" autoFocus /></Field>
      </Modal>
    </>
  );
}
