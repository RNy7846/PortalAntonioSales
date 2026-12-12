// Regras do fluxo de provas (Professor -> PCA -> Coordenação) e permissões por perfil.
// Funções puras, sem DOM. O mesmo código é copiado para apps-script/Code.gs por
// apps-script/embutir-motor.js: o modo demonstração e o servidor aplicam as mesmas regras.

const STATUS_PROVA = {
  RASCUNHO: 'Rascunho',
  AGUARDANDO_PCA: 'Aguardando PCA',
  AJUSTES: 'Ajustes solicitados',
  AGUARDANDO_COORD: 'Aguardando Coordenação',
  APROVADA: 'Aprovada para impressão',
  IMPRESSA: 'Impressa',
};

// Linha do tempo exibida ao professor (Ajustes solicitados é um desvio, não uma etapa).
const ETAPAS_PROVA = ['Rascunho', 'Aguardando PCA', 'Aguardando Coordenação', 'Aprovada para impressão', 'Impressa'];

const ACOES_FLUXO = {
  enviar_pca: { de: ['Rascunho', 'Ajustes solicitados'], para: 'Aguardando PCA', quem: 'Professor', rotulo: 'Enviada ao PCA' },
  devolver_professor: { de: ['Aguardando PCA'], para: 'Ajustes solicitados', quem: 'PCA', comentario: true, rotulo: 'Devolvida ao professor' },
  enviar_coordenacao: { de: ['Aguardando PCA', 'Ajustes solicitados'], para: 'Aguardando Coordenação', quem: 'PCA', rotulo: 'Enviada à Coordenação' },
  devolver_pca: { de: ['Aguardando Coordenação'], para: 'Ajustes solicitados', quem: 'Coordenacao', comentario: true, rotulo: 'Devolvida ao PCA' },
  aprovar: { de: ['Aguardando Coordenação'], para: 'Aprovada para impressão', quem: 'Coordenacao', rotulo: 'Aprovada para impressão' },
  marcar_impressa: { de: ['Aprovada para impressão'], para: 'Impressa', quem: 'Coordenacao', rotulo: 'Marcada como impressa' },
};

const PERFIS_VALIDOS = ['Professor', 'PCA', 'Coordenacao'];
const AREAS_VALIDAS = ['Linguagens', 'Matemática', 'Ciências da Natureza', 'Ciências Humanas', 'Eletivas'];
const TODOS_PERFIS = PERFIS_VALIDOS;
const SO_COORDENACAO = ['Coordenacao'];

// Perfis aceitos em cada rota. As checagens por registro (autoria, área, status) ficam nas funções abaixo.
const PERMISSOES_ROTAS = {
  ping: TODOS_PERFIS, sessao: TODOS_PERFIS, getConfig: TODOS_PERFIS,
  listQuestoes: TODOS_PERFIS, saveQuestao: TODOS_PERFIS, bulkSaveQuestoes: TODOS_PERFIS, deleteQuestao: TODOS_PERFIS,
  uploadImagemQuestao: TODOS_PERFIS, imagensQuestoes: TODOS_PERFIS,
  listProvas: TODOS_PERFIS, saveProva: TODOS_PERFIS, deleteProva: TODOS_PERFIS, moverProva: TODOS_PERFIS,
  consolidarProvas: ['PCA', 'Coordenacao'], desfazerCaderno: ['PCA', 'Coordenacao'],
  gerarProvaOficial: SO_COORDENACAO,
  validarTemplate: SO_COORDENACAO, salvarTemplate: SO_COORDENACAO,
  listTurmas: TODOS_PERFIS, listAlunos: TODOS_PERFIS, listEspelhos: TODOS_PERFIS, saveEspelho: TODOS_PERFIS,
  deleteEspelho: SO_COORDENACAO, definirDiretoresTurma: SO_COORDENACAO, saveTurma: SO_COORDENACAO, saveAluno: SO_COORDENACAO, transferirAluno: SO_COORDENACAO,
  syncAlunosLote: SO_COORDENACAO, processarPastaAgora: SO_COORDENACAO, promoverTurmasAnoLetivo: SO_COORDENACAO,
  listLogs: SO_COORDENACAO,
  listUsuarios: SO_COORDENACAO, saveUsuario: SO_COORDENACAO, redefinirPin: SO_COORDENACAO, importarUsuarios: SO_COORDENACAO,
  listChavesPerfil: SO_COORDENACAO, salvarChavePerfil: SO_COORDENACAO, salvarCalendario: SO_COORDENACAO,
  // Correção de cartões: as checagens por prova ficam em podeCorrigirProva e correcoesVisiveis
  listProvasCorrecao: TODOS_PERFIS, pacoteCorrecao: TODOS_PERFIS, salvarCorrecoes: TODOS_PERFIS, listCorrecoes: TODOS_PERFIS,
};

