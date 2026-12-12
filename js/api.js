// Cliente HTTP do Apps Script, sessão por perfil e modo demonstração.
//
// - POST com "Content-Type: text/plain;charset=utf-8": o navegador não faz preflight de CORS
//   (o Apps Script não responde a OPTIONS). O JSON vai como texto no corpo.
// - A sessão guarda o token assinado pelo servidor (com validade) e os dados do perfil.
//   Computador compartilhado: sessionStorage (some ao fechar o navegador). Senão, localStorage.
// - Modo demonstração: tudo roda no navegador com as mesmas regras do servidor
//   (sync-engine.js e fluxo-provas.js são copiados para o Code.gs).

import { CONFIG } from './config.js';
import { SEED } from './seed-data.js';
import { toast } from './ui.js';
import {
  reconciliarAlunos, liberarAssentosEspelhos, promoverTurmas, normalizarNome, normalizarTurma, idTurma, sugerirDestino,
} from './sync-engine.js';
import { CALENDARIO_PADRAO, anoLetivoPorData, lerCalendario, resumoCalendario, validarCalendario } from './calendario.js';
import {
  exigirPerfilNaRota, provasVisiveis, podeExcluirQuestao, prepararQuestaoParaSalvar, prepararProvaParaSalvar,
  podeExcluirProva, transicionarProva, consolidarCaderno, desfazerCaderno, normalizarLogin, validarCadastroUsuario,
  usuarioPublico, AREAS_VALIDAS, validarLoteUsuarios, podeVerEspelho, aplicarDiretoresTurma,
  provasParaCorrecao, podeCorrigirProva, montarPacoteCorrecao, prepararCorrecoes, correcoesVisiveis,
} from './fluxo-provas.js';

const CHAVE_SESSAO = 'antonio-sales:sessao';
const CHAVE_CACHE = 'antonio-sales:cache';
const CHAVE_DEMO = 'antonio-sales:demo-v1';

export class ApiError extends Error {
  constructor(mensagem, codigo = 'ERRO') {
    super(mensagem);
    this.codigo = codigo;
  }
}

// --- Sessão ---

function lerJson(storage, chave, padrao) {
  try { return JSON.parse(storage.getItem(chave) || 'null') ?? padrao; } catch { return padrao; }
}

export function getSessao() {
  const s = lerJson(sessionStorage, CHAVE_SESSAO, null) || lerJson(localStorage, CHAVE_SESSAO, null);
  if (!s || !s.usuario) return null;
  if (!s.demo && s.expira && Date.now() > Number(s.expira)) { encerrarSessao(); return null; }
  return { ...s, url: String(s.url || CONFIG.WEB_APP_URL || '').trim() };
}

export const usuarioAtual = () => getSessao()?.usuario || null;

function armazenamento() {
  return getSessao()?.compartilhado ? sessionStorage : localStorage;
}

function gravarSessao(dados) {
  encerrarSessao();
  (dados.compartilhado ? sessionStorage : localStorage).setItem(CHAVE_SESSAO, JSON.stringify({ ...dados, inicio: new Date().toISOString() }));
}

export function encerrarSessao() {
  [sessionStorage, localStorage].forEach((s) => {
    s.removeItem(CHAVE_SESSAO);
    s.removeItem(CHAVE_CACHE);
  });
}

// --- Conversões planilha <-> aplicação ---

function json(valor, padrao) {
  if (valor && typeof valor === 'object') return valor;
  try { return JSON.parse(valor || 'null') ?? padrao; } catch { return padrao; }
}

const bool = (v) => v === true || String(v).toLowerCase() === 'true';

