// Ponte com o Portal Pedagógico: usa o mesmo cliente do Portal (../js/api.js), carregado em tempo de
// execução. Assim o login, o token, o modo demonstração e as regras de permissão são exatamente os do Portal.
import type { SessaoPortal, UsuarioPortal } from "./sessao";

export type ProvaPortal = {
  id: string; titulo: string; tipo_caderno: string; area: string; disciplinas: string[]; serie: string; turmas: string[];
  bimestre: string; ano_letivo: number | string; data_aplicacao: string; status: string; autor_nome: string; embaralhar_alternativas: boolean;
};

export type QuestaoPacote = { numero: number; questao_id: string; disciplina: string; descritor: string; tipo: "objetiva" | "discursiva"; gabarito: string; alternativas: number };

export type PacoteCorrecao = {
  versao: number;
  escola: string;
  prova: Pick<ProvaPortal, "id" | "titulo" | "tipo_caderno" | "area" | "disciplinas" | "serie" | "turmas" | "bimestre" | "ano_letivo" | "data_aplicacao" | "embaralhar_alternativas"> & { valor: string };
  questoes: QuestaoPacote[];
  turmas: { nome: string; alunos: { matricula: string; nome: string }[] }[];
};

export type ResultadoEnvio = {
  turma: string; matricula: string; aluno: string; nota: number; nota_maxima: number | ""; acertos: number; total_questoes: number;
  resultado_questoes: string; respostas: string[]; disciplinas: { nome: string; nota: number | null; acertos: number; total: number }[];
};

export type LoteNotas = { avaliacao: { id: string; titulo: string; prova_id?: string; ano_letivo?: number | string }; resultados: ResultadoEnvio[] };

export type TurmaPortal = { id_turma: string; nome_turma: string; ativa: boolean; ano_letivo: number | string };
export type AlunoPortal = { matricula: string; nome: string; turma_atual: string; status: string };

type PortalApi = {
  sessao(): Promise<{ usuario: UsuarioPortal }>;
  listProvasCorrecao(): Promise<ProvaPortal[]>;
  pacoteCorrecao(id: string): Promise<PacoteCorrecao>;
  salvarCorrecoes(lote: LoteNotas): Promise<{ salvas: number }>;
  listTurmas(): Promise<TurmaPortal[]>;
  listAlunos(): Promise<AlunoPortal[]>;
};

export type UsuarioDemo = { id: string; nome: string; perfil: "Professor" | "PCA" | "Coordenacao"; area?: string; disciplina?: string };
export type ModuloPortal = {
  api: PortalApi;
  getSessao(): SessaoPortal | null;
  encerrarSessao(): void;
  usuariosDemo(): UsuarioDemo[];
  entrarDemoComo(id: string): void;
};

let carregando: Promise<ModuloPortal> | null = null;

export function portal(): Promise<ModuloPortal> {
  carregando ??= import(/* @vite-ignore */ new URL("../js/api.js", document.baseURI).href).catch((e) => {
    carregando = null;
    throw new Error(`Não foi possível carregar o Portal (${(e as Error).message}). Abra a correção pelo endereço do Portal.`);
  }) as Promise<ModuloPortal>;
  return carregando;
}

/** Código de erro do Portal (TOKEN, SEM_SESSAO, REDE, PERMISSAO...). */
export const codigoErro = (e: unknown) => String((e as { codigo?: string })?.codigo ?? "");