function falhaFluxo(mensagem, codigo) {
  const e = new Error(mensagem);
  e.codigo = codigo || 'PERMISSAO';
  return e;
}

function exigirPerfilNaRota(usuario, acao) {
  const perfis = PERMISSOES_ROTAS[acao];
  if (!perfis) throw falhaFluxo('Ação desconhecida: ' + acao, 'ACAO_INVALIDA');
  if (!usuario || perfis.indexOf(usuario.perfil) < 0) throw falhaFluxo('Seu perfil não tem acesso a esta ação.');
}

const ehCoordenacao = (u) => Boolean(u) && u.perfil === 'Coordenacao';
const ehPcaDaArea = (u, area) => Boolean(u) && u.perfil === 'PCA' && u.area === area;

// --- Questões ---

function podeCriarQuestaoNaArea(usuario, area) {
  if (ehCoordenacao(usuario)) return true;
  return area === usuario.area || area === 'Eletivas';
}

function podeEditarQuestao(usuario, questao) {
  if (ehCoordenacao(usuario)) return true;
  if (ehPcaDaArea(usuario, questao.area)) return true;
  return Boolean(questao.autor_id) && questao.autor_id === usuario.id;
}

function podeExcluirQuestao(usuario, questao, provas) {
  if (!podeEditarQuestao(usuario, questao)) return false;
  return !(provas || []).some((p) => p.status !== 'Rascunho' && (p.questoes_ids || []).indexOf(questao.id) >= 0);
}

/** Valida e completa uma questão antes de gravar. Autor e área são conferidos aqui, não no navegador. */
function prepararQuestaoParaSalvar(questoes, recebida, usuario, agora, novoId) {
  const q = Object.assign({}, recebida);
  if (!String(q.enunciado || '').trim()) throw falhaFluxo('O enunciado é obrigatório.', 'VALIDACAO');
  if (AREAS_VALIDAS.indexOf(q.area) < 0 || !q.disciplina || !q.serie) throw falhaFluxo('Informe área, disciplina e série.', 'VALIDACAO');
  const existente = q.id ? (questoes || []).filter((x) => x.id === q.id)[0] : null;
  if (existente) {
    if (!podeEditarQuestao(usuario, existente)) throw falhaFluxo('Você só pode editar as suas questões (o PCA edita as da área).');
    q.autor_id = existente.autor_id;
    q.autor_nome = existente.autor_nome;
  } else {
    q.id = q.id || novoId;
    q.autor_id = usuario.id;
    q.autor_nome = usuario.nome;
  }
  if (!podeCriarQuestaoNaArea(usuario, q.area) && !(existente && existente.area === q.area)) {
    throw falhaFluxo('Cadastre questões da sua área (' + usuario.area + ') ou de Eletivas.');
  }
  q.atualizado_em = agora;
  return q;
}

// --- Provas ---

/** Mapa id da prova de origem -> caderno da área que a reuniu. */
function indiceCadernos(provas) {
  const mapa = {};
  (provas || []).forEach((p) => {
    if (p.tipo_caderno === 'Area_Consolidada') (p.provas_origem_ids || []).forEach((id) => { mapa[id] = p; });
  });
  return mapa;
}

/** Com quem a prova está agora: 'Professor' | 'PCA' | 'Coordenacao' | ''. */
function comQuemEsta(prova) {
  switch (prova.status) {
    case 'Rascunho': return prova.tipo_caderno === 'Area_Consolidada' ? 'PCA' : 'Professor';
    case 'Aguardando PCA': return 'PCA';
    case 'Ajustes solicitados': {
      if (prova.tipo_caderno === 'Area_Consolidada') return 'PCA';
      const h = (prova.historico || []).filter((x) => x.para === 'Ajustes solicitados');
      return h.length && h[h.length - 1].acao === 'devolver_pca' ? 'PCA' : 'Professor';
    }
    case 'Aguardando Coordenação':
    case 'Aprovada para impressão': return 'Coordenacao';
    default: return '';
  }
}

function ocupaPapel(usuario, papel, prova) {
  if (papel === 'Professor') return prova.autor_id === usuario.id;
  if (papel === 'PCA') return ehPcaDaArea(usuario, prova.area) || ehCoordenacao(usuario);
  if (papel === 'Coordenacao') return ehCoordenacao(usuario);
  return false;
}

function podeEditarProva(usuario, prova, provas) {
  if (indiceCadernos(provas)[prova.id]) return false;
  const papel = comQuemEsta(prova);
  if (papel === 'Coordenacao' && prova.status !== 'Aguardando Coordenação') return false;
  return Boolean(papel) && ocupaPapel(usuario, papel, prova);
}