export const conv = {
  questaoApp: (q) => ({ ...q, tags: q.tags || '', alternativas: json(q.alternativas_json ?? q.alternativas, []) }),
  questaoPlanilha: (q) => {
    const { alternativas, ...resto } = q;
    return { ...resto, alternativas_json: JSON.stringify(alternativas || json(q.alternativas_json, [])) };
  },
  provaApp: (p) => ({
    id: String(p.id), titulo: p.titulo || '', tipo_caderno: p.tipo_caderno || 'Disciplina', area: p.area || '',
    disciplinas: json(p.disciplinas_json ?? p.disciplinas, []), serie: p.serie || '', turmas: json(p.turmas_json ?? p.turmas, []),
    bimestre: p.bimestre || '', ano_letivo: Number(p.ano_letivo) || '', data_aplicacao: p.data_aplicacao || '', valor: String(p.valor ?? ''),
    autor_id: p.autor_id || '', autor_nome: p.autor_nome || '', pca_id: p.pca_id || '', pca_nome: p.pca_nome || '',
    coordenador_id: p.coordenador_id || '', coordenador_nome: p.coordenador_nome || '', status: p.status || 'Rascunho',
    questoes_ids: json(p.questoes_ids_json ?? p.questoes_ids, []).map(String), provas_origem_ids: json(p.provas_origem_ids_json ?? p.provas_origem_ids, []).map(String),
    embaralhar_alternativas: bool(p.embaralhar_alternativas), historico: json(p.historico_json ?? p.historico, []),
    observacao_revisao: p.observacao_revisao || '', pdf_file_id: p.pdf_file_id || '', atualizado_em: p.atualizado_em || '',
  }),
  provaPlanilha: (p) => ({
    id: p.id, titulo: p.titulo, tipo_caderno: p.tipo_caderno, area: p.area, disciplinas_json: JSON.stringify(p.disciplinas || []),
    serie: p.serie, turmas_json: JSON.stringify(p.turmas || []), bimestre: p.bimestre, ano_letivo: p.ano_letivo,
    data_aplicacao: p.data_aplicacao, valor: p.valor, autor_id: p.autor_id, autor_nome: p.autor_nome, pca_id: p.pca_id,
    pca_nome: p.pca_nome, coordenador_id: p.coordenador_id, coordenador_nome: p.coordenador_nome, status: p.status,
    questoes_ids_json: JSON.stringify(p.questoes_ids || []), provas_origem_ids_json: JSON.stringify(p.provas_origem_ids || []),
    embaralhar_alternativas: p.embaralhar_alternativas ? 'true' : 'false', historico_json: JSON.stringify(p.historico || []),
    observacao_revisao: p.observacao_revisao || '', pdf_file_id: p.pdf_file_id || '', atualizado_em: p.atualizado_em || '',
  }),
  alunoApp: (a) => ({
    matricula: String(a.matricula),
    nome: a.nome || '',
    nome_normalizado: a.nome_normalizado || normalizarNome(a.nome),
    turma_atual: a.turma_atual || '',
    ano_letivo: Number(a.ano_letivo) || '',
    status: a.status || 'Ativo',
    baixa_visao: bool(a.baixa_visao),
    desempenho: a.desempenho || 'Medio',
    restricoes: json(a.restricoes_conversa_json ?? a.restricoes, []).map(String),
    observacoes: a.observacoes || '',
    historico: json(a.historico_turmas_json ?? a.historico, []),
    atualizado_em: a.atualizado_em || '',
  }),
  alunoPlanilha: (a) => ({
    matricula: String(a.matricula),
    nome: a.nome,
    nome_normalizado: normalizarNome(a.nome),
    turma_atual: a.turma_atual,
    ano_letivo: a.ano_letivo,
    status: a.status,
    baixa_visao: a.baixa_visao ? 'true' : 'false',
    desempenho: a.desempenho,
    restricoes_conversa_json: JSON.stringify(a.restricoes || []),
    observacoes: a.observacoes || '',
    historico_turmas_json: JSON.stringify(a.historico || []),
    atualizado_em: a.atualizado_em || '',
  }),
  turmaApp: (t) => ({ ...t, ano_letivo: Number(t.ano_letivo) || '', ativa: bool(t.ativa) }),
  espelhoApp: (e) => ({
    id: e.id, turma: e.turma, ano_letivo: Number(e.ano_letivo) || '',
    linhas: Number(e.linhas) || 5, colunas: Number(e.colunas) || 6, posicao_lousa: e.posicao_lousa || 'topo',
    layout: json(e.layout_json ?? e.layout, { bloqueados: [], assentos: {} }),
    regras: json(e.regras_json ?? e.regras, { tutoria: true, priorizarBaixaVisao: true }),
    atualizado_em: e.atualizado_em || '',
  }),
  espelhoPlanilha: (e) => ({
    id: e.id, turma: e.turma, ano_letivo: e.ano_letivo, linhas: e.linhas, colunas: e.colunas,
    posicao_lousa: e.posicao_lousa,
    layout_json: JSON.stringify(e.layout || { bloqueados: [], assentos: {} }),
    regras_json: JSON.stringify(e.regras || {}),
    atualizado_em: e.atualizado_em || '',
  }),
};

// --- Modo demonstração (banco no navegador, mesmo formato da planilha) ---

function lerDemo() {
  let db = lerJson(localStorage, CHAVE_DEMO, null);
  if (!db) {
    db = {
      config: { NOME_ESCOLA: CONFIG.ESCOLA.nome, ANO_LETIVO_ATUAL: String(anoLetivoPorData(new Date())), TEMPLATE_PROVA_DOC_ID: '', RETENCAO_DIAS_PDF: '30', ...CALENDARIO_PADRAO },
      usuarios: SEED.usuarios,
      chaves: {},
      questoes: SEED.questoes.map(conv.questaoPlanilha),
      provas: SEED.provas.map(conv.provaPlanilha),
      alunos: SEED.alunos.map(conv.alunoPlanilha),
      turmas: SEED.turmas,
      espelhos: SEED.espelhos.map(conv.espelhoPlanilha),
      logs: SEED.logs,
    };
    gravarDemo(db);
  }
  return db;
}

