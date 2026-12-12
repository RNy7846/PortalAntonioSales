// Cadernos de prova por área de conhecimento (avaliações bimestrais) e a divisão das questões por
// disciplina. A coordenação escolhe o caderno ao criar a avaliação, pode mudar as quantidades e, depois
// que os cartões são gerados, a divisão fica fixa (e vai para o professor na folha da turma).
import type { KeyItem } from "../db/db";

/** Intervalo de questões de uma disciplina (de "from" até "to", inclusive). A ordem das disciplinas no
 *  caderno muda de uma prova para outra (o caderno pode começar por Espanhol, por exemplo), então cada
 *  disciplina guarda o próprio intervalo. */
export type Section = { name: string; from: number; to: number };
export type SectionRange = Section & { count: number };

/** Intervalos em sequência a partir de uma lista de [disciplina, quantidade]. */
export function inSequence(list: [string, number][]): Section[] {
  let q = 1;
  return list.map(([name, n]) => {
    const s = { name, from: q, to: q + n - 1 };
    q += n;
    return s;
  });
}

export const CADERNOS: { area: string; sections: Section[] }[] = [
  { area: "Linguagens", sections: inSequence([["Língua Portuguesa", 15], ["Língua Espanhola", 10], ["Língua Inglesa", 10], ["Arte", 5], ["Educação Física", 5]]) },
  { area: "Ciências Humanas", sections: inSequence([["História", 15], ["Geografia", 15], ["Filosofia", 7], ["Sociologia", 8]]) },
  { area: "Matemática", sections: inSequence([["Matemática", 30]]) },
  { area: "Ciências da Natureza", sections: inSequence([["Biologia", 15], ["Física", 15], ["Química", 15]]) },
];

const count = (s: Section) => s.to - s.from + 1;

/** Quantidade de questões do caderno (a última questão usada). */
export const totalQuestions = (s: Section[]) => s.reduce((a, x) => Math.max(a, Number(x.to) || 0), 0);

/** Avaliações salvas na primeira versão dos cadernos guardavam só a quantidade de cada disciplina, em
 *  sequência. Converte para intervalos. */
export function normalizeSections(sections: Section[] | undefined): Section[] | undefined {
  if (!sections?.length) return sections;
  const old = sections as unknown as { name: string; from?: number; to?: number; count?: number }[];
  if (old.every((s) => typeof s.from === "number" && typeof s.to === "number")) return sections;
  return inSequence(old.map((s) => [s.name, Math.max(1, Number(s.count ?? (s.to ?? 0) - (s.from ?? 0) + 1) || 1)]));
}

/** Disciplinas na ordem em que aparecem no cartão, com a quantidade de questões de cada uma. */
export function sectionRanges(sections: Section[] | undefined): SectionRange[] {
  return [...(normalizeSections(sections) ?? [])].sort((a, b) => a.from - b.from).map((s) => ({ ...s, count: count(s) }));
}

/** Refaz os intervalos em sequência, na ordem da lista, mantendo a quantidade de cada disciplina. */
export const resequence = (sections: Section[]) => inSequence(sections.map((s) => [s.name, Math.max(1, count(s))]));

export function sectionOf(sections: Section[] | undefined, q: number): SectionRange | undefined {
  return sectionRanges(sections).find((r) => q >= r.from && q <= r.to);
}

const faixa = (a: number, b: number) => (a === b ? `a questão ${a}` : `as questões ${a} a ${b}`);

/** Confere se os intervalos cobrem as questões 1 até a última, sem buraco e sem sobreposição. */
export function validateSections(sections: Section[] | undefined, numQuestions?: number): string | null {
  if (!sections?.length) return null;
  for (const s of sections) {
    if (!s.name.trim()) return "Informe o nome de cada disciplina.";
    if (!Number.isInteger(s.from) || !Number.isInteger(s.to) || s.from < 1 || s.to < s.from) return `Confira o intervalo de ${s.name.trim()}: "de" e "até" precisam ser números e "até" não pode ser menor que "de".`;
  }
  const names = sections.map((s) => s.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) return "Há disciplinas repetidas no caderno.";
  const sorted = sectionRanges(sections);
  let next = 1;
  for (const s of sorted) {
    if (s.from > next) return `Falta dizer de qual disciplina são ${faixa(next, s.from - 1)}.`;
    if (s.from < next) {
      const prev = sorted.find((p) => p !== s && p.from <= s.from && p.to >= s.from)!;
      return `${prev.name.trim()} e ${s.name.trim()} usam ${faixa(s.from, Math.min(prev.to, s.to))} ao mesmo tempo.`;
    }
    next = s.to + 1;
  }
  if (numQuestions !== undefined && next - 1 !== numQuestions) return `As disciplinas vão até a questão ${next - 1}, mas a avaliação tem ${numQuestions}.`;
  if (next - 1 > 150) return "O caderno passa de 150 questões.";
  return null;
}

/** "01-15 Língua Portuguesa · 16-25 Língua Espanhola ..." (para o cartão impresso). */
export function sectionLegend(sections: Section[] | undefined): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return sectionRanges(sections).map((r) => `${r.from === r.to ? p(r.from) : `${p(r.from)}-${p(r.to)}`} ${r.name}`).join(" · ");
}

/** Parte do gabarito de uma disciplina. */
export const keyFor = (key: KeyItem[], r: SectionRange) => key.filter((k) => k.q >= r.from && k.q <= r.to);