const CAMPOS_EDITAVEIS_PROVA = ['titulo', 'serie', 'turmas', 'bimestre', 'data_aplicacao', 'valor', 'questoes_ids', 'embaralhar_alternativas'];

/**
 * Prepara uma prova para gravar. Status, histórico, autoria e vínculos nunca vêm do navegador:
 * só os campos de montagem podem mudar, e só por quem está com a prova.
 */
function prepararProvaParaSalvar(provas, recebida, usuario, agora, novoId, anoLetivo) {
  const existente = recebida.id ? (provas || []).filter((p) => p.id === recebida.id)[0] : null;
  let p;
  if (existente) {
    if (!podeEditarProva(usuario, existente, provas)) throw falhaFluxo('Esta prova não está com você para edição.');
    p = JSON.parse(JSON.stringify(existente));
    CAMPOS_EDITAVEIS_PROVA.forEach((c) => { if (recebida[c] !== undefined) p[c] = recebida[c]; });
    // A disciplina só muda enquanto a prova ainda é do professor
    if (p.tipo_caderno !== 'Area_Consolidada' && comQuemEsta(existente) === 'Professor' && recebida.disciplinas) {
      if (recebida.area !== existente.area) throw falhaFluxo('A área da prova não pode ser trocada. Crie uma nova prova.', 'VALIDACAO');
      p.disciplinas = recebida.disciplinas;
    }
  } else {
    if (AREAS_VALIDAS.indexOf(recebida.area) < 0) throw falhaFluxo('Área do conhecimento inválida.', 'VALIDACAO');
    if (!podeCriarQuestaoNaArea(usuario, recebida.area)) throw falhaFluxo('Monte provas da sua área (' + usuario.area + ').');
    p = {
      id: novoId, tipo_caderno: 'Disciplina', area: recebida.area, disciplinas: recebida.disciplinas || [],
      ano_letivo: recebida.ano_letivo || anoLetivo, autor_id: usuario.id, autor_nome: usuario.nome,
      pca_id: '', pca_nome: '', coordenador_id: '', coordenador_nome: '', status: 'Rascunho',
      provas_origem_ids: [], historico: [], observacao_revisao: '', pdf_file_id: '',
    };
    CAMPOS_EDITAVEIS_PROVA.forEach((c) => { p[c] = recebida[c]; });
  }
  p.questoes_ids = (p.questoes_ids || []).map(String).filter((v, i, a) => v && a.indexOf(v) === i);
  if (p.questoes_ids.length > 120) throw falhaFluxo('Limite de 120 questões por prova.', 'VALIDACAO');
  p.turmas = p.turmas || [];
  p.embaralhar_alternativas = Boolean(p.embaralhar_alternativas);
  p.atualizado_em = agora;
  return p;
}

function podeExcluirProva(usuario, prova) {
  if (prova.status !== 'Rascunho') return false;
  return prova.autor_id === usuario.id || ehCoordenacao(usuario);
}

/** Provas que o usuário pode ver. Rascunhos são privados de quem os escreveu. */
function provasVisiveis(usuario, provas) {
  const lista = provas || [];
  if (ehCoordenacao(usuario)) return lista.filter((p) => p.status !== 'Rascunho' || p.autor_id === usuario.id);
  if (usuario.perfil === 'PCA') {
    return lista.filter((p) => p.autor_id === usuario.id || (p.area === usuario.area && p.status !== 'Rascunho'));
  }
  const minhas = {};
  lista.forEach((p) => { if (p.autor_id === usuario.id) minhas[p.id] = true; });
  return lista.filter((p) => minhas[p.id]
    || (p.tipo_caderno === 'Area_Consolidada' && (p.provas_origem_ids || []).some((id) => minhas[id])));
}

/** Quantas provas aguardam uma ação do usuário (contador da aba Provas). */
function contarPendencias(usuario, provas) {
  const cadernos = indiceCadernos(provas);
  return provasVisiveis(usuario, provas).filter((p) => {
    if (cadernos[p.id]) return false;
    const papel = comQuemEsta(p);
    if (usuario.perfil === 'Professor') return p.status === 'Ajustes solicitados' && papel === 'Professor' && p.autor_id === usuario.id;
    if (usuario.perfil === 'PCA') return papel === 'PCA' && p.status !== 'Rascunho' && ehPcaDaArea(usuario, p.area);
    return p.status === 'Aguardando Coordenação';
  }).length;
}

function registroHistorico(usuario, acao, de, para, comentario, agora) {
  return {
    data: agora, autor_id: usuario.id, autor: usuario.nome, perfil: usuario.perfil,
    acao: acao, de: de, para: para, comentario: String(comentario || '').trim(),
  };
}

