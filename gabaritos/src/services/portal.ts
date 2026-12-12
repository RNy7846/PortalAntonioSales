// Integração com o Portal: provas aprovadas viram avaliações, turmas e alunos vêm da lista oficial e as
// notas corrigidas voltam para o Portal. Tudo passa pelo login de quem está usando (mesmo token do Portal).
import { db, getSettings, newId, now, type Classroom, type Evaluation, type Student } from "../db/db";
import { portal, type PacoteCorrecao, type ProvaPortal } from "../portal/portal";
import { loadResults } from "../domain/results";
import { loteDeNotas, pacoteParaAvaliacao, type AvaliacaoDoPortal } from "../domain/portal";
import { norm } from "../domain/importStudents";

type TurmaComAlunos = { nome: string; alunos: { matricula: string; nome: string }[] };

const nomeTurma = (s: string) => s.toLowerCase().replace(/[°ª]/g, "º").replace(/\s+/g, "");

/**
 * Grava turmas e alunos do Portal no banco deste aparelho. A turma é achada pelo nome ("1º A"); o aluno pela
 * matrícula (ou pelo nome, na mesma turma). Nada é apagado. Com `desativarAusentes`, quem tem matrícula e não
 * está mais na lista da turma deixa de aparecer nas próximas avaliações (as notas antigas continuam).
 */
export async function sincronizarTurmas(turmas: TurmaComAlunos[], desativarAusentes = false) {
  return db.transaction("rw", db.classrooms, db.students, async () => {
    const classes: Classroom[] = await db.classrooms.toArray();
    const todos: Student[] = await db.students.toArray();
    let ordem = Math.max(-1, ...classes.map((c) => c.order)) + 1;
    const classroomIds: string[] = [];
    let novos = 0, atualizados = 0, desativados = 0;
    for (const t of turmas) {
      let c = classes.find((x) => nomeTurma(x.name) === nomeTurma(t.nome));
      if (!c) {
        c = { id: newId(), name: t.nome.trim(), order: ordem++, year: String(new Date().getFullYear()), createdAt: now() };
        await db.classrooms.add(c);
        classes.push(c);
      }
      classroomIds.push(c.id);
      const presentes = new Set<string>();
      for (const a of t.alunos) {
        const s = (a.matricula && todos.find((x) => x.registration === a.matricula))
          || todos.find((x) => x.classroomId === c!.id && norm(x.fullName) === norm(a.nome));
        if (!s) {
          const novo: Student = { id: newId(), classroomId: c.id, fullName: a.nome, registration: a.matricula, active: true, createdAt: now() };
          await db.students.add(novo);
          todos.push(novo);
          presentes.add(novo.id);
          novos++;
          continue;
        }
        presentes.add(s.id);
        const mudou = { classroomId: c.id, fullName: a.nome, registration: a.matricula || s.registration, active: true };
        if (s.classroomId !== mudou.classroomId || s.fullName !== mudou.fullName || s.registration !== mudou.registration || !s.active) {
          await db.students.update(s.id, mudou);
          Object.assign(s, mudou);
          atualizados++;
        }
      }
      if (desativarAusentes) {
        for (const s of todos) {
          if (s.classroomId === c.id && s.active && s.registration && !presentes.has(s.id)) {
            await db.students.update(s.id, { active: false });
            s.active = false;
            desativados++;
          }
        }
      }
    }
    return { classroomIds, novos, atualizados, desativados };
  });
}

/** Todas as turmas ativas do Portal, com os alunos ativos de cada uma. */
export async function atualizarTurmasDoPortal() {
  const { api } = await portal();
  const [turmas, alunos] = await Promise.all([api.listTurmas(), api.listAlunos()]);
  const ativas = turmas.filter((t) => t.ativa !== false).map((t) => t.nome_turma);
  const lista = [...new Set(ativas)].map((nome) => ({
    nome,
    alunos: alunos.filter((a) => a.turma_atual === nome && (a.status || "Ativo") === "Ativo").map((a) => ({ matricula: String(a.matricula || ""), nome: a.nome })),
  }));
  if (!lista.length) throw new Error("O Portal não tem turmas ativas cadastradas.");
  return { turmas: lista.length, ...(await sincronizarTurmas(lista, true)) };
}

/** Provas aprovadas ou impressas que o usuário pode levar para a correção. */
export async function provasDoPortal(): Promise<ProvaPortal[]> {
  return (await portal()).api.listProvasCorrecao();
}

export type ProvaPreparada = AvaliacaoDoPortal & { pacote: PacoteCorrecao; classroomIds: string[]; alunos: { novos: number; atualizados: number } };

/** Busca a prova no Portal, atualiza as turmas dela neste aparelho e devolve a avaliação pronta para conferir. */
export async function prepararProvaDoPortal(provaId: string): Promise<ProvaPreparada> {
  const pacote = await (await portal()).api.pacoteCorrecao(provaId);
  const avaliacao = pacoteParaAvaliacao(pacote);
  const sync = await sincronizarTurmas(pacote.turmas);
  const s = await getSettings();
  if (!s.schoolName && pacote.escola) await db.settings.update("app", { schoolName: pacote.escola });
  return { ...avaliacao, pacote, classroomIds: sync.classroomIds, alunos: { novos: sync.novos, atualizados: sync.atualizados } };
}

/** Envia as notas já corrigidas (sem revisão pendente) ao Portal. Reenviar atualiza as mesmas linhas. */
export async function enviarNotasAoPortal(ev: Evaluation) {
  const rows = (await Promise.all(ev.classroomIds.map((cid) => loadResults(ev, cid)))).flat();
  const lote = loteDeNotas(ev, rows);
  if (!lote.resultados.length) throw new Error("Ainda não há notas prontas: corrija os cartões e resolva as revisões pendentes.");
  const r = await (await portal()).api.salvarCorrecoes(lote);
  const at = now();
  const faltam = rows.length - lote.resultados.length;
  await db.evaluations.update(ev.id, {
    portalSentAt: at,
    history: [...(ev.history ?? []), { at, text: `${r.salvas} nota(s) enviada(s) ao Portal${faltam ? ` (${faltam} sem nota ainda)` : ""}` }],
  });
  return { enviadas: r.salvas, faltam };
}
