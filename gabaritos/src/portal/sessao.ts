// Sessão do Portal Pedagógico (mesma origem: o Portal grava, a correção de cartões só lê).
// Leitura síncrona: o banco local precisa saber de quem é antes de abrir.

export type Perfil = "Professor" | "PCA" | "Coordenacao";
export type UsuarioPortal = { id: string; nome: string; perfil: Perfil; area?: string; disciplina?: string; disciplinas?: string[]; login?: string };
export type SessaoPortal = { usuario: UsuarioPortal; demo?: boolean; expira?: number; token?: string; compartilhado?: boolean };

const CHAVE_SESSAO = "antonio-sales:sessao";

export const ROTULO_PERFIL: Record<Perfil, string> = { Professor: "Professor", PCA: "PCA", Coordenacao: "Coordenação" };

/** Sessão válida do Portal, ou null (sem login ou expirada). */
export function sessaoPortal(): SessaoPortal | null {
  if (typeof localStorage === "undefined") return null;
  for (const storage of [sessionStorage, localStorage]) {
    try {
      const s = JSON.parse(storage.getItem(CHAVE_SESSAO) || "null") as SessaoPortal | null;
      if (!s?.usuario?.id) continue;
      if (!s.demo && s.expira && Date.now() > Number(s.expira)) return null;
      return s;
    } catch {
      /* sessão ilegível: trata como sem login */
    }
  }
  return null;
}

/** Cada pessoa tem o próprio banco neste navegador: num computador compartilhado, um professor não vê as correções de outro. */
export function nomeBanco(s: SessaoPortal | null = sessaoPortal()): string {
  if (!s) return "gabaritos-sem-login";
  return `gabaritos:${s.demo ? "demo:" : ""}${String(s.usuario.id).replace(/[^\w:.-]/g, "_")}`;
}

const CHAVE_ABAS = "antonio-sales:abas";
const ABAS_PADRAO: Record<Perfil, [string, string][]> = {
  Professor: [["questoes", "Questões"], ["provas", "Provas"], ["turmas", "Turmas"]],
  PCA: [["questoes", "Questões"], ["provas", "Provas"], ["turmas", "Turmas"]],
  Coordenacao: [["questoes", "Questões"], ["provas", "Provas"], ["turmas", "Turmas"], ["espelho", "Espelho de Sala"], ["usuarios", "Usuários"], ["config", "Configurações"]],
};

/** As abas que o Portal mostrou para esta pessoa (o Portal grava ao montar o cabeçalho); sem registro, as do perfil. */
export function abasDoPortal(u: UsuarioPortal): [string, string][] {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_ABAS) || "null") as { uid?: string; abas?: [string, string][] } | null;
    if (salvo?.uid === u.id && Array.isArray(salvo.abas) && salvo.abas.length) return salvo.abas;
  } catch {
    /* registro ilegível: usa as abas do perfil */
  }
  return ABAS_PADRAO[u.perfil] ?? ABAS_PADRAO.Professor;
}

/** Endereço do Portal (a correção fica em /correcao, um nível abaixo). */
export const enderecoPortal = (rota = "") => new URL(`../index.html${rota}`, document.baseURI).href;