function validarProvaCompleta(p) {
  const faltando = [];
  if (!String(p.titulo || '').trim()) faltando.push('título');
  if (!p.serie) faltando.push('série');
  if (!p.bimestre) faltando.push('bimestre');
  if (!(p.disciplinas || []).length) faltando.push('disciplina');
  if (!(p.questoes_ids || []).length) faltando.push('questões');
  if (faltando.length) throw falhaFluxo('Antes de enviar, preencha: ' + faltando.join(', ') + '.', 'VALIDACAO');
}

/**
 * Move a prova no fluxo. Retorna a prova atualizada (cópia).
 * acao: enviar_pca | devolver_professor | enviar_coordenacao | devolver_pca | aprovar | marcar_impressa
 */
function transicionarProva(provas, id, acao, usuario, comentario, agora) {
  const regra = ACOES_FLUXO[acao];
  if (!regra) throw falhaFluxo('Movimentação desconhecida.', 'VALIDACAO');
  const atual = (provas || []).filter((p) => p.id === id)[0];
  if (!atual) throw falhaFluxo('Prova não encontrada.', 'NAO_ENCONTRADO');
  if (indiceCadernos(provas)[id]) throw falhaFluxo('Esta prova já faz parte de um caderno da área. Movimente o caderno.', 'VALIDACAO');
  if (regra.de.indexOf(atual.status) < 0) throw falhaFluxo('A prova está em "' + atual.status + '" e não pode ser movida assim.', 'VALIDACAO');
  const papel = comQuemEsta(atual);
  if (papel !== regra.quem) throw falhaFluxo('A prova não está com o ' + (regra.quem === 'Coordenacao' ? 'a Coordenação' : regra.quem) + ' neste momento.', 'VALIDACAO');
  if (!ocupaPapel(usuario, regra.quem, atual)) throw falhaFluxo('Você não pode movimentar esta prova.');
  const texto = String(comentario || '').trim();
  if (regra.comentario && texto.length < 5) throw falhaFluxo('Escreva o motivo da devolução (pelo menos uma frase curta).', 'VALIDACAO');
  if (acao === 'enviar_pca' || acao === 'enviar_coordenacao') validarProvaCompleta(atual);

  const p = JSON.parse(JSON.stringify(atual));
  p.status = regra.para;
  p.historico = (p.historico || []).concat([registroHistorico(usuario, acao, atual.status, regra.para, texto, agora)]);
  p.observacao_revisao = regra.comentario ? texto : '';
  if (regra.quem === 'PCA') { p.pca_id = usuario.id; p.pca_nome = usuario.nome; }
  if (regra.quem === 'Coordenacao') { p.coordenador_id = usuario.id; p.coordenador_nome = usuario.nome; }
  p.atualizado_em = agora;
  return p;
}

/**
 * PCA reúne provas da mesma área, série e bimestre (ex.: Física + Química + Biologia)
 * em um Caderno da Área. Retorna { caderno, origens }.
 */
function consolidarCaderno(provas, ids, usuario, dados, agora, novoId) {
  const lista = (ids || []).map((id) => (provas || []).filter((p) => p.id === id)[0]);
  if (lista.length < 2 || lista.some((p) => !p)) throw falhaFluxo('Selecione pelo menos duas provas recebidas.', 'VALIDACAO');
  const cadernos = indiceCadernos(provas);
  const base = lista[0];
  lista.forEach((p) => {
    if (p.tipo_caderno === 'Area_Consolidada') throw falhaFluxo('Um caderno não pode entrar em outro caderno.', 'VALIDACAO');
    if (p.status !== 'Aguardando PCA' || cadernos[p.id]) throw falhaFluxo('Só entram no caderno provas recebidas e ainda não consolidadas.', 'VALIDACAO');
    if (p.area !== base.area || p.serie !== base.serie || p.bimestre !== base.bimestre || String(p.ano_letivo) !== String(base.ano_letivo)) {
      throw falhaFluxo('As provas precisam ser da mesma área, série e bimestre.', 'VALIDACAO');
    }
  });
  if (!(ehPcaDaArea(usuario, base.area) || ehCoordenacao(usuario))) throw falhaFluxo('Só o PCA da área pode montar este caderno.');

  const unicos = (arr) => arr.filter((v, i) => v && arr.indexOf(v) === i);
  const disciplinas = unicos([].concat.apply([], lista.map((p) => p.disciplinas || [])));
  const titulo = String((dados && dados.titulo) || '').trim() || ('Caderno de ' + base.area + ' · ' + base.serie + ' · ' + base.bimestre);
  const caderno = {
    id: novoId, titulo: titulo, tipo_caderno: 'Area_Consolidada', area: base.area, disciplinas: disciplinas,
    serie: base.serie, turmas: unicos([].concat.apply([], lista.map((p) => p.turmas || []))),
    bimestre: base.bimestre, ano_letivo: base.ano_letivo,
    data_aplicacao: (dados && dados.data_aplicacao) || base.data_aplicacao || '', valor: (dados && dados.valor) || base.valor || '',
    autor_id: usuario.id, autor_nome: usuario.nome, pca_id: usuario.id, pca_nome: usuario.nome, coordenador_id: '', coordenador_nome: '',
    status: 'Aguardando PCA',
    questoes_ids: unicos([].concat.apply([], lista.map((p) => p.questoes_ids || []))),
    provas_origem_ids: lista.map((p) => p.id), embaralhar_alternativas: false,
    historico: [registroHistorico(usuario, 'consolidar', '', 'Aguardando PCA', 'Caderno montado com ' + disciplinas.join(', '), agora)],
    observacao_revisao: '', pdf_file_id: '', atualizado_em: agora,
  };
  const origens = lista.map((p) => {
    const o = JSON.parse(JSON.stringify(p));
    o.historico = (o.historico || []).concat([registroHistorico(usuario, 'consolidar', p.status, p.status, 'Reunida no caderno "' + titulo + '"', agora)]);
    o.atualizado_em = agora;
    return o;
  });
  return { caderno: caderno, origens: origens };
}

