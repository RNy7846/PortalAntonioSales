import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, Pencil, Trash2, Upload, UserPlus } from "lucide-react";
import { db, newId, now, type Student } from "../db/db";
import { Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Spinner, Table, td, th, useToast } from "../components/ui";
import ImportWizard from "../components/ImportWizard";

export default function ClassroomDetail() {
  const { id } = useParams();
  const t = useToast();
  const nav = useNavigate();
  const data = useLiveQuery(async () => {
    const c = await db.classrooms.get(id!);
    const students = (await db.students.where("classroomId").equals(id!).toArray()).filter((s) => s.active).sort((a, b) => a.fullName.localeCompare(b.fullName, "pt-BR"));
    const classes = await db.classrooms.orderBy("order").toArray();
    const used = (await db.evaluations.toArray()).some((e) => e.classroomIds.includes(id!));
    return { c, students, classes, used };
  }, [id]);
  const [importing, setImporting] = useState(false);
  const [edit, setEdit] = useState<Partial<Student> | null>(null);
  const [filter, setFilter] = useState("");
  if (!data) return <Spinner />;
  if (!data.c) return <p className="text-sm text-rose-600">Turma não encontrada.</p>;
  const { c, students, classes, used } = data;

  const save = async () => {
    const name = (edit?.fullName ?? "").replace(/\s+/g, " ").trim();
    if (name.length < 3) return t.err(new Error("Informe o nome completo."));
    if (edit?.id) await db.students.update(edit.id, { fullName: name, registration: (edit.registration ?? "").trim(), classroomId: edit.classroomId! });
    else await db.students.add({ id: newId(), classroomId: c.id, fullName: name, registration: (edit?.registration ?? "").trim(), active: true, createdAt: now() });
    setEdit(null);
  };
  const remove = async (s: Student) => {
    if (!confirm(`Tirar ${s.fullName} da turma? As notas de avaliações já corrigidas continuam guardadas.`)) return;
    const hasSheets = await db.sheets.where("studentId").equals(s.id).count();
    if (hasSheets) await db.students.update(s.id, { active: false });
    else await db.students.delete(s.id);
  };
  const removeClass = async () => {
    if (students.length || used) return t.err(new Error("Só é possível excluir turmas sem estudantes e sem avaliações."));
    if (!confirm(`Excluir a turma ${c.name}?`)) return;
    await db.classrooms.delete(c.id);
    nav("/turmas");
  };
  const shown = students.filter((s) => !filter || (s.fullName + s.registration).toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <Link to="/turmas" className="mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" /> Turmas</Link>
      <PageHeader title={`Turma ${c.name}`} subtitle={`${students.length} estudante(s)`}
        actions={<>
          <Button variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => setImporting(true)}>Importar planilha</Button>
          <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => setEdit({ fullName: "", registration: "", classroomId: c.id })}>Adicionar estudante</Button>
        </>} />
      <Card padded={false} title="Estudantes" actions={students.length > 8 && <Input placeholder="Buscar..." value={filter} onChange={(e) => setFilter(e.target.value)} className="w-48 py-1.5" />}>
        {!students.length ? (
          <Empty title="Nenhum estudante nesta turma">
            Importe uma planilha (só precisa da coluna com os nomes) ou adicione um por um.
            <div className="mt-3 flex justify-center gap-2">
              <Button size="sm" icon={<Upload className="h-4 w-4" />} onClick={() => setImporting(true)}>Importar planilha</Button>
              <Button size="sm" variant="secondary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setEdit({ fullName: "", registration: "", classroomId: c.id })}>Adicionar</Button>
            </div>
          </Empty>
        ) : (
          <Table>
            <thead><tr><th className={th}>#</th><th className={th}>Nome</th><th className={th}>Matrícula</th><th className={th}></th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((s, i) => (
                <tr key={s.id} className="hover:bg-gray-50">
                  <td className={td + " text-xs text-gray-400"}>{i + 1}</td>
                  <td className={td}>{s.fullName}</td>
                  <td className={td + " tabular-nums"}>{s.registration || "-"}</td>
                  <td className={td + " whitespace-nowrap text-right"}>
                    <Button size="sm" variant="ghost" onClick={() => setEdit(s)} aria-label="Editar"><Pencil className="h-4 w-4" /></Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(s)} aria-label="Remover"><Trash2 className="h-4 w-4 text-rose-600" /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {!students.length && !used && <button onClick={removeClass} className="mt-4 text-xs text-gray-400 hover:text-rose-600">Excluir esta turma</button>}
      {importing && <ImportWizard classroomId={c.id} onClose={() => setImporting(false)} />}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Editar estudante" : "Adicionar estudante"} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
        {edit && (
          <div className="space-y-4">
            <Field label="Nome completo"><Input value={edit.fullName ?? ""} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} autoFocus /></Field>
            <Field label="Matrícula (opcional)"><Input value={edit.registration ?? ""} onChange={(e) => setEdit({ ...edit, registration: e.target.value })} /></Field>
            {edit.id && (
              <Field label="Turma" hint="Mudar de turma não altera notas de avaliações já corrigidas.">
                <Select value={edit.classroomId} onChange={(e) => setEdit({ ...edit, classroomId: e.target.value })}>{classes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
              </Field>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
