// Conversões entre o Portal Pedagógico e a correção de cartões (funções puras, testadas em testes/portal.test.ts).
import type { Evaluation, KeyItem } from "../db/db";
import type { LoteNotas, PacoteCorrecao, ResultadoEnvio } from "../portal/portal";
import type { ResultRow } from "./results";
import { validateSections, type Section } from "./cadernos";

export type CamposDoPortal = Pick<Evaluation, "title" | "subject" | "area" | "sections" | "appliedOn" | "numQuestions" | "numAlternatives" | "scaleMode" | "scaleMax" | "decimals" | "rounding" | "annulledPolicy">;

export type AvaliacaoDoPortal = { campos: CamposDoPortal; key: KeyItem[]; avisos: string[] };

const lista = (ns: number[]) => (ns.length === 1 ? `questão ${ns[0]}` : `questões ${ns.slice(0, -1).join(", ")} e ${ns[ns.length - 1]}`);

/**
 * Prova aprovada no Portal -> avaliação da correção. O gabarito é o do caderno impresso (com o mesmo sorteio
 * de alternativas). Discursivas ocupam o número delas no cartão, mas ficam anuladas e fora do total.
 */
export function pacoteParaAvaliacao(p: PacoteCorrecao): AvaliacaoDoPortal {
  const qs = [...p.questoes].sort((a, b) => a.numero - b.numero);
  if (!qs.length) throw new Error("A prova não tem questões.");
  if (qs.length > 150) throw new Error("O cartão-resposta comporta até 150 questões.");
  const objetivas = qs.filter((q) => q.tipo === "objetiva");
  if (!objetivas.length) throw new Error("A prova só tem questões discursivas: não há cartão-resposta para corrigir.");
  const avisos: string[] = [];
  const semGabarito: number[] = [];
  const key: KeyItem[] = qs.map((q) => {
    if (q.tipo !== "objetiva") return { q: q.numero, correct: "", weight: 1, annulled: true };
    const letra = String(q.gabarito || "").trim().toUpperCase();
    if (!/^[A-H]$/.test(letra)) {
      semGabarito.push(q.numero);
      return { q: q.numero, correct: "", weight: 1, annulled: true };
    }
    return { q: q.numero, correct: letra, weight: 1, annulled: false };
  });
  const discursivas = qs.filter((q) => q.tipo !== "objetiva").map((q) => q.numero);
  if (discursivas.length) {
    const v = discursivas.length > 1;
    avisos.push(`${v ? "As" : "A"} ${lista(discursivas)} ${v ? "são discursivas" : "é discursiva"}: ${v ? "aparecem" : "aparece"} no cartão, mas fora da nota. Corrija à parte.`);
  }
  if (semGabarito.length) {
    const v = semGabarito.length > 1;
    avisos.push(`${v ? "As" : "A"} ${lista(semGabarito)} ${v ? "estão" : "está"} sem gabarito no Portal e ${v ? "ficaram anuladas" : "ficou anulada"}. Confira no banco de questões.`);
  }

  // disciplinas do caderno: blocos seguidos da mesma disciplina
  const blocos: Section[] = [];
  for (const q of qs) {
    const nome = String(q.disciplina || "").trim() || "Sem disciplina";
    const ultimo = blocos[blocos.length - 1];
    if (ultimo && ultimo.name === nome) ultimo.to = q.numero;
    else blocos.push({ name: nome, from: q.numero, to: q.numero });
  }
  let sections: Section[] | undefined;
  if (blocos.length > 1 || p.prova.tipo_caderno === "Area_Consolidada") {
    if (validateSections(blocos, qs.length)) avisos.push("As questões de uma mesma disciplina não estão juntas na prova: a nota sai só no total, sem nota por disciplina.");
    else sections = blocos;
  }
  const data = String(p.prova.data_aplicacao || "");
  return {
    campos: {
      title: String(p.prova.titulo || "Avaliação").trim(),
      subject: sections ? p.prova.area : p.prova.disciplinas?.[0] || p.prova.area || undefined,
      area: sections ? p.prova.area : undefined,
      sections,
      appliedOn: /^\d{4}-\d{2}-\d{2}/.test(data) ? data.slice(0, 10) : undefined,
      numQuestions: qs.length,
      numAlternatives: Math.min(8, Math.max(2, ...objetivas.map((q) => Number(q.alternativas) || 5))),
      // padrão da escola: 0 a 10, tabela de acertos arredondada para o 0,5 mais próximo
      scaleMode: "normalized", scaleMax: 10, decimals: 1, rounding: "half_step",
      annulledPolicy: key.some((k) => k.annulled) ? "exclude" : "award",
    },
    key,
    avisos,
  };
}

const LETRA_RESULTADO: Record<string, string> = { correct: "C", wrong: "E", blank: "B", multiple: "M", annulled: "A", pending: "P" };

/** Notas corrigidas -> lote para o Portal. Só vai quem já tem nota (sem revisão pendente). */
export function loteDeNotas(ev: Evaluation, rows: ResultRow[]): LoteNotas {
  const resultados: ResultadoEnvio[] = rows
    .filter((r) => r.situation === "ok" && r.grade && r.grade.final !== null)
    .map((r) => {
      const g = r.grade!;
      return {
        turma: r.classroom.name,
        matricula: r.student.registration || "",
        aluno: r.student.fullName,
        nota: g.final!,
        nota_maxima: ev.scaleMode === "normalized" ? ev.scaleMax : g.maxPoints,
        acertos: g.correct,
        total_questoes: g.details.filter((d) => d.result !== "annulled").length,
        resultado_questoes: g.details.map((d) => LETRA_RESULTADO[d.result] ?? "-").join(""),
        respostas: g.details.map((d) => d.given ?? ""),
        disciplinas: g.sections.map((s) => ({ nome: s.name, nota: s.score, acertos: s.correct, total: s.total })),
      };
    });
  return { avaliacao: { id: ev.id, titulo: ev.title, prova_id: ev.portalProvaId || "" }, resultados };
}