/** Desfaz um caderno que ainda está com o PCA: as provas voltam para a fila. */
function desfazerCaderno(provas, id, usuario, agora) {
  const caderno = (provas || []).filter((p) => p.id === id)[0];
  if (!caderno || caderno.tipo_caderno !== 'Area_Consolidada') throw falhaFluxo('Caderno não encontrado.', 'NAO_ENCONTRADO');
  if (comQuemEsta(caderno) !== 'PCA' || !ocupaPapel(usuario, 'PCA', caderno)) throw falhaFluxo('Só é possível desfazer um caderno que está com o PCA.', 'VALIDACAO');
  const origens = (provas || []).filter((p) => (caderno.provas_origem_ids || []).indexOf(p.id) >= 0).map((p) => {
    const o = JSON.parse(JSON.stringify(p));
    o.historico = (o.historico || []).concat([registroHistorico(usuario, 'desfazer_caderno', p.status, p.status, 'Caderno desfeito; prova de volta à fila do PCA', agora)]);
    o.atualizado_em = agora;
    return o;
  });
  return { removerId: id, origens: origens };
}

// --- Usuários (cadastro feito pela Coordenação) ---

function normalizarLogin(s) {
  return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9._-]/g, '');
}

/** Disciplinas de uma pessoa: guardadas numa só célula, separadas por vírgula ("Língua Portuguesa, Inglês"). */
function listaDisciplinas(valor) {
  const lista = Array.isArray(valor) ? valor : String(valor || '').split(/\s*[,;]\s*/);
  const saida = [];
  lista.forEach(function (d) {
    const t = String(d || '').trim().replace(/\s+/g, ' ');
    if (t && saida.indexOf(t) < 0) saida.push(t);
  });
  return saida;
}

/** Valida o cadastro e devolve o registro sem PIN. */
function validarCadastroUsuario(usuarios, dados, editor, novoId) {
  const lista = usuarios || [];
  const nome = String(dados.nome || '').trim().replace(/\s+/g, ' ');
  const login = normalizarLogin(dados.login);
  if (nome.length < 3) throw falhaFluxo('Informe o nome completo.', 'VALIDACAO');
  if (login.length < 3) throw falhaFluxo('O login precisa de pelo menos 3 letras (use letras, números e ponto).', 'VALIDACAO');
  if (PERFIS_VALIDOS.indexOf(dados.perfil) < 0) throw falhaFluxo('Perfil inválido.', 'VALIDACAO');
  const area = dados.perfil === 'Coordenacao' ? 'Geral' : dados.area;
  if (dados.perfil !== 'Coordenacao' && AREAS_VALIDAS.indexOf(area) < 0) throw falhaFluxo('Escolha a área do conhecimento.', 'VALIDACAO');
  const existente = dados.id ? lista.filter((u) => u.id === dados.id)[0] : null;
  if (lista.some((u) => normalizarLogin(u.login) === login && (!existente || u.id !== existente.id))) {
    throw falhaFluxo('Já existe um usuário com o login "' + login + '".', 'VALIDACAO');
  }
  const ativo = dados.ativo !== false && String(dados.ativo) !== 'false';
  if (existente && existente.id === editor.id && (!ativo || dados.perfil !== 'Coordenacao')) {
    throw falhaFluxo('Você não pode desativar nem rebaixar o seu próprio acesso.', 'VALIDACAO');
  }
  return {
    id: existente ? existente.id : novoId, nome: nome, login: login, perfil: dados.perfil, area: area,
    disciplina: dados.perfil === 'Coordenacao' ? '' : listaDisciplinas(dados.disciplinas || dados.disciplina).join(', '), ativo: ativo,
  };
}