function gravarDemo(db) {
  try {
    localStorage.setItem(CHAVE_DEMO, JSON.stringify(db));
  } catch {
    throw new ApiError('Armazenamento do navegador cheio. Remova imagens grandes do modo demonstração.', 'LOCAL');
  }
}

export function reiniciarDemo() {
  localStorage.removeItem(CHAVE_DEMO);
}

const agoraIso = () => new Date().toISOString();
const novoId = (prefixo) => `${prefixo}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const pinAleatorio = () => String(Math.floor(100000 + Math.random() * 900000));

function upsertDemo(db, colecao, item, chave = 'id') {
  const reg = { ...item, atualizado_em: item.atualizado_em || agoraIso() };
  const i = db[colecao].findIndex((x) => String(x[chave]) === String(reg[chave]));
  if (i >= 0) db[colecao][i] = reg; else db[colecao].push(reg);
  return reg;
}

function registrarLogDemo(db, origem, arquivo, resumo, texto) {
  db.logs.unshift({
    data_hora: agoraIso(), origem, arquivo: arquivo || '—',
    inseridos: resumo.inseridos || 0, atualizados_turma: resumo.atualizados_turma || resumo.promovidos || 0,
    desativados: resumo.desativados || resumo.egressos || 0, reativados: resumo.reativados || 0, resumo: texto,
  });
}

function aplicarNaBaseDemo(db, resultado) {
  db.alunos = resultado.alunos.map(conv.alunoPlanilha);
  db.turmas = resultado.turmas;
  const espelhos = db.espelhos.map(conv.espelhoApp);
  const alterados = liberarAssentosEspelhos(espelhos, resultado.liberarAssentos || {});
  if (resultado.espelhos) db.espelhos = resultado.espelhos.map(conv.espelhoPlanilha);
  else db.espelhos = espelhos.map(conv.espelhoPlanilha);
  return alterados.length;
}

function configPublicaDemo(db) {
  const { NOME_ESCOLA, ANO_LETIVO_ATUAL, RETENCAO_DIAS_PDF } = db.config;
  const cal = resumoCalendario(db.config);
  return { NOME_ESCOLA, ANO_LETIVO_ATUAL, RETENCAO_DIAS_PDF, BIMESTRE_ATUAL: cal.bimestre, CALENDARIO: cal };
}

/** Mesma regra do servidor (rotinaDiaria): passada a data da virada, promove as turmas sozinho. */
function viradaAutomaticaDemo(db) {
  const novoAno = anoLetivoPorData(new Date(), db.config);
  const atual = Number(db.config.ANO_LETIVO_ATUAL) || novoAno;
  if (novoAno <= atual || !lerCalendario(db.config).automatica) return;
  const mapa = {};
  db.turmas.filter((t) => String(t.ativa) !== 'false' && Number(t.ano_letivo) === atual)
    .forEach((t) => { const d = sugerirDestino(t.nome_turma); if (d) mapa[t.nome_turma] = d; });
  if (Object.keys(mapa).length) {
    const r = promoverTurmas(db.alunos.map(conv.alunoApp), db.turmas, db.espelhos.map(conv.espelhoApp), mapa, novoAno);
    db.alunos = r.alunos.map(conv.alunoPlanilha);
    db.turmas = r.turmas;
    db.espelhos = r.espelhos.map(conv.espelhoPlanilha);
    registrarLogDemo(db, 'virada_ano', 'automática', r.resumo, `Virada automática para ${novoAno}: ${r.resumo.promovidos} promovidos, ${r.resumo.egressos} egressos`);
  }
  db.config.ANO_LETIVO_ATUAL = String(novoAno);
  gravarDemo(db);
}

const provasDemo = (db) => db.provas.map(conv.provaApp);
const gravarProvasDemo = (db, lista) => lista.forEach((p) => upsertDemo(db, 'provas', conv.provaPlanilha(p)));

function usuarioDeChave(perfil, area) {
  return {
    id: `chave:${perfil}:${area}`, login: '', perfil, area, disciplina: '', disciplinas: [],
    nome: perfil === 'PCA' ? `PCA de ${area}` : `Professor(a) de ${area}`,
  };
}

/** Mesmas conferências do servidor: login, PIN, perfil e área escolhidos na entrada. */
function autenticarDemo({ perfil, area, login, pin }) {
  const db = lerDemo();
  if (!login) {
    const chave = db.chaves[`${perfil}|${area}`];
    if (!chave || chave !== String(pin)) throw new ApiError('Chave de acesso incorreta para este perfil e área.', 'LOGIN');
    return usuarioDeChave(perfil, area);
  }
  const u = db.usuarios.find((x) => normalizarLogin(x.login) === normalizarLogin(login));
  if (!u || u.ativo === false || String(u.pin_demo) !== String(pin)) throw new ApiError('Login ou PIN incorretos.', 'LOGIN');
  return conferirPerfil(usuarioPublico(u), perfil, area);
}

function conferirPerfil(u, perfil, area) {
  const rotulo = { Professor: 'Professor', PCA: 'PCA', Coordenacao: 'Coordenação' };
  // A área e as disciplinas vêm do cadastro; só o perfil precisa conferir.
  if (u.perfil !== perfil) throw new ApiError(`Este login está cadastrado como ${rotulo[u.perfil]}. Escolha "${rotulo[u.perfil]}" no alto da tela.`, 'LOGIN');
  return u;
}

const OPS_DEMO = {
  ping: () => {
    const db = lerDemo();
    return { status: 'ok', modo: 'demonstracao', escola: db.config.NOME_ESCOLA, anoLetivo: Number(db.config.ANO_LETIVO_ATUAL) };
  },
  sessao: (p, u) => ({ usuario: u }),
  getConfig: () => {
    const db = lerDemo();
    viradaAutomaticaDemo(db);
    return configPublicaDemo(db);
  },
  salvarCalendario: ({ virada, inicios, automatica }) => {
    const db = lerDemo();
    let cal;
    try { cal = validarCalendario(virada, inicios); } catch (e) { throw new ApiError(e.message, 'VALIDACAO'); }
    Object.assign(db.config, { VIRADA_ANO: cal.virada, INICIO_BIMESTRES: cal.inicios.join(', '), VIRADA_AUTOMATICA: automatica === false ? 'false' : 'true' });
    gravarDemo(db);
    return configPublicaDemo(db);
  },
  validarTemplate: () => ({
    ok: false, demo: true, marcadores: {}, faltando: [],
    mensagem: 'Na demonstração o modelo da escola não é usado. Ele passa a valer quando o site estiver ligado ao servidor da escola.',
  }),
  salvarTemplate: () => { throw new ApiError('Disponível apenas com o site ligado ao servidor da escola.', 'DEMO'); },

  listQuestoes: () => lerDemo().questoes,
  saveQuestao: ({ questao }, u) => {
    const db = lerDemo();
    const q = prepararQuestaoParaSalvar(db.questoes.map(conv.questaoApp), conv.questaoApp(questao), u, agoraIso(), novoId('q'));
    const r = upsertDemo(db, 'questoes', conv.questaoPlanilha(q));
    gravarDemo(db);
    return r;
  },
  bulkSaveQuestoes: ({ questoes }, u) => {
    const db = lerDemo();
    const atuais = db.questoes.map(conv.questaoApp);
    const prontas = questoes.map((q) => prepararQuestaoParaSalvar(atuais, conv.questaoApp(q), u, agoraIso(), novoId('q')));
    prontas.forEach((q) => upsertDemo(db, 'questoes', conv.questaoPlanilha(q)));
    gravarDemo(db);
    return { total: prontas.length };
  },
  deleteQuestao: ({ id }, u) => {
    const db = lerDemo();
    const q = db.questoes.map(conv.questaoApp).find((x) => x.id === id);
    if (!q) throw new ApiError('Questão não encontrada.', 'NAO_ENCONTRADO');
    if (!podeExcluirQuestao(u, q, provasDemo(db))) throw new ApiError('Você não pode excluir esta questão: ela não é sua ou está em uma prova já enviada.', 'PERMISSAO');
    db.questoes = db.questoes.filter((x) => x.id !== id);
    gravarDemo(db);
    return { removido: true };
  },
  uploadImagemQuestao: ({ base64, mimeType }) => ({ fileId: '', url: `data:${mimeType};base64,${base64}` }),
  imagensQuestoes: ({ ids }) => Object.fromEntries(lerDemo().questoes
    .filter((q) => ids.includes(q.id) && String(q.imagem_url || '').startsWith('data:')).map((q) => [q.id, q.imagem_url])),

  listProvas: (p, u) => provasVisiveis(u, provasDemo(lerDemo())).map(conv.provaPlanilha),
  saveProva: ({ prova }, u) => {
    const db = lerDemo();
    const salva = prepararProvaParaSalvar(provasDemo(db), conv.provaApp(prova), u, agoraIso(), novoId('prova'), Number(db.config.ANO_LETIVO_ATUAL));
    gravarProvasDemo(db, [salva]);
    gravarDemo(db);
    return conv.provaPlanilha(salva);
  },
  deleteProva: ({ id }, u) => {
    const db = lerDemo();
    const p = provasDemo(db).find((x) => x.id === id);
    if (!p || !podeExcluirProva(u, p)) throw new ApiError('Só rascunhos do próprio autor podem ser excluídos.', 'PERMISSAO');
    db.provas = db.provas.filter((x) => x.id !== id);
    gravarDemo(db);
    return { removido: true };
  },
  moverProva: ({ id, acao, comentario }, u) => {
    const db = lerDemo();
    const p = transicionarProva(provasDemo(db), id, acao, u, comentario, agoraIso());
    gravarProvasDemo(db, [p]);
    gravarDemo(db);
    return conv.provaPlanilha(p);
  },
  consolidarProvas: ({ ids, dados }, u) => {
    const db = lerDemo();
    const r = consolidarCaderno(provasDemo(db), ids, u, dados || {}, agoraIso(), novoId('caderno'));
    gravarProvasDemo(db, [...r.origens, r.caderno]);
    gravarDemo(db);
    return conv.provaPlanilha(r.caderno);
  },
  desfazerCaderno: ({ id }, u) => {
    const db = lerDemo();
    const r = desfazerCaderno(provasDemo(db), id, u, agoraIso());
    db.provas = db.provas.filter((x) => x.id !== r.removerId);
    gravarProvasDemo(db, r.origens);
    gravarDemo(db);
    return { removido: true };
  },
  gerarProvaOficial: () => { throw new ApiError('Na demonstração o PDF oficial não é gerado: use "PDF simples no navegador". O modelo da escola funciona com o site ligado ao servidor.', 'DEMO'); },

  listProvasCorrecao: (p, u) => provasParaCorrecao(u, provasDemo(lerDemo())).map(conv.provaPlanilha),
  pacoteCorrecao: ({ id }, u) => {
    const db = lerDemo();
    const prova = provasDemo(db).find((x) => x.id === String(id));
    if (!prova) throw new ApiError('Prova não encontrada.', 'NAO_ENCONTRADO');
    if (!podeCorrigirProva(u, prova)) throw new ApiError('Só provas aprovadas ou impressas vão para a correção, e só para a Coordenação, o autor e os professores da área.', 'PERMISSAO');
    const mapa = Object.fromEntries(db.questoes.map(conv.questaoApp).map((q) => [String(q.id), q]));
    return montarPacoteCorrecao(prova, mapa, db.alunos.map(conv.alunoApp), db.config.NOME_ESCOLA);
  },
  salvarCorrecoes: (lote, u) => {
    const db = lerDemo();
    db.correcoes = db.correcoes || [];
    const linhas = prepararCorrecoes(lote, u, agoraIso(), Number(db.config.ANO_LETIVO_ATUAL));
    linhas.forEach((l) => upsertDemo(db, 'correcoes', l));
    gravarDemo(db);
    return { salvas: linhas.length };
  },
  listCorrecoes: ({ provaId } = {}, u) => {
    const db = lerDemo();
    const linhas = (db.correcoes || []).filter((l) => !provaId || String(l.prova_id) === String(provaId));
    return correcoesVisiveis(u, linhas, provasDemo(db));
  },

  listTurmas: () => lerDemo().turmas,
  saveTurma: ({ turma }) => {
    const db = lerDemo();
    const nome = normalizarTurma(turma.nome_turma);
    const ano = Number(turma.ano_letivo) || Number(db.config.ANO_LETIVO_ATUAL);
    const id = turma.id_turma || idTurma(nome, ano);
    const existente = db.turmas.find((t) => t.id_turma === id) || {};
    const r = upsertDemo(db, 'turmas', { ...existente, ...turma, nome_turma: nome, ano_letivo: ano, id_turma: id, ativa: turma.ativa !== false }, 'id_turma');
    gravarDemo(db);
    return r;
  },
  listAlunos: () => lerDemo().alunos,
  saveAluno: ({ aluno }) => {
    const db = lerDemo();
    const r = upsertDemo(db, 'alunos', { ...aluno, nome_normalizado: normalizarNome(aluno.nome) }, 'matricula');
    gravarDemo(db);
    return r;
  },
  transferirAluno: ({ matricula, novaTurma }) => {
    const db = lerDemo();
    const reg = db.alunos.find((a) => String(a.matricula) === String(matricula));
    if (!reg) throw new ApiError('Aluno não encontrado.', 'NAO_ENCONTRADO');
    const a = conv.alunoApp(reg);
    const r = reconciliarAlunos(db.alunos.map(conv.alunoApp), db.turmas, [{ matricula: a.matricula, nome: a.nome, turma: novaTurma }], { anoLetivo: db.config.ANO_LETIVO_ATUAL });
    const liberados = aplicarNaBaseDemo(db, r);
    registrarLogDemo(db, 'manual', '—', r.resumo, `Transferência: ${a.nome} ${a.turma_atual} -> ${novaTurma}`);
    gravarDemo(db);
    return { resumo: r.resumo, espelhosAtualizados: liberados };
  },
  syncAlunosLote: ({ registros, modoCompleto, escopo, simular, arquivo }) => {
    const db = lerDemo();
    const r = reconciliarAlunos(db.alunos.map(conv.alunoApp), db.turmas, registros, { anoLetivo: db.config.ANO_LETIVO_ATUAL, modoCompleto, escopo });
    if (simular) return { simulado: true, resumo: r.resumo, itens: r.itens };
    const liberados = aplicarNaBaseDemo(db, r);
    registrarLogDemo(db, 'site', arquivo, r.resumo, `${r.resumo.inseridos} novos, ${r.resumo.atualizados_turma} trocas, ${r.resumo.desativados} desativados, ${liberados} espelho(s) ajustado(s)`);
    gravarDemo(db);
    return { simulado: false, resumo: r.resumo, itens: r.itens, espelhosAtualizados: liberados };
  },
  processarPastaAgora: () => { throw new ApiError('Na demonstração não há pasta do Drive. Use "Atualizar lista".', 'DEMO'); },
  promoverTurmasAnoLetivo: ({ mapa, novoAno }) => {
    const db = lerDemo();
    const r = promoverTurmas(db.alunos.map(conv.alunoApp), db.turmas, db.espelhos.map(conv.espelhoApp), mapa, novoAno);
    db.alunos = r.alunos.map(conv.alunoPlanilha);
    db.turmas = r.turmas;
    db.espelhos = r.espelhos.map(conv.espelhoPlanilha);
    db.config.ANO_LETIVO_ATUAL = String(novoAno);
    registrarLogDemo(db, 'virada_ano', '—', r.resumo, `Virada para ${novoAno}: ${r.resumo.promovidos} promovidos, ${r.resumo.egressos} egressos, ${r.resumo.espelhos_arquivados} espelhos arquivados`);
    gravarDemo(db);
    return { resumo: r.resumo };
  },
  listLogs: () => lerDemo().logs,

  listEspelhos: (_, u) => { const db = lerDemo(); return db.espelhos.filter((e) => podeVerEspelho(u, db.turmas, e.turma, e.ano_letivo)); },
  saveEspelho: ({ espelho }, u) => {
    const db = lerDemo();
    if (!podeVerEspelho(u, db.turmas, espelho.turma, espelho.ano_letivo)) throw new ApiError('Só o(a) diretor(a) desta turma e a Coordenação editam o espelho de sala.', 'PERMISSAO');
    const r = upsertDemo(db, 'espelhos', espelho); gravarDemo(db); return r;
  },
  definirDiretoresTurma: ({ mapa }) => {
    const db = lerDemo();
    const alteradas = aplicarDiretoresTurma(db.turmas, db.usuarios, mapa, agoraIso());
    alteradas.forEach((t) => upsertDemo(db, 'turmas', t, 'id_turma'));
    gravarDemo(db);
    return { alteradas: alteradas.length };
  },
  deleteEspelho: ({ id }) => { const db = lerDemo(); db.espelhos = db.espelhos.filter((e) => e.id !== id); gravarDemo(db); return { removido: true }; },

  listUsuarios: () => lerDemo().usuarios.map(usuarioPublico),
  saveUsuario: ({ usuario }, u) => {
    const db = lerDemo();
    const reg = validarCadastroUsuario(db.usuarios, usuario, u, novoId('u'));
    const existente = db.usuarios.find((x) => x.id === reg.id);
    const pin = existente ? '' : pinAleatorio();
    upsertDemo(db, 'usuarios', { ...reg, pin_demo: existente ? existente.pin_demo : pin, atualizado_em: agoraIso() });
    gravarDemo(db);
    return { usuario: usuarioPublico(reg), pin };
  },
  importarUsuarios: ({ usuarios }, u) => {
    const db = lerDemo();
    const regs = validarLoteUsuarios(db.usuarios, usuarios, u, () => novoId('u'));
    const criados = regs.map((reg) => {
      const pin = pinAleatorio();
      upsertDemo(db, 'usuarios', { ...reg, pin_demo: pin, atualizado_em: agoraIso() });
      return { usuario: usuarioPublico(reg), pin };
    });
    gravarDemo(db);
    return { criados };
  },
  redefinirPin: ({ id }) => {
    const db = lerDemo();
    const reg = db.usuarios.find((x) => x.id === id);
    if (!reg) throw new ApiError('Usuário não encontrado.', 'NAO_ENCONTRADO');
    reg.pin_demo = pinAleatorio();
    reg.atualizado_em = agoraIso();
    gravarDemo(db);
    return { pin: reg.pin_demo };
  },
  listChavesPerfil: () => {
    const db = lerDemo();
    return ['Professor', 'PCA'].flatMap((perfil) => AREAS_VALIDAS.map((area) => ({ perfil, area, configurada: Boolean(db.chaves[`${perfil}|${area}`]) })));
  },
  salvarChavePerfil: ({ perfil, area, chave }) => {
    const db = lerDemo();
    const k = `${perfil}|${area}`;
    if (chave && String(chave).length < 6) throw new ApiError('A chave precisa ter pelo menos 6 caracteres.', 'VALIDACAO');
    if (chave) db.chaves[k] = String(chave); else delete db.chaves[k];
    gravarDemo(db);
    return { perfil, area, configurada: Boolean(chave) };
  },
};

/** Pessoas da demonstração, para o seletor "Visualizar como". */
export function usuariosDemo() {
  return lerDemo().usuarios.filter((u) => u.ativo !== false).map(usuarioPublico);
}

export function entrarDemoComo(id, compartilhado = getSessao()?.compartilhado ?? true) {
  const u = usuariosDemo().find((x) => x.id === id);
  if (!u) throw new ApiError('Usuário da demonstração não encontrado.', 'LOGIN');
  gravarSessao({ demo: true, usuario: u, compartilhado });
  return u;
}

// --- Chamada remota ---

async function chamarRemoto(acao, payload, { url, token }) {
  if (!url) throw new ApiError('Endereço do servidor não configurado.', 'SEM_CONEXAO');
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), acao === 'gerarProvaOficial' ? 180000 : CONFIG.TIMEOUT_MS);
  let resposta;
  try {
    resposta = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: acao, token, payload }),
      signal: controle.signal,
      redirect: 'follow',
    });
  } catch (e) {
    throw new ApiError(e.name === 'AbortError' ? 'Tempo esgotado ao falar com o servidor.' : 'Falha de rede: verifique a internet e o endereço do servidor.', 'REDE');
  } finally {
    clearTimeout(timer);
  }
  let corpo;
  try {
    corpo = await resposta.json();
  } catch {
    throw new ApiError('O servidor respondeu de forma inesperada. Confira se o endereço termina em /exec e se a implantação permite acesso a "Qualquer pessoa".', 'FORMATO');
  }
  if (!corpo.ok) throw new ApiError(corpo.error || 'Erro no servidor.', corpo.codigo || 'ERRO');
  return corpo.dados;
}

const LEITURAS_CACHE = new Set(['listQuestoes', 'listProvas', 'listAlunos', 'listTurmas', 'listEspelhos', 'getConfig']);

async function executar(acao, payload = {}) {
  const sessao = getSessao();
  if (!sessao) {
    window.dispatchEvent(new CustomEvent('portal:acesso-negado'));
    throw new ApiError('Sessão encerrada. Entre novamente.', 'SEM_SESSAO');
  }
  if (sessao.demo) {
    exigirPerfilNaRota(sessao.usuario, acao);
    return OPS_DEMO[acao](JSON.parse(JSON.stringify(payload)), sessao.usuario);
  }

  try {
    const dados = await chamarRemoto(acao, payload, sessao);
    if (LEITURAS_CACHE.has(acao)) {
      const cache = lerJson(armazenamento(), CHAVE_CACHE, {});
      cache[acao] = dados;
      try { armazenamento().setItem(CHAVE_CACHE, JSON.stringify(cache)); } catch { /* cache é opcional */ }
    }
    return dados;
  } catch (e) {
    if (e.codigo === 'REDE' && LEITURAS_CACHE.has(acao)) {
      const cache = lerJson(armazenamento(), CHAVE_CACHE, {});
      if (cache[acao]) {
        toast('Sem conexão: exibindo a última cópia carregada neste navegador.', 'aviso');
        return cache[acao];
      }
    }
    if (e.codigo === 'TOKEN') window.dispatchEvent(new CustomEvent('portal:acesso-negado', { detail: e.message }));
    throw e;
  }
}

/** Entrada com perfil + área + login + PIN (ou chave do perfil). Grava a sessão. */
export async function entrar({ url = '', perfil, area = '', disciplina = '', login = '', pin, compartilhado = true, demo = false }) {
  const dados = { perfil, area: perfil === 'Coordenacao' ? 'Geral' : area, disciplina, login: login.trim(), pin: String(pin || '').trim(), lembrar: !compartilhado };
  if (!dados.pin) throw new ApiError('Informe o PIN.', 'LOGIN');
  if (demo) {
    const usuario = autenticarDemo(dados);
    const comDisciplina = !login && disciplina ? { disciplina, disciplinas: [disciplina] } : {};
    gravarSessao({ demo: true, usuario: { ...usuario, ...comDisciplina }, compartilhado });
    return usuario;
  }
  let r;
  try {
    r = await chamarRemoto('login', dados, { url, token: '' });
  } catch (e) {
    // A rota de entrada nunca pede token: essa resposta vem de um Code.gs anterior ainda publicado.
    if (e.codigo === 'TOKEN') {
      throw new ApiError('O servidor da escola ainda está na versão anterior do sistema. A Coordenação precisa colar o Code.gs novo no Apps Script, rodar setupAmbiente e publicar uma nova versão da implantação.', 'SERVIDOR_DESATUALIZADO');
    }
    throw e;
  }
  gravarSessao({ url, token: r.token, expira: r.expira, usuario: r.usuario, compartilhado });
  return r.usuario;
}

// --- API pública (sempre no formato da aplicação) ---

export const api = {
  ping: () => executar('ping'),
  getConfig: () => executar('getConfig'),
  validarTemplate: () => executar('validarTemplate'),
  salvarTemplate: (templateUrlOuId) => executar('salvarTemplate', { templateUrlOuId }),

  listQuestoes: async () => (await executar('listQuestoes')).map(conv.questaoApp),
  saveQuestao: async (q) => conv.questaoApp(await executar('saveQuestao', { questao: conv.questaoPlanilha(q) })),
  bulkSaveQuestoes: (lista) => executar('bulkSaveQuestoes', { questoes: lista.map(conv.questaoPlanilha) }),
  deleteQuestao: (id) => executar('deleteQuestao', { id }),
  uploadImagemQuestao: (base64, mimeType, nome) => executar('uploadImagemQuestao', { base64, mimeType, nome }),
  imagensQuestoes: (ids) => executar('imagensQuestoes', { ids }),

  listProvas: async () => (await executar('listProvas')).map(conv.provaApp),
  saveProva: async (p) => conv.provaApp(await executar('saveProva', { prova: conv.provaPlanilha(p) })),
  deleteProva: (id) => executar('deleteProva', { id }),
  moverProva: async (id, acao, comentario = '') => conv.provaApp(await executar('moverProva', { id, acao, comentario })),
  consolidarProvas: async (ids, dados) => conv.provaApp(await executar('consolidarProvas', { ids, dados })),
  desfazerCaderno: (id) => executar('desfazerCaderno', { id }),
  gerarProvaOficial: (id, opcoes) => executar('gerarProvaOficial', { id, ...opcoes }),

  // Correção de cartões (página /correcao)
  sessao: () => executar('sessao'),
  listProvasCorrecao: async () => (await executar('listProvasCorrecao')).map(conv.provaApp),
  pacoteCorrecao: (id) => executar('pacoteCorrecao', { id }),
  salvarCorrecoes: (lote) => executar('salvarCorrecoes', lote),
  listCorrecoes: (provaId = '') => executar('listCorrecoes', { provaId }),

  listTurmas: async () => (await executar('listTurmas')).map(conv.turmaApp),
  saveTurma: async (t) => conv.turmaApp(await executar('saveTurma', { turma: t })),
  listAlunos: async () => (await executar('listAlunos')).map(conv.alunoApp),
  saveAluno: async (a) => conv.alunoApp(await executar('saveAluno', { aluno: conv.alunoPlanilha(a) })),
  transferirAluno: (matricula, novaTurma) => executar('transferirAluno', { matricula, novaTurma }),
  syncAlunosLote: (opcoes) => executar('syncAlunosLote', opcoes),
  processarPastaAgora: () => executar('processarPastaAgora'),
  promoverTurmasAnoLetivo: (mapa, novoAno) => executar('promoverTurmasAnoLetivo', { mapa, novoAno }),
  listLogs: () => executar('listLogs'),

  listEspelhos: async () => (await executar('listEspelhos')).map(conv.espelhoApp),
  saveEspelho: async (e) => conv.espelhoApp(await executar('saveEspelho', { espelho: conv.espelhoPlanilha(e) })),
  deleteEspelho: (id) => executar('deleteEspelho', { id }),
  definirDiretoresTurma: (mapa) => executar('definirDiretoresTurma', { mapa }),

  listUsuarios: () => executar('listUsuarios'),
  saveUsuario: (usuario) => executar('saveUsuario', { usuario }),
  redefinirPin: (id) => executar('redefinirPin', { id }),
  importarUsuarios: (usuarios) => executar('importarUsuarios', { usuarios }),
  listChavesPerfil: () => executar('listChavesPerfil'),
  salvarChavePerfil: (perfil, area, chave) => executar('salvarChavePerfil', { perfil, area, chave }),
  salvarCalendario: (dados) => executar('salvarCalendario', dados),
};