const MAX_LOTE_USUARIOS = 300;

/**
 * Valida um lote inteiro de cadastros novos (importação da lista de professores).
 * Ou todos passam, ou nada é gravado: o erro lista cada linha com problema.
 */
function validarLoteUsuarios(usuarios, lote, editor, gerarId) {
  const lista = (lote || []).filter(function (d) { return d && String(d.nome || '').trim(); });
  if (!lista.length) throw falhaFluxo('A lista está vazia.', 'VALIDACAO');
  if (lista.length > MAX_LOTE_USUARIOS) throw falhaFluxo('Importe no máximo ' + MAX_LOTE_USUARIOS + ' pessoas por vez.', 'VALIDACAO');
  const acumulado = (usuarios || []).slice();
  const registros = [];
  const erros = [];
  lista.forEach(function (d, i) {
    try {
      const reg = validarCadastroUsuario(acumulado, Object.assign({}, d, { id: '' }), editor, gerarId());
      acumulado.push(reg);
      registros.push(reg);
    } catch (e) {
      erros.push('Linha ' + (i + 1) + ' (' + String(d.nome).trim() + '): ' + e.message);
    }
  });
  if (erros.length) throw falhaFluxo('Nada foi gravado. Corrija: ' + erros.join(' · '), 'VALIDACAO');
  return registros;
}

function usuarioPublico(u) {
  return { id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, area: u.area, disciplina: listaDisciplinas(u.disciplina).join(', '), disciplinas: listaDisciplinas(u.disciplina), ativo: u.ativo !== false && String(u.ativo) !== 'false', atualizado_em: u.atualizado_em || '' };
}

// --- Diretor(a) de turma e Espelho de Sala ---

const turmaAtiva = function (t) { return t && t.ativa !== false && String(t.ativa) !== 'false'; };

/** Turmas ativas que a pessoa dirige (nenhuma, uma ou várias). */
function turmasDirigidas(usuario, turmas) {
  if (!usuario || !usuario.id) return [];
  return (turmas || []).filter(function (t) { return turmaAtiva(t) && String(t.diretor_turma_id || '') === String(usuario.id); })
    .map(function (t) { return t.nome_turma; });
}

/** O Espelho de Sala de uma turma é visto e editado pela Coordenação e pelo(a) diretor(a) daquela turma. */
function podeVerEspelho(usuario, turmas, nomeTurma, ano) {
  if (!usuario) return false;
  if (usuario.perfil === 'Coordenacao') return true;
  return (turmas || []).some(function (t) {
    return t.nome_turma === nomeTurma && (!ano || Number(t.ano_letivo) === Number(ano))
      && String(t.diretor_turma_id || '') === String(usuario.id);
  });
}

/** Mapa { id_turma: id da pessoa | '' } enviado pela Coordenação; devolve as turmas alteradas. */
function aplicarDiretoresTurma(turmas, usuarios, mapa, agora) {
  const alteradas = [];
  Object.keys(mapa || {}).forEach(function (idTurmaAlvo) {
    const t = (turmas || []).filter(function (x) { return String(x.id_turma) === String(idTurmaAlvo); })[0];
    if (!t) throw falhaFluxo('Turma não encontrada.', 'NAO_ENCONTRADO');
    const idPessoa = String(mapa[idTurmaAlvo] || '');
    let nome = '';
    if (idPessoa) {
      const u = (usuarios || []).filter(function (x) { return String(x.id) === idPessoa; })[0];
      if (!u || u.ativo === false || String(u.ativo) === 'false' || ['Professor', 'PCA'].indexOf(u.perfil) < 0) {
        throw falhaFluxo('Escolha um professor ou PCA ativo para dirigir a turma ' + t.nome_turma + '.', 'VALIDACAO');
      }
      nome = u.nome;
    }
    if (String(t.diretor_turma_id || '') === idPessoa) return;
    alteradas.push(Object.assign({}, t, { diretor_turma_id: idPessoa, diretor_turma_nome: nome, atualizado_em: agora }));
  });
  return alteradas;
}

// --- Matriz de acompanhamento (Coordenação) ---

const SITUACOES_MATRIZ = ['Não enviado', 'Com o PCA', 'Recebida', 'Aprovada', 'Impressa'];

function nivelNaMatriz(prova) {
  const papel = comQuemEsta(prova);
  if (prova.status === 'Impressa') return 4;
  if (prova.status === 'Aprovada para impressão') return 3;
  if (prova.status === 'Aguardando Coordenação') return 2;
  if (papel === 'PCA') return 1;
  return 0;
}

/** Situação de uma célula Série x Área: a etapa da prova mais atrasada daquela área. */
function situacaoMatriz(provas, serie, area, bimestre, ano) {
  const cadernos = indiceCadernos(provas);
  const doBloco = (provas || []).filter((p) => p.serie === serie && p.area === area && p.bimestre === bimestre
    && String(p.ano_letivo) === String(ano) && !cadernos[p.id]);
  if (!doBloco.length) return { nivel: 0, rotulo: SITUACOES_MATRIZ[0], total: 0 };
  const nivel = Math.min.apply(null, doBloco.map(nivelNaMatriz));
  return { nivel: nivel, rotulo: SITUACOES_MATRIZ[nivel], total: doBloco.length };
}

// --- Correção de cartões (página /correcao, integrada ao portal) ---

const LETRAS_PROVA = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const STATUS_CORRECAO = ['Aprovada para impressão', 'Impressa'];
const MAX_RESULTADOS_LOTE = 400;

function hashTexto(texto) {
  let h = 2166136261;
  const s = String(texto);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Sorteio repetível: a mesma semente dá sempre a mesma sequência (navegador e servidor). */
function sorteador(semente) {
  let a = hashTexto(semente) || 1;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function embaralharFixo(lista, semente) {
  const a = lista.slice();
  const sorte = sorteador(semente);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(sorte() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/**
 * Alternativas e letra certa como saem impressas nesta prova. Com "Embaralhar alternativas" a ordem
 * vem do código da prova e da questão: o PDF oficial, o PDF simples e o gabarito da correção
 * saem sempre com as mesmas letras, quantas vezes forem gerados.
 */
function alternativasNaProva(prova, questao) {
  const alternativas = (questao.alternativas || []).map((a) => ({ letra: String(a.letra || '').toUpperCase(), texto: a.texto }));
  const certa = String(questao.gabarito || '').toUpperCase();
  if (!prova || !prova.embaralhar_alternativas || questao.tipo !== 'Múltipla Escolha' || alternativas.length < 2) {
    return { alternativas: alternativas, gabarito: certa };
  }
  const sorteadas = embaralharFixo(alternativas, String(prova.id) + '|' + String(questao.id))
    .map((a, i) => ({ letra: LETRAS_PROVA[i], texto: a.texto, original: a.letra }));
  const nova = sorteadas.filter((a) => a.original === certa)[0];
  return { alternativas: sorteadas, gabarito: nova ? nova.letra : '' };
}

/** Quem pode levar uma prova aprovada para a correção: Coordenação, o autor e quem é da área. */
function podeCorrigirProva(usuario, prova) {
  if (!usuario || !prova || STATUS_CORRECAO.indexOf(prova.status) < 0) return false;
  if (ehCoordenacao(usuario) || prova.autor_id === usuario.id) return true;
  return Boolean(usuario.area) && usuario.area === prova.area;
}

function provasParaCorrecao(usuario, provas) {
  return (provas || []).filter((p) => podeCorrigirProva(usuario, p));
}

/** Pacote que a página de correção transforma em avaliação: gabarito impresso, disciplinas e alunos. */
function montarPacoteCorrecao(prova, questoesPorId, alunos, escola) {
  const questoes = (prova.questoes_ids || []).map((id, i) => {
    const q = questoesPorId[id];
    if (!q) throw falhaFluxo('Uma questão desta prova não existe mais no banco (' + id + ').', 'NAO_ENCONTRADA');
    const objetiva = q.tipo === 'Múltipla Escolha';
    const r = alternativasNaProva(prova, q);
    return {
      numero: i + 1, questao_id: String(id), disciplina: String(q.disciplina || ''), descritor: String(q.descritor || ''),
      tipo: objetiva ? 'objetiva' : 'discursiva', gabarito: objetiva ? r.gabarito : '', alternativas: objetiva ? r.alternativas.length : 0,
    };
  });
  const turmas = (prova.turmas || []).map((nome) => ({
    nome: nome,
    alunos: (alunos || [])
      .filter((a) => String(a.turma_atual) === String(nome) && String(a.status || 'Ativo') === 'Ativo')
      .map((a) => ({ matricula: String(a.matricula || ''), nome: String(a.nome || '') }))
      .sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR')),
  }));
  return {
    versao: 1, escola: escola || '',
    prova: {
      id: prova.id, titulo: prova.titulo, tipo_caderno: prova.tipo_caderno, area: prova.area, disciplinas: prova.disciplinas || [],
      serie: prova.serie, turmas: prova.turmas || [], bimestre: prova.bimestre, ano_letivo: prova.ano_letivo,
      data_aplicacao: prova.data_aplicacao, valor: prova.valor, embaralhar_alternativas: Boolean(prova.embaralhar_alternativas),
    },
    questoes: questoes, turmas: turmas,
  };
}

function chaveAluno(matricula, nome) {
  if (String(matricula || '').trim()) return 'm:' + String(matricula).trim();
  return 'n:' + String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const numeroOuVazio = (v) => (v === '' || v === null || v === undefined || !isFinite(Number(v)) ? '' : Number(v));

/** Confere o lote de notas enviado pela correção e monta as linhas da aba "correcoes". */
function prepararCorrecoes(lote, usuario, agora, anoLetivo) {
  const av = (lote && lote.avaliacao) || {};
  if (!String(av.id || '').trim() || !String(av.titulo || '').trim()) throw falhaFluxo('Avaliação sem identificação.', 'VALIDACAO');
  const resultados = (lote && lote.resultados) || [];
  if (!resultados.length) throw falhaFluxo('Nenhuma nota para enviar: corrija os cartões primeiro.', 'VALIDACAO');
  if (resultados.length > MAX_RESULTADOS_LOTE) throw falhaFluxo('Envie no máximo ' + MAX_RESULTADOS_LOTE + ' notas por vez.', 'VALIDACAO');
  return resultados.map((r, i) => {
    const aluno = String(r.aluno || '').trim();
    if (!aluno || !String(r.turma || '').trim()) throw falhaFluxo('Linha ' + (i + 1) + ': informe o aluno e a turma.', 'VALIDACAO');
    if (numeroOuVazio(r.nota) === '') throw falhaFluxo('Linha ' + (i + 1) + ' (' + aluno + '): nota inválida.', 'VALIDACAO');
    return {
      id: String(av.id) + '|' + chaveAluno(r.matricula, aluno),
      avaliacao_id: String(av.id), avaliacao_titulo: String(av.titulo).trim(), prova_id: String(av.prova_id || ''),
      turma: String(r.turma).trim(), matricula: String(r.matricula || '').trim(), aluno: aluno,
      nota: Number(r.nota), nota_maxima: numeroOuVazio(r.nota_maxima), acertos: numeroOuVazio(r.acertos), total_questoes: numeroOuVazio(r.total_questoes),
      notas_disciplinas_json: JSON.stringify(r.disciplinas || []), resultado_questoes: String(r.resultado_questoes || '').replace(/[^CEBMAP-]/g, ''),
      respostas_json: JSON.stringify(r.respostas || []), corrigido_por_id: usuario.id, corrigido_por_nome: usuario.nome,
      ano_letivo: numeroOuVazio(av.ano_letivo) || anoLetivo || '', corrigido_em: agora,
    };
  });
}

/** Notas que o usuário vê no portal: a Coordenação todas; os demais, as que enviou e as das provas da sua área ou autoria. */
function correcoesVisiveis(usuario, linhas, provas) {
  if (ehCoordenacao(usuario)) return linhas || [];
  const porId = {};
  (provas || []).forEach((p) => { porId[p.id] = p; });
  return (linhas || []).filter((l) => {
    if (String(l.corrigido_por_id) === String(usuario.id)) return true;
    const p = porId[l.prova_id];
    return Boolean(p) && (p.autor_id === usuario.id || (Boolean(usuario.area) && p.area === usuario.area));
  });
}

export {
  STATUS_PROVA, ETAPAS_PROVA, ACOES_FLUXO, PERMISSOES_ROTAS, SITUACOES_MATRIZ, PERFIS_VALIDOS, AREAS_VALIDAS,
  STATUS_CORRECAO, alternativasNaProva, podeCorrigirProva, provasParaCorrecao, montarPacoteCorrecao, prepararCorrecoes, correcoesVisiveis,
  exigirPerfilNaRota, podeCriarQuestaoNaArea, podeEditarQuestao, podeExcluirQuestao, prepararQuestaoParaSalvar,
  prepararProvaParaSalvar, normalizarLogin, listaDisciplinas, validarCadastroUsuario, validarLoteUsuarios, usuarioPublico,
  turmasDirigidas, podeVerEspelho, aplicarDiretoresTurma,
  indiceCadernos, comQuemEsta, podeEditarProva, podeExcluirProva, provasVisiveis, contarPendencias,
  transicionarProva, consolidarCaderno, desfazerCaderno, situacaoMatriz,
};
