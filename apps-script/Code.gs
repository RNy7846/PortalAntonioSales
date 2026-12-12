/**
 * Portal Pedagógico da E.E.M.T.I. Antônio Sales — Backend (Google Apps Script)
 * Use sempre a conta operacional da escola (dona da planilha, das pastas e do modelo).
 *
 * Implantação resumida (detalhes no README.md):
 *  1. Planilha nova e vazia > Extensões > Apps Script > colar este arquivo inteiro.
 *  2. Executar setupAmbiente() e autorizar. O log mostra o login e o PIN iniciais da Coordenação.
 *     O setup também liga sozinho as rotinas automáticas (lista de alunos de hora em hora; virada do
 *     ano letivo e limpeza de PDFs antigos uma vez por dia).
 *  3. Implantar > Nova implantação > App da Web (Executar como: Eu | Quem tem acesso: Qualquer pessoa).
 *
 * Calendário automático: o ano letivo e o bimestre saem da data de hoje (config_escola: VIRADA_ANO e
 * INICIO_BIMESTRES, ajustáveis pela Coordenação no site). Na data da virada as turmas são promovidas
 * sozinhas (1ª → 2ª → 3ª → Egresso); a próxima lista da secretaria corrige quem ficou retido.
 *
 * Isolamento no Drive: a conta tem outros sistemas da escola. Este script só abre pastas e arquivos
 * pelos IDs guardados nas Propriedades do script, nunca procura por nome, nunca apaga nem renomeia
 * nada fora de Portal_Pedagogico_Antonio_Sales, e nunca edita o modelo oficial de prova (usa makeCopy).
 *
 * Segurança: entrada por login + PIN (hash SHA-256 com salt) ou chave por perfil/área; sessão por
 * token assinado (HMAC) com validade. Cada rota confere o perfil e, nos registros, autoria e área.
 * Os PDFs voltam em Base64 na resposta autenticada: nada em Provas_Geradas fica público.
 */

const NOME_ESCOLA_PADRAO = 'E.E.M.T.I. Antônio Sales';
const NOME_PASTA_RAIZ = 'Portal_Pedagogico_Antonio_Sales';

const ABAS = {
  usuarios: ['id', 'nome', 'login', 'pin_hash', 'perfil', 'area', 'disciplina', 'ativo', 'atualizado_em'],
  questoes: ['id', 'area', 'disciplina', 'serie', 'descritor', 'dificuldade', 'tipo', 'autor_id', 'autor_nome', 'tags',
    'enunciado', 'imagem_file_id', 'imagem_url', 'alternativas_json', 'gabarito', 'comentario', 'atualizado_em'],
  provas: ['id', 'titulo', 'tipo_caderno', 'area', 'disciplinas_json', 'serie', 'turmas_json', 'bimestre', 'ano_letivo',
    'data_aplicacao', 'valor', 'autor_id', 'autor_nome', 'pca_id', 'pca_nome', 'coordenador_id', 'coordenador_nome', 'status',
    'questoes_ids_json', 'provas_origem_ids_json', 'embaralhar_alternativas', 'historico_json', 'observacao_revisao',
    'pdf_file_id', 'atualizado_em'],
  alunos: ['matricula', 'nome', 'nome_normalizado', 'turma_atual', 'ano_letivo', 'status', 'baixa_visao', 'desempenho',
    'restricoes_conversa_json', 'observacoes', 'historico_turmas_json', 'atualizado_em'],
  turmas: ['id_turma', 'nome_turma', 'serie', 'turno', 'ano_letivo', 'ativa', 'diretor_turma_id', 'diretor_turma_nome', 'atualizado_em'],
  espelhos_sala: ['id', 'turma', 'ano_letivo', 'linhas', 'colunas', 'posicao_lousa', 'layout_json', 'regras_json', 'atualizado_em'],
  logs_sincronizacao: ['data_hora', 'origem', 'arquivo', 'inseridos', 'atualizados_turma', 'desativados', 'reativados', 'resumo'],
  config_escola: ['chave', 'valor'],
  // Notas da correção de cartões (página /correcao). Uma linha por aluno e avaliação.
  correcoes: ['id', 'avaliacao_id', 'avaliacao_titulo', 'prova_id', 'turma', 'matricula', 'aluno', 'nota', 'nota_maxima', 'acertos',
    'total_questoes', 'notas_disciplinas_json', 'resultado_questoes', 'respostas_json', 'corrigido_por_id', 'corrigido_por_nome',
    'ano_letivo', 'corrigido_em', 'atualizado_em'],
};
// Abas gravadas como texto puro (evita que "10,0", datas e "1/2" virem números ou datas)
const ABAS_TEXTO = ['usuarios', 'questoes', 'provas', 'correcoes'];

const MARCADORES = ['{{ESCOLA}}', '{{TITULO_AVALIACAO}}', '{{AREA}}', '{{DISCIPLINA}}', '{{PROFESSOR}}', '{{TURMA}}',
  '{{SERIE}}', '{{DATA}}', '{{BIMESTRE}}', '{{VALOR}}', '{{CORPO_DA_PROVA}}'];

const LETRAS = ['A', 'B', 'C', 'D', 'E'];
const MIMES_IMAGEM = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const ERRO_ACESSO = 'Acesso não autorizado';
const HORAS_SESSAO = 12;
const DIAS_SESSAO_LEMBRAR = 7;

// --- PROVISIONAMENTO (idempotente: rodar de novo não apaga nem reseta dados) ---

function setupAmbiente(templateDocUrlOuId) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Abra este script pela planilha (Extensões > Apps Script) antes de executar.');
  const props = PropertiesService.getScriptProperties();

  // 1) Abas, com cabeçalho congelado. Abas de uma versão anterior ganham as colunas novas
  //    no fim do cabeçalho; nenhuma coluna ou linha existente é apagada ou mudada de lugar.
  const migradas = [];
  Object.keys(ABAS).forEach(function (nome) {
    const sh = ss.getSheetByName(nome) || ss.insertSheet(nome);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, ABAS[nome].length).setValues([ABAS[nome]]).setFontWeight('bold').setBackground('#E5E7EB');
    } else {
      const cab = cabecalho_(sh);
      const faltam = ABAS[nome].filter(function (c) { return cab.indexOf(c) < 0; });
      if (faltam.length) {
        sh.getRange(1, cab.length + 1, 1, faltam.length).setValues([faltam]).setFontWeight('bold').setBackground('#E5E7EB');
        migradas.push(nome + ' (+' + faltam.join(', ') + ')');
      }
    }
    sh.setFrozenRows(1);
  });
  migrarQuestoesAntigas_();
  ss.getSheetByName('alunos').getRange('A:A').setNumberFormat('@'); // matrícula como texto (zeros à esquerda)
  ABAS_TEXTO.forEach(function (nome) { ss.getSheetByName(nome).getRange('A:Z').setNumberFormat('@'); });

  // 2) Configurações padrão (só chaves ausentes)
  const padrao = {
    NOME_ESCOLA: NOME_ESCOLA_PADRAO,
    ANO_LETIVO_ATUAL: String(anoLetivoPorData(new Date())), // depois disso avança sozinho (rotinaDiaria)
    VIRADA_ANO: CALENDARIO_PADRAO.VIRADA_ANO,
    INICIO_BIMESTRES: CALENDARIO_PADRAO.INICIO_BIMESTRES,
    VIRADA_AUTOMATICA: CALENDARIO_PADRAO.VIRADA_AUTOMATICA,
    TEMPLATE_PROVA_DOC_ID: '',
    RETENCAO_DIAS_PDF: '30',
    VALOR_PADRAO_PROVA: '10,0',
    SYNC_MODO_COMPLETO: 'false', // 'true' = quem não está no arquivo vira Transferido
    SYNC_ESCOPO: 'turmas',
  };
  const atual = lerConfig_();
  Object.keys(padrao).forEach(function (k) { if (atual[k] === undefined) gravarConfig_(k, padrao[k]); });
  // Nome genérico de uma versão anterior vira o nome da escola
  if (!atual.NOME_ESCOLA || /exemplo|nome da escola/i.test(atual.NOME_ESCOLA)) gravarConfig_('NOME_ESCOLA', NOME_ESCOLA_PADRAO);

  // 3) Pastas próprias, sempre por ID guardado (nunca por busca de nome)
  const raiz = pastaPorIdOuCriar_('PASTA_RAIZ_ID', function () { return DriveApp.createFolder(NOME_PASTA_RAIZ); });
  pastaPorIdOuCriar_('PASTA_IMAGENS_ID', function () { return raiz.createFolder('Imagens_Questoes'); });
  pastaPorIdOuCriar_('PASTA_PROVAS_ID', function () { return raiz.createFolder('Provas_Geradas'); });
  const atualizacao = pastaPorIdOuCriar_('PASTA_ATUALIZACAO_ID', function () { return raiz.createFolder('Atualizacao_Alunos'); });
  pastaPorIdOuCriar_('PASTA_PROCESSADOS_ID', function () { return atualizacao.createFolder('Processados'); });

  // 4) Segredos de assinatura e de hash
  if (!props.getProperty('PIN_SALT')) props.setProperty('PIN_SALT', novoSegredo_());
  if (!props.getProperty('TOKEN_SECRET')) props.setProperty('TOKEN_SECRET', novoSegredo_());
  props.setProperty('PLANILHA_ID', ss.getId());

  // 5) Modelo oficial já existente: só por link/ID informado
  const informado = typeof templateDocUrlOuId === 'string' ? extrairIdDoc_(templateDocUrlOuId) : '';
  if (informado) gravarConfig_('TEMPLATE_PROVA_DOC_ID', informado);

  // 6) Primeiro acesso da Coordenação
  let pinInicial = '';
  if (!lerUsuarios_().some(function (u) { return u.perfil === 'Coordenacao' && u.ativo; })) {
    pinInicial = novoPin_();
    const idInicial = Utilities.getUuid();
    upsert_('usuarios', 'id', [{
      id: idInicial, nome: 'Coordenação Escolar', login: 'coordenacao', pin_hash: hashSegredo_(idInicial, pinInicial),
      perfil: 'Coordenacao', area: 'Geral', disciplina: '', ativo: 'true',
    }]);
  }

  // 7) Rotinas automáticas (recriadas a cada setup, sem duplicar)
  instalarAcionadores_();

  Logger.log('========== PORTAL PEDAGÓGICO · ' + NOME_ESCOLA_PADRAO + ' · AMBIENTE PRONTO ==========');
  Logger.log('Planilha: ' + ss.getUrl());
  if (migradas.length) Logger.log('Abas atualizadas da versão anterior (dados preservados): ' + migradas.join('; '));
  Logger.log('Pasta do portal: ' + raiz.getUrl());
  Logger.log('Listas de alunos (Atualizacao_Alunos): ' + atualizacao.getUrl());
  const v = validarTemplate_();
  Logger.log('Modelo de prova: ' + (v.url || 'não vinculado') + ' · ' + v.mensagem);
  if (pinInicial) {
    Logger.log('PRIMEIRO ACESSO DA COORDENAÇÃO · login: coordenacao · PIN: ' + pinInicial);
    Logger.log('Entre no site como Coordenação, cadastre as pessoas em Usuários e troque este acesso inicial.');
  } else {
    const coord = lerUsuarios_().filter(function (u) { return u.perfil === 'Coordenacao' && u.ativo; })
      .map(function (u) { return u.login; });
    Logger.log('Acesso da Coordenação já existe (login: ' + coord.join(', ') + '). O PIN só aparece na primeira execução; se não anotou, execute novoPinCoordenacao.');
  }
  if (!v.ok) Logger.log('Para o PDF oficial sair no formato da escola, escreva os marcadores acima no modelo (ou execute criarTemplateAuxiliar para ter um modelo pronto).');
  const cal = resumoCalendario(lerConfig_());
  Logger.log('Calendário automático: ano letivo ' + lerConfig_().ANO_LETIVO_ATUAL + ' · ' + cal.bimestre + ' · próxima virada em ' + cal.proximaVirada + '.');
  Logger.log('Rotinas automáticas ligadas: lista de alunos (a cada hora) e rotina diária (virada do ano e limpeza de PDFs).');
  Logger.log('Próximo passo: se o App da Web já existe, Implantar > Gerenciar implantações > Editar > Nova versão (a URL não muda). Se é a primeira vez, Implantar > Nova implantação > App da Web.');
}

function pastaPorIdOuCriar_(chave, criar) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(chave);
  if (id) {
    try {
      const pasta = DriveApp.getFolderById(id);
      if (!pasta.isTrashed()) return pasta;
    } catch (e) { /* pasta removida: cria outra */ }
  }
  const nova = criar();
  props.setProperty(chave, nova.getId());
  return nova;
}

/** Cria um modelo básico com todos os marcadores. Use só se a escola ainda não tiver um. */
function criarTemplateAuxiliar() {
  const raiz = DriveApp.getFolderById(prop_('PASTA_RAIZ_ID'));
  const doc = DocumentApp.create('Modelo_Prova_Antonio_Sales');
  const body = doc.getBody();
  const centro = DocumentApp.HorizontalAlignment.CENTER;
  body.clear();
  body.appendParagraph('[Cole aqui o brasão da escola]').setAlignment(centro);
  body.appendParagraph('{{ESCOLA}}').setHeading(DocumentApp.ParagraphHeading.HEADING1).setAlignment(centro);
  body.appendParagraph('{{TITULO_AVALIACAO}}').setHeading(DocumentApp.ParagraphHeading.HEADING2).setAlignment(centro);
  body.appendTable([
    ['Área: {{AREA}}', 'Disciplina: {{DISCIPLINA}}'],
    ['Professor(a): {{PROFESSOR}}', 'Série: {{SERIE}}  Turma: {{TURMA}}'],
    ['Data: {{DATA}}', '{{BIMESTRE}}  Valor: {{VALOR}}'],
    ['Aluno(a): ______________________________', 'Nº: _____  Nota: _____'],
  ]);
  body.appendParagraph('{{CORPO_DA_PROVA}}');
  doc.saveAndClose();
  const f = DriveApp.getFileById(doc.getId());
  f.moveTo(raiz);
  gravarConfig_('TEMPLATE_PROVA_DOC_ID', f.getId());
  Logger.log('Modelo auxiliar criado: ' + f.getUrl());
}

/** Liga as rotinas automáticas. Remove e recria apenas os acionadores deste portal (nunca os de outros sistemas). */
function instalarAcionadores_() {
  const nossos = ['processarPastaAtualizacaoAlunos', 'limparProvasAntigas', 'rotinaDiaria'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (nossos.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('processarPastaAtualizacaoAlunos').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('rotinaDiaria').timeBased().everyDays(1).atHour(4).create();
}

/** Mantido por compatibilidade: o setupAmbiente() já faz isso sozinho. */
function criarAcionadores() {
  instalarAcionadores_();
  Logger.log('Rotinas automáticas ligadas: lista de alunos (a cada hora) e rotina diária (virada do ano e limpeza de PDFs).');
}

/** Acionador diário (de madrugada): virada automática do ano letivo e limpeza de PDFs antigos. */
function rotinaDiaria() {
  const saida = {};
  try { saida.virada = viradaAutomatica_(new Date()); } catch (e) { saida.virada = { erro: e.message }; registrarLog_('virada_ano', 'automática', {}, 'ERRO: ' + e.message); }
  try { saida.pdfsNaLixeira = limparProvasAntigas(); } catch (e) { saida.pdfsNaLixeira = 'erro: ' + e.message; }
  Logger.log('rotinaDiaria: ' + JSON.stringify(saida));
  return saida;
}

/**
 * Se a data da virada já passou e o ano letivo gravado ficou para trás, promove as turmas
 * com a sugestão padrão (1ª → 2ª, 2ª → 3ª, 3ª → Egresso). Quem ficou retido é corrigido pela
 * próxima lista da secretaria (a matrícula leva o aluno para a turma certa, com histórico).
 */
function viradaAutomatica_(agora) {
  const cfg = lerConfig_();
  const cal = lerCalendario(cfg);
  const novoAno = anoLetivoPorData(agora, cfg);
  const atual = Number(cfg.ANO_LETIVO_ATUAL) || novoAno;
  if (novoAno <= atual) return { feita: false, anoLetivo: atual };
  if (!cal.automatica) return { feita: false, anoLetivo: atual, pendente: novoAno };
  return comLock_(function () {
    const mapa = {};
    lerAba_('turmas').map(turmaDeLinha_)
      .filter(function (t) { return t.ativa && Number(t.ano_letivo) === atual; })
      .forEach(function (t) { const destino = sugerirDestino(t.nome_turma); if (destino) mapa[t.nome_turma] = destino; });
    if (!Object.keys(mapa).length) {
      gravarConfig_('ANO_LETIVO_ATUAL', String(novoAno));
      registrarLog_('virada_ano', 'automática', {}, 'Ano letivo passou para ' + novoAno + ' (sem turmas ativas para promover).');
      return { feita: true, anoLetivo: novoAno, resumo: null };
    }
    const r = promoverTurmasAnoLetivo_({ mapa: mapa, novoAno: novoAno }, true);
    return { feita: true, anoLetivo: novoAno, resumo: r.resumo };
  });
}

/** Recuperação: gera novo PIN para um login da Coordenação (ou para o primeiro ativo). */
function novoPinCoordenacao(login) {
  const lista = lerUsuarios_().filter(function (u) { return u.perfil === 'Coordenacao' && (!login || u.login === normalizarLogin(login)); });
  if (!lista.length) throw new Error('Nenhum usuário da Coordenação encontrado. Rode setupAmbiente().');
  const u = lista[0];
  const pin = novoPin_();
  upsert_('usuarios', 'id', [Object.assign(usuarioParaLinha_(u), { pin_hash: hashSegredo_(u.id, pin), ativo: 'true' })]);
  Logger.log('Novo PIN da Coordenação · login: ' + u.login + ' · PIN: ' + pin);
}

/** Encerra todas as sessões abertas (troca a assinatura dos tokens). */
function encerrarTodasAsSessoes() {
  PropertiesService.getScriptProperties().setProperty('TOKEN_SECRET', novoSegredo_());
  Logger.log('Todas as sessões foram encerradas. Cada pessoa precisará entrar de novo.');
}

function novoSegredo_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function novoPin_() {
  return String(100000 + (parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000));
}

function prop_(nome) {
  const v = PropertiesService.getScriptProperties().getProperty(nome);
  if (!v) throw erro_('Servidor não configurado (' + nome + '). Execute setupAmbiente().', 'NAO_CONFIGURADO');
  return v;
}

// --- AUTENTICAÇÃO ---

function hex_(bytes) {
  return bytes.map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function hashSegredo_(identificador, segredo) {
  const texto = prop_('PIN_SALT') + '|' + identificador + '|' + String(segredo || '').trim();
  return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto, Utilities.Charset.UTF_8));
}

function semPreenchimento_(s) { return String(s).replace(/=+$/, ''); }

function assinar_(texto) {
  return semPreenchimento_(Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(texto, prop_('TOKEN_SECRET'))));
}

function emitirToken_(usuario, kv, lembrar) {
  const expira = Date.now() + (lembrar ? DIAS_SESSAO_LEMBRAR * 24 : HORAS_SESSAO) * 3600 * 1000;
  const corpo = semPreenchimento_(Utilities.base64EncodeWebSafe(JSON.stringify({
    uid: usuario.id, perfil: usuario.perfil, area: usuario.area, kv: kv, exp: expira,
  }), Utilities.Charset.UTF_8));
  return { token: corpo + '.' + assinar_(corpo), expira: expira };
}

function lerToken_(token) {
  const partes = String(token || '').split('.');
  if (partes.length !== 2 || assinar_(partes[0]) !== partes[1]) throw erro_(ERRO_ACESSO, 'TOKEN');
  let b64 = partes[0];
  while (b64.length % 4) b64 += '=';
  const dados = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b64)).getDataAsString('UTF-8'));
  if (!dados.exp || Date.now() > Number(dados.exp)) throw erro_('Sua sessão expirou. Entre novamente.', 'TOKEN');
  return dados;
}

function chaveProp_(perfil, area) { return 'CHAVE_PERFIL::' + perfil + '::' + area; }

function usuarioDeChave_(perfil, area) {
  return {
    id: 'chave:' + perfil + ':' + area, login: '', perfil: perfil, area: area, disciplina: '', disciplinas: [],
    nome: perfil === 'PCA' ? 'PCA de ' + area : 'Professor(a) de ' + area, ativo: true,
  };
}

function login_(p) {
  const perfil = String(p.perfil || '');
  if (PERFIS_VALIDOS.indexOf(perfil) < 0) throw erro_('Escolha o perfil de entrada.', 'LOGIN');
  const area = perfil === 'Coordenacao' ? 'Geral' : String(p.area || '');
  const login = normalizarLogin(p.login);
  const cache = CacheService.getScriptCache();
  const chaveFalhas = 'falhas:' + (login || ('chave:' + perfil + ':' + area));
  const falhas = Number(cache.get(chaveFalhas) || 0);
  if (falhas >= 5) throw erro_('Muitas tentativas sem sucesso. Aguarde 15 minutos e tente de novo.', 'LOGIN');
  const falhar = function (mensagem) {
    cache.put(chaveFalhas, String(falhas + 1), 900);
    return erro_(mensagem, 'LOGIN');
  };

  let usuario;
  let kv;
  if (!login) {
    if (perfil === 'Coordenacao') throw falhar('A Coordenação entra com login e PIN.');
    const guardada = PropertiesService.getScriptProperties().getProperty(chaveProp_(perfil, area));
    if (!guardada || guardada !== hashSegredo_('chave:' + perfil + ':' + area, p.pin)) throw falhar('Chave incorreta para este perfil e área.');
    usuario = usuarioDeChave_(perfil, area);
    kv = guardada.slice(0, 12);
  } else {
    const u = lerUsuarios_().filter(function (x) { return x.login === login; })[0];
    if (!u || !u.ativo || u.pin_hash !== hashSegredo_(u.id, p.pin)) throw falhar('Login ou PIN incorretos.');
    const rotulos = { Professor: 'Professor', PCA: 'PCA', Coordenacao: 'Coordenação' };
    // A área e as disciplinas vêm do cadastro; só o perfil precisa conferir.
    if (u.perfil !== perfil) throw falhar('Este login está cadastrado como ' + rotulos[u.perfil] + '. Escolha "' + rotulos[u.perfil] + '" no alto da tela.');
    usuario = usuarioPublico(u);
    kv = String(u.pin_hash).slice(0, 12);
  }
  cache.remove(chaveFalhas);
  const t = emitirToken_(usuario, kv, Boolean(p.lembrar));
  if (!login && p.disciplina) { usuario.disciplina = String(p.disciplina); usuario.disciplinas = [String(p.disciplina)]; }
  return { token: t.token, expira: t.expira, usuario: usuario };
}

/** Confere o token e relê o usuário: desativar, trocar perfil ou redefinir o PIN encerra a sessão. */
function validarSessao_(token) {
  const d = lerToken_(token);
  if (String(d.uid).indexOf('chave:') === 0) {
    const guardada = PropertiesService.getScriptProperties().getProperty(chaveProp_(d.perfil, d.area));
    if (!guardada || guardada.slice(0, 12) !== d.kv) throw erro_('A chave deste perfil foi trocada. Entre novamente.', 'TOKEN');
    return usuarioDeChave_(d.perfil, d.area);
  }
  const u = lerUsuarios_().filter(function (x) { return x.id === d.uid; })[0];
  if (!u || !u.ativo || u.perfil !== d.perfil || (u.perfil !== 'Coordenacao' && u.area !== d.area) || String(u.pin_hash).slice(0, 12) !== d.kv) {
    throw erro_('Seu acesso foi alterado pela Coordenação. Entre novamente.', 'TOKEN');
  }
  return usuarioPublico(u);
}

// --- WEB APP ---

function doGet() {
  return saida_({ ok: true, dados: { status: 'online', servico: 'Portal Pedagógico · ' + NOME_ESCOLA_PADRAO, mensagem: 'Acesso somente pelo site, com login.' } });
}

function doPost(e) {
  try {
    let req;
    try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) { throw erro_('Requisição inválida.', 'FORMATO'); }
    if (req.action === 'login') return saida_({ ok: true, dados: login_(req.payload || {}) });
    const usuario = validarSessao_(req.token);
    exigirPerfilNaRota(usuario, req.action);
    const fn = rotas_(usuario, req.payload || {})[req.action];
    if (!fn) throw erro_('Ação desconhecida: ' + req.action, 'ACAO_INVALIDA');
    return saida_({ ok: true, dados: fn() });
  } catch (err) {
    return saida_({ ok: false, error: err.message || String(err), codigo: err.codigo || 'ERRO' });
  }
}

function rotas_(u, p) {
  const comLock = function (fn) { return function () { return comLock_(fn); }; };
  return {
    ping: function () { return ping_(); },
    sessao: function () { return { usuario: u }; },
    getConfig: function () { return configPublica_(); },
    validarTemplate: function () { return validarTemplate_(); },
    salvarTemplate: comLock(function () { return salvarTemplate_(p); }),
    salvarCalendario: comLock(function () { return salvarCalendario_(p); }),

    listQuestoes: function () { return lerAba_('questoes'); },
    saveQuestao: comLock(function () { return salvarQuestoes_([p.questao], u)[0]; }),
    bulkSaveQuestoes: comLock(function () { return { total: salvarQuestoes_(p.questoes, u).length }; }),
    deleteQuestao: comLock(function () { return excluirQuestao_(p.id, u); }),
    uploadImagemQuestao: function () { return uploadImagemQuestao_(p); },
    imagensQuestoes: function () { return imagensQuestoes_(p.ids); },

    listProvas: function () { return provasVisiveis(u, lerProvas_()).map(provaParaLinha_); },
    saveProva: comLock(function () { return salvarProva_(p.prova, u); }),
    deleteProva: comLock(function () { return excluirProva_(p.id, u); }),
    moverProva: comLock(function () { return moverProva_(p, u); }),
    consolidarProvas: comLock(function () { return consolidarProvas_(p, u); }),
    desfazerCaderno: comLock(function () { return desfazerCaderno_(p.id, u); }),
    gerarProvaOficial: function () { return gerarProvaOficial_(p); },

    listProvasCorrecao: function () { return provasParaCorrecao(u, lerProvas_()).map(provaParaLinha_); },
    pacoteCorrecao: function () { return pacoteCorrecao_(p.id, u); },
    salvarCorrecoes: comLock(function () { return salvarCorrecoes_(p, u); }),
    listCorrecoes: function () { return listarCorrecoes_(p, u); },

    listTurmas: function () { return lerAba_('turmas'); },
    saveTurma: comLock(function () { return salvarTurma_(p.turma); }),
    listAlunos: function () { return lerAba_('alunos'); },
    saveAluno: comLock(function () { return salvarAluno_(p.aluno); }),
    transferirAluno: comLock(function () { return transferirAluno_(p); }),
    syncAlunosLote: function () { return syncAlunosLote_(p); },
    processarPastaAgora: function () { return processarPastaAtualizacaoAlunos(); },
    promoverTurmasAnoLetivo: comLock(function () { return promoverTurmasAnoLetivo_(p); }),
    listLogs: function () { return lerAba_('logs_sincronizacao').reverse().slice(0, 300); },

    listEspelhos: function () {
      const turmas = lerAba_('turmas').map(turmaDeLinha_);
      return lerAba_('espelhos_sala').filter(function (e) { return podeVerEspelho(u, turmas, String(e.turma), e.ano_letivo); });
    },
    saveEspelho: comLock(function () {
      const e = p.espelho || {};
      if (!podeVerEspelho(u, lerAba_('turmas').map(turmaDeLinha_), String(e.turma || ''), e.ano_letivo)) {
        throw erro_('Só o(a) diretor(a) desta turma e a Coordenação editam o espelho de sala.', 'PERMISSAO');
      }
      return salvarEspelho_(e);
    }),
    definirDiretoresTurma: comLock(function () {
      const alteradas = aplicarDiretoresTurma(lerAba_('turmas').map(turmaDeLinha_), lerUsuarios_(), p.mapa, new Date().toISOString());
      if (alteradas.length) upsert_('turmas', 'id_turma', alteradas);
      return { alteradas: alteradas.length };
    }),
    deleteEspelho: comLock(function () { return removerPorChave_('espelhos_sala', 'id', p.id); }),

    listUsuarios: function () { return lerUsuarios_().map(usuarioPublico); },
    saveUsuario: comLock(function () { return salvarUsuario_(p.usuario, u); }),
    redefinirPin: comLock(function () { return redefinirPin_(p.id); }),
    importarUsuarios: comLock(function () { return importarUsuarios_(p.usuarios, u); }),
    listChavesPerfil: function () { return listarChavesPerfil_(); },
    salvarChavePerfil: function () { return salvarChavePerfil_(p); },
  };
}

function saida_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function erro_(mensagem, codigo) {
  const e = new Error(mensagem);
  e.codigo = codigo;
  return e;
}

function comLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw erro_('Servidor ocupado com outra atualização. Tente novamente em instantes.', 'OCUPADO');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function ping_() {
  const cfg = lerConfig_();
  return { status: 'ok', modo: 'servidor', escola: cfg.NOME_ESCOLA || NOME_ESCOLA_PADRAO, anoLetivo: Number(cfg.ANO_LETIVO_ATUAL) || '' };
}

function configPublica_() {
  const cfg = lerConfig_();
  const cal = resumoCalendario(cfg);
  return {
    NOME_ESCOLA: cfg.NOME_ESCOLA || NOME_ESCOLA_PADRAO, ANO_LETIVO_ATUAL: cfg.ANO_LETIVO_ATUAL || String(cal.anoLetivo),
    RETENCAO_DIAS_PDF: cfg.RETENCAO_DIAS_PDF, VALOR_PADRAO_PROVA: cfg.VALOR_PADRAO_PROVA,
    BIMESTRE_ATUAL: cal.bimestre, CALENDARIO: cal,
  };
}

/** Coordenação ajusta as datas do calendário (dia/mês, valem para todos os anos). */
function salvarCalendario_(p) {
  let cal;
  try { cal = validarCalendario(p.virada, p.inicios); } catch (e) { throw erro_(e.message, 'VALIDACAO'); }
  gravarConfig_('VIRADA_ANO', cal.virada);
  gravarConfig_('INICIO_BIMESTRES', cal.inicios.join(', '));
  gravarConfig_('VIRADA_AUTOMATICA', p.automatica === false || String(p.automatica) === 'false' ? 'false' : 'true');
  return configPublica_();
}

// --- PLANILHA ---

function planilha_() {
  const id = PropertiesService.getScriptProperties().getProperty('PLANILHA_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

// Abas novas do portal (como "correcoes") são criadas na primeira gravação, com o cabeçalho, dentro
// da própria planilha do portal. Nenhuma aba existente é apagada ou renomeada.
const ABAS_CRIADAS_SOZINHAS = ['correcoes'];

function aba_(nome) {
  const ss = planilha_();
  let sh = ss.getSheetByName(nome);
  if (!sh && ABAS_CRIADAS_SOZINHAS.indexOf(nome) >= 0) {
    sh = ss.insertSheet(nome);
    sh.getRange(1, 1, 1, ABAS[nome].length).setValues([ABAS[nome]]).setFontWeight('bold').setBackground('#E5E7EB');
    sh.setFrozenRows(1);
    if (ABAS_TEXTO.indexOf(nome) >= 0) sh.getRange('A:Z').setNumberFormat('@');
  }
  if (!sh) throw erro_('Aba "' + nome + '" não encontrada. Execute setupAmbiente().', 'NAO_CONFIGURADO');
  return sh;
}

function lerAba_(nome) {
  const valores = aba_(nome).getDataRange().getValues();
  if (valores.length < 2) return [];
  const cab = valores[0];
  return valores.slice(1).filter(function (l) { return l[0] !== '' && l[0] !== null; }).map(function (l) {
    const o = {};
    cab.forEach(function (c, i) { o[c] = l[i] instanceof Date ? l[i].toISOString() : l[i]; });
    return o;
  });
}

/** Cabeçalho real da aba (linha 1). A gravação segue o nome das colunas, não a posição. */
function cabecalho_(sh) {
  const n = sh.getLastColumn ? sh.getLastColumn() : 0;
  if (!n) return [];
  return sh.getRange(1, 1, 1, n).getValues()[0].map(function (c) { return String(c).trim(); })
    .filter(function (c, i, a) { return c || i < a.length - 1; });
}

/** Cabeçalho real; colunas novas do portal entram no fim da linha 1 na primeira gravação (nada é movido). */
function colunas_(nome) {
  const sh = aba_(nome);
  const cab = cabecalho_(sh);
  if (!cab.length) return ABAS[nome];
  const faltam = ABAS[nome].filter(function (c) { return cab.indexOf(c) < 0; });
  if (!faltam.length) return cab;
  sh.getRange(1, cab.length + 1, 1, faltam.length).setValues([faltam]).setFontWeight('bold').setBackground('#E5E7EB');
  return cab.concat(faltam);
}

/** Monta a linha na ordem do cabeçalho real. Colunas que o portal não conhece mantêm o valor de 'anterior'. */
function paraLinha_(nome, obj, cab, anterior) {
  const conhecidas = ABAS[nome];
  return (cab || conhecidas).map(function (c, i) {
    if (conhecidas.indexOf(c) < 0) return anterior ? anterior[i] : '';
    const v = obj[c];
    if (v === undefined || v === null) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    // texto que começa com = + - @ não deve virar fórmula
    if (typeof v === 'string' && /^[=+\-@]/.test(v) && c.indexOf('_json') < 0) return "'" + v;
    return v;
  });
}

/** Upsert por coluna-chave. */
function upsert_(nome, chave, registros) {
  const sh = aba_(nome);
  const cab = colunas_(nome);
  const col = cab.indexOf(chave) + 1;
  const n = sh.getLastRow() - 1;
  const chaves = n > 0 ? sh.getRange(2, col, n, 1).getValues().map(function (l) { return String(l[0]); }) : [];
  const agora = new Date().toISOString();
  const novas = [];
  const salvos = registros.map(function (r) {
    const reg = Object.assign({}, r, { atualizado_em: agora });
    if (!reg[chave]) reg[chave] = Utilities.getUuid();
    const idx = chaves.indexOf(String(reg[chave]));
    if (idx >= 0) {
      const faixa = sh.getRange(idx + 2, 1, 1, cab.length);
      faixa.setValues([paraLinha_(nome, reg, cab, faixa.getValues()[0])]);
    } else { novas.push(paraLinha_(nome, reg, cab)); chaves.push(String(reg[chave])); }
    return reg;
  });
  if (novas.length) sh.getRange(sh.getLastRow() + 1, 1, novas.length, cab.length).setValues(novas);
  return salvos;
}

/** Regrava a aba inteira (usado pelo motor de sincronização, que trabalha com a base completa). */
function regravarAba_(nome, registros) {
  const sh = aba_(nome);
  const cab = colunas_(nome);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, cab.length).clearContent();
  if (registros.length) sh.getRange(2, 1, registros.length, cab.length).setValues(registros.map(function (r) { return paraLinha_(nome, r, cab); }));
}

function removerPorChave_(nome, chave, valor) {
  if (!valor) throw erro_('Identificador não informado.', 'VALIDACAO');
  const sh = aba_(nome);
  const n = sh.getLastRow() - 1;
  if (n < 1) return { removido: false };
  const col = colunas_(nome).indexOf(chave) + 1;
  const vals = sh.getRange(2, col, n, 1).getValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0]) === String(valor)) { sh.deleteRow(i + 2); return { removido: true }; }
  }
  return { removido: false };
}

function lerConfig_() {
  const cfg = {};
  try { lerAba_('config_escola').forEach(function (l) { cfg[l.chave] = String(l.valor); }); } catch (e) { /* aba ausente */ }
  return cfg;
}

function gravarConfig_(chave, valor) {
  const sh = aba_('config_escola');
  const n = sh.getLastRow() - 1;
  const chaves = n > 0 ? sh.getRange(2, 1, n, 1).getValues().map(function (l) { return String(l[0]); }) : [];
  const i = chaves.indexOf(chave);
  if (i >= 0) sh.getRange(i + 2, 2).setValue(valor);
  else sh.appendRow([chave, valor]);
}

function registrarLog_(origem, arquivo, resumo, texto) {
  aba_('logs_sincronizacao').appendRow(paraLinha_('logs_sincronizacao', {
    data_hora: new Date().toISOString(), origem: origem, arquivo: arquivo || '—',
    inseridos: resumo.inseridos || 0, atualizados_turma: resumo.atualizados_turma || resumo.promovidos || 0,
    desativados: resumo.desativados || resumo.egressos || 0, reativados: resumo.reativados || 0, resumo: texto,
  }, colunas_('logs_sincronizacao')));
}

/**
 * Questões da versão anterior não tinham área nem autor_id. Preenche a área pela disciplina e
 * o nome do autor pela coluna antiga "autor". Sem autor_id, só PCA da área e Coordenação editam.
 */
function migrarQuestoesAntigas_() {
  const AREA_DA_DISCIPLINA = {
    'Língua Portuguesa': 'Linguagens', 'Português': 'Linguagens', 'Inglês': 'Linguagens', 'Espanhol': 'Linguagens',
    'Artes': 'Linguagens', 'Arte': 'Linguagens', 'Educação Física': 'Linguagens', 'Matemática': 'Matemática',
    'Biologia': 'Ciências da Natureza', 'Física': 'Ciências da Natureza', 'Química': 'Ciências da Natureza', 'Ciências': 'Ciências da Natureza',
    'História': 'Ciências Humanas', 'Geografia': 'Ciências Humanas', 'Filosofia': 'Ciências Humanas', 'Sociologia': 'Ciências Humanas',
  };
  const linhas = lerAba_('questoes');
  const ajustar = linhas.filter(function (q) { return !q.area || (!q.autor_nome && q.autor); }).map(function (q) {
    return Object.assign({}, q, {
      area: q.area || AREA_DA_DISCIPLINA[String(q.disciplina).trim()] || 'Eletivas',
      autor_nome: q.autor_nome || q.autor || '',
      atualizado_em: q.atualizado_em,
    });
  });
  if (ajustar.length) {
    upsert_('questoes', 'id', ajustar);
    Logger.log('Questões da versão anterior ajustadas (área e autor): ' + ajustar.length);
  }
}

// ---------- Conversões linha <-> objeto ----------

function jsonSeguro_(v, padrao) {
  if (v && typeof v === 'object') return v;
  try { const r = JSON.parse(v || 'null'); return r === null ? padrao : r; } catch (e) { return padrao; }
}

function bool_(v) { return v === true || String(v).toLowerCase() === 'true'; }

function alunoDeLinha_(l) {
  return {
    matricula: String(l.matricula), nome: String(l.nome || ''), nome_normalizado: l.nome_normalizado || normalizarNome(l.nome),
    turma_atual: String(l.turma_atual || ''), ano_letivo: Number(l.ano_letivo) || '', status: l.status || 'Ativo',
    baixa_visao: bool_(l.baixa_visao), desempenho: l.desempenho || 'Medio',
    restricoes: jsonSeguro_(l.restricoes_conversa_json, []).map(String), observacoes: l.observacoes || '',
    historico: jsonSeguro_(l.historico_turmas_json, []), atualizado_em: l.atualizado_em || '',
  };
}

function alunoParaLinha_(a) {
  return {
    matricula: a.matricula, nome: a.nome, nome_normalizado: normalizarNome(a.nome), turma_atual: a.turma_atual,
    ano_letivo: a.ano_letivo, status: a.status, baixa_visao: Boolean(a.baixa_visao), desempenho: a.desempenho,
    restricoes_conversa_json: JSON.stringify(a.restricoes || []), observacoes: a.observacoes || '',
    historico_turmas_json: JSON.stringify(a.historico || []), atualizado_em: a.atualizado_em || new Date().toISOString(),
  };
}

function turmaDeLinha_(t) {
  return Object.assign({}, t, { nome_turma: String(t.nome_turma), ano_letivo: Number(t.ano_letivo) || '', ativa: bool_(t.ativa) });
}

function espelhoDeLinha_(e) {
  return {
    id: e.id, turma: String(e.turma), ano_letivo: Number(e.ano_letivo) || '', linhas: e.linhas, colunas: e.colunas,
    posicao_lousa: e.posicao_lousa, layout: jsonSeguro_(e.layout_json, { bloqueados: [], assentos: {} }),
    regras: jsonSeguro_(e.regras_json, {}), atualizado_em: e.atualizado_em,
  };
}

function espelhoParaLinha_(e) {
  return {
    id: e.id, turma: e.turma, ano_letivo: e.ano_letivo, linhas: e.linhas, colunas: e.colunas, posicao_lousa: e.posicao_lousa,
    layout_json: JSON.stringify(e.layout || {}), regras_json: JSON.stringify(e.regras || {}), atualizado_em: e.atualizado_em,
  };
}

// --- USUÁRIOS E CHAVES POR PERFIL ---

function lerUsuarios_() {
  let linhas = [];
  try { linhas = lerAba_('usuarios'); } catch (e) { return []; }
  return linhas.map(function (l) {
    return {
      id: String(l.id), nome: String(l.nome || ''), login: normalizarLogin(l.login), pin_hash: String(l.pin_hash || ''),
      perfil: String(l.perfil || ''), area: String(l.area || ''), disciplina: String(l.disciplina || ''),
      ativo: bool_(l.ativo), atualizado_em: l.atualizado_em || '',
    };
  });
}

function usuarioParaLinha_(u) {
  return {
    id: u.id, nome: u.nome, login: u.login, pin_hash: u.pin_hash, perfil: u.perfil, area: u.area,
    disciplina: u.disciplina || '', ativo: u.ativo ? 'true' : 'false',
  };
}

function salvarUsuario_(dados, editor) {
  const usuarios = lerUsuarios_();
  const reg = validarCadastroUsuario(usuarios, dados || {}, editor, Utilities.getUuid());
  const existente = usuarios.filter(function (x) { return x.id === reg.id; })[0];
  let pin = '';
  let hash = existente ? existente.pin_hash : '';
  if (!existente) {
    pin = novoPin_();
    hash = hashSegredo_(reg.id, pin);
  }
  upsert_('usuarios', 'id', [usuarioParaLinha_(Object.assign({}, reg, { pin_hash: hash }))]);
  return { usuario: usuarioPublico(reg), pin: pin };
}

/** Cadastra vários usuários de uma vez. Os PINs saem só nesta resposta (para a folha de entrega). */
function importarUsuarios_(lote, editor) {
  const regs = validarLoteUsuarios(lerUsuarios_(), lote, editor, function () { return Utilities.getUuid(); });
  const criados = [];
  const linhas = regs.map(function (reg) {
    const pin = novoPin_();
    criados.push({ usuario: usuarioPublico(reg), pin: pin });
    return usuarioParaLinha_(Object.assign({}, reg, { pin_hash: hashSegredo_(reg.id, pin) }));
  });
  upsert_('usuarios', 'id', linhas);
  return { criados: criados };
}

function redefinirPin_(id) {
  const u = lerUsuarios_().filter(function (x) { return x.id === String(id); })[0];
  if (!u) throw erro_('Usuário não encontrado.', 'NAO_ENCONTRADO');
  const pin = novoPin_();
  upsert_('usuarios', 'id', [usuarioParaLinha_(Object.assign({}, u, { pin_hash: hashSegredo_(u.id, pin) }))]);
  return { pin: pin };
}

function listarChavesPerfil_() {
  const props = PropertiesService.getScriptProperties();
  const lista = [];
  ['Professor', 'PCA'].forEach(function (perfil) {
    AREAS_VALIDAS.forEach(function (area) {
      lista.push({ perfil: perfil, area: area, configurada: Boolean(props.getProperty(chaveProp_(perfil, area))) });
    });
  });
  return lista;
}

function salvarChavePerfil_(p) {
  const perfil = String(p.perfil || '');
  const area = String(p.area || '');
  if (['Professor', 'PCA'].indexOf(perfil) < 0 || AREAS_VALIDAS.indexOf(area) < 0) throw erro_('Perfil ou área inválidos.', 'VALIDACAO');
  const chave = String(p.chave || '').trim();
  const props = PropertiesService.getScriptProperties();
  if (!chave) {
    props.deleteProperty(chaveProp_(perfil, area));
    return { perfil: perfil, area: area, configurada: false };
  }
  if (chave.length < 6) throw erro_('A chave precisa ter pelo menos 6 caracteres.', 'VALIDACAO');
  props.setProperty(chaveProp_(perfil, area), hashSegredo_('chave:' + perfil + ':' + area, chave));
  return { perfil: perfil, area: area, configurada: true };
}

// --- QUESTÕES E IMAGENS ---

function questaoDeLinha_(q) {
  return Object.assign({}, q, { id: String(q.id), area: String(q.area || ''), autor_id: String(q.autor_id || '') });
}

function salvarQuestoes_(lista, usuario) {
  if (!Array.isArray(lista) || !lista.length || !lista[0]) throw erro_('Nenhuma questão enviada.', 'VALIDACAO');
  if (lista.length > 500) throw erro_('Envie no máximo 500 questões por vez.', 'VALIDACAO');
  const atuais = lerAba_('questoes').map(questaoDeLinha_);
  const agora = new Date().toISOString();
  const prontas = lista.map(function (q) {
    const r = prepararQuestaoParaSalvar(atuais, Object.assign({}, q), usuario, agora, Utilities.getUuid());
    if (typeof r.alternativas_json !== 'string') r.alternativas_json = JSON.stringify(r.alternativas || r.alternativas_json || []);
    delete r.alternativas;
    return r;
  });
  return upsert_('questoes', 'id', prontas);
}

function excluirQuestao_(id, usuario) {
  const q = lerAba_('questoes').map(questaoDeLinha_).filter(function (x) { return x.id === String(id); })[0];
  if (!q) throw erro_('Questão não encontrada.', 'NAO_ENCONTRADO');
  if (!podeExcluirQuestao(usuario, q, lerProvas_())) {
    throw erro_('Você não pode excluir esta questão: ela não é sua ou está em uma prova já enviada.', 'PERMISSAO');
  }
  return removerPorChave_('questoes', 'id', q.id);
}

function uploadImagemQuestao_(p) {
  if (!p.base64 || MIMES_IMAGEM.indexOf(p.mimeType) < 0) throw erro_('Imagem inválida (use JPG, PNG, GIF ou WEBP).', 'VALIDACAO');
  if (p.base64.length > 6000000) throw erro_('Imagem muito grande (limite de cerca de 4 MB).', 'VALIDACAO');
  const pasta = DriveApp.getFolderById(prop_('PASTA_IMAGENS_ID'));
  const nome = String(p.nome || ('questao_' + Date.now() + '.jpg')).replace(/[^\w.\-]/g, '_');
  const arquivo = pasta.createFile(Utilities.newBlob(Utilities.base64Decode(p.base64), p.mimeType, nome));
  // Só a imagem (nunca prova ou gabarito) fica visível por link, para a pré-visualização no site.
  arquivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const id = arquivo.getId();
  return { fileId: id, url: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1000' };
}

/**
 * Imagens das questões em Base64, para a revisão do PCA e o PDF simples (não dependem do link público do Drive).
 * Só entrega arquivos ligados a questões do banco, pelo ID guardado na planilha.
 */
function imagensQuestoes_(ids) {
  const pedidos = (Array.isArray(ids) ? ids : []).map(String).slice(0, 30);
  const mapa = {};
  lerAba_('questoes').forEach(function (q) { if (q.imagem_file_id) mapa[String(q.id)] = String(q.imagem_file_id); });
  const saida = {};
  pedidos.forEach(function (id) {
    if (!mapa[id]) return;
    try {
      const blob = DriveApp.getFileById(mapa[id]).getBlob();
      saida[id] = 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
    } catch (e) { /* arquivo removido: a questão aparece sem imagem */ }
  });
  return saida;
}

// --- PROVAS E FLUXO PROFESSOR → PCA → COORDENAÇÃO ---

function jsonDe_(obj, campo, padrao) {
  return jsonSeguro_(obj[campo + '_json'] !== undefined ? obj[campo + '_json'] : obj[campo], padrao);
}

function provaDeLinha_(p) {
  return {
    id: String(p.id), titulo: String(p.titulo || ''), tipo_caderno: p.tipo_caderno || 'Disciplina', area: String(p.area || ''),
    disciplinas: jsonDe_(p, 'disciplinas', []).map(String), serie: String(p.serie || ''), turmas: jsonDe_(p, 'turmas', []).map(String),
    bimestre: String(p.bimestre || ''), ano_letivo: Number(p.ano_letivo) || '', data_aplicacao: String(p.data_aplicacao || ''),
    valor: String(p.valor === undefined || p.valor === null ? '' : p.valor),
    autor_id: String(p.autor_id || ''), autor_nome: String(p.autor_nome || ''), pca_id: String(p.pca_id || ''), pca_nome: String(p.pca_nome || ''),
    coordenador_id: String(p.coordenador_id || ''), coordenador_nome: String(p.coordenador_nome || ''), status: p.status || 'Rascunho',
    questoes_ids: jsonDe_(p, 'questoes_ids', []).map(String), provas_origem_ids: jsonDe_(p, 'provas_origem_ids', []).map(String),
    embaralhar_alternativas: bool_(p.embaralhar_alternativas), historico: jsonDe_(p, 'historico', []),
    observacao_revisao: String(p.observacao_revisao || ''), pdf_file_id: String(p.pdf_file_id || ''), atualizado_em: p.atualizado_em || '',
  };
}

function provaParaLinha_(p) {
  return {
    id: p.id, titulo: p.titulo, tipo_caderno: p.tipo_caderno, area: p.area, disciplinas_json: JSON.stringify(p.disciplinas || []),
    serie: p.serie, turmas_json: JSON.stringify(p.turmas || []), bimestre: p.bimestre, ano_letivo: p.ano_letivo,
    data_aplicacao: p.data_aplicacao, valor: p.valor, autor_id: p.autor_id, autor_nome: p.autor_nome, pca_id: p.pca_id,
    pca_nome: p.pca_nome, coordenador_id: p.coordenador_id, coordenador_nome: p.coordenador_nome, status: p.status,
    questoes_ids_json: JSON.stringify(p.questoes_ids || []), provas_origem_ids_json: JSON.stringify(p.provas_origem_ids || []),
    embaralhar_alternativas: p.embaralhar_alternativas ? 'true' : 'false', historico_json: JSON.stringify(p.historico || []),
    observacao_revisao: p.observacao_revisao || '', pdf_file_id: p.pdf_file_id || '', atualizado_em: p.atualizado_em || '',
  };
}

function lerProvas_() {
  return lerAba_('provas').map(provaDeLinha_);
}

function gravarProvas_(lista) {
  // upsert_ grava atualizado_em = agora, igual ao que as regras já definiram
  return upsert_('provas', 'id', lista.map(provaParaLinha_));
}

function salvarProva_(recebida, usuario) {
  if (!recebida || typeof recebida !== 'object') throw erro_('Prova inválida.', 'VALIDACAO');
  const provas = lerProvas_();
  const ano = Number(lerConfig_().ANO_LETIVO_ATUAL) || new Date().getFullYear();
  const pronta = prepararProvaParaSalvar(provas, provaDeLinha_(recebida), usuario, new Date().toISOString(), Utilities.getUuid(), ano);
  const ids = {};
  lerAba_('questoes').forEach(function (q) { ids[String(q.id)] = true; });
  const faltando = pronta.questoes_ids.filter(function (id) { return !ids[id]; });
  if (faltando.length) throw erro_('Há questões que não existem mais no banco. Atualize a página e confira a prova.', 'VALIDACAO');
  return gravarProvas_([pronta])[0];
}

function excluirProva_(id, usuario) {
  const p = lerProvas_().filter(function (x) { return x.id === String(id); })[0];
  if (!p || !podeExcluirProva(usuario, p)) throw erro_('Só rascunhos do próprio autor podem ser excluídos.', 'PERMISSAO');
  return removerPorChave_('provas', 'id', p.id);
}

function moverProva_(p, usuario) {
  const nova = transicionarProva(lerProvas_(), String(p.id), String(p.acao || ''), usuario, p.comentario, new Date().toISOString());
  return gravarProvas_([nova])[0];
}

function consolidarProvas_(p, usuario) {
  const ids = (Array.isArray(p.ids) ? p.ids : []).map(String);
  const r = consolidarCaderno(lerProvas_(), ids, usuario, p.dados || {}, new Date().toISOString(), Utilities.getUuid());
  gravarProvas_(r.origens);
  return gravarProvas_([r.caderno])[0];
}

function desfazerCaderno_(id, usuario) {
  const r = desfazerCaderno(lerProvas_(), String(id), usuario, new Date().toISOString());
  removerPorChave_('provas', 'id', r.removerId);
  if (r.origens.length) gravarProvas_(r.origens);
  return { removido: true };
}

// --- TEMPLATE OFICIAL (nunca editado: só lido e copiado) ---

function extrairIdDoc_(valor) {
  const s = String(valor || '').trim();
  const m = s.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || s.match(/[?&]id=([a-zA-Z0-9_-]{20,})/);
  if (m) return m[1];
  return /^[a-zA-Z0-9_-]{20,}$/.test(s) ? s : '';
}

function resolverTemplateId_() {
  return extrairIdDoc_(lerConfig_().TEMPLATE_PROVA_DOC_ID);
}

function validarTemplate_() {
  const id = resolverTemplateId_();
  const vazio = {};
  MARCADORES.forEach(function (m) { vazio[m] = false; });
  if (!id) {
    return { ok: false, id: '', marcadores: vazio, faltando: MARCADORES, mensagem: 'Nenhum modelo vinculado. A Coordenação deve colar o link do Google Docs oficial da escola.' };
  }
  let doc;
  try {
    doc = DocumentApp.openById(id);
  } catch (e) {
    return { ok: false, id: id, marcadores: vazio, faltando: MARCADORES, mensagem: 'O documento vinculado não abre com a conta da escola. Compartilhe-o com ela ou confira o link.' };
  }
  const secoes = [doc.getBody(), doc.getHeader(), doc.getFooter()];
  const texto = secoes.filter(Boolean).map(function (s) { return s.getText(); }).join('\n');
  const marcadores = {};
  MARCADORES.forEach(function (m) { marcadores[m] = texto.indexOf(m) >= 0; });
  const faltando = MARCADORES.filter(function (m) { return !marcadores[m]; });
  const rotulos = rotulosEncontrados_(secoes).map(function (r) { return r.nome; });
  const usaMarcadores = faltando.length < MARCADORES.length;
  // O modelo da escola funciona pelos rótulos da tabela de cabeçalho, sem marcadores.
  const porRotulos = !usaMarcadores && rotulos.length >= 4;
  let mensagem = 'Documento acessível, com todos os marcadores.';
  if (porRotulos) {
    mensagem = 'Modelo da escola reconhecido pelos campos do cabeçalho: ' + rotulos.join(', ') +
      '. O portal preenche esses campos e coloca o título e as questões logo abaixo.';
  } else if (faltando.length) {
    mensagem = 'Documento acessível, mas faltam: ' + faltando.join(', ') + '.' +
      (marcadores['{{CORPO_DA_PROVA}}'] ? '' : ' As questões serão inseridas no final do documento.');
  }
  return {
    ok: faltando.length === 0 || porRotulos, modo: porRotulos ? 'rotulos' : 'marcadores', rotulos: rotulos, id: id, nome: doc.getName(),
    url: 'https://docs.google.com/document/d/' + id + '/edit', marcadores: marcadores, faltando: porRotulos ? [] : faltando, mensagem: mensagem,
  };
}

function salvarTemplate_(p) {
  const id = extrairIdDoc_(p.templateUrlOuId);
  if (!id) throw erro_('Link ou ID de Google Docs inválido.', 'VALIDACAO');
  try { DocumentApp.openById(id); } catch (e) { throw erro_('A conta da escola não tem acesso a esse documento. Compartilhe-o com ela (leitor basta) e tente de novo.', 'SEM_ACESSO'); }
  gravarConfig_('TEMPLATE_PROVA_DOC_ID', id);
  return validarTemplate_();
}

// --- CORREÇÃO DE CARTÕES (página /correcao) ---

/** Gabarito como sai impresso, disciplinas e alunos das turmas: vira uma avaliação na correção de cartões. */
function pacoteCorrecao_(id, u) {
  const prova = lerProvas_().filter(function (x) { return x.id === String(id); })[0];
  if (!prova) throw erro_('Prova não encontrada.', 'NAO_ENCONTRADO');
  if (!podeCorrigirProva(u, prova)) {
    throw erro_('Só provas aprovadas ou impressas vão para a correção, e só para a Coordenação, o autor e os professores da área.', 'PERMISSAO');
  }
  const mapa = {};
  lerAba_('questoes').forEach(function (q) { mapa[String(q.id)] = questaoComAlternativas_(q); });
  const cfg = lerConfig_();
  return montarPacoteCorrecao(prova, mapa, lerAba_('alunos').map(alunoDeLinha_), cfg.NOME_ESCOLA || NOME_ESCOLA_PADRAO);
}

function salvarCorrecoes_(p, u) {
  const cfg = lerConfig_();
  const linhas = prepararCorrecoes(p, u, new Date().toISOString(), Number(cfg.ANO_LETIVO_ATUAL) || '');
  upsert_('correcoes', 'id', linhas);
  return { salvas: linhas.length };
}

function listarCorrecoes_(p, u) {
  const sh = planilha_().getSheetByName('correcoes');
  if (!sh) return [];
  let linhas = lerAba_('correcoes');
  if (p && p.provaId) linhas = linhas.filter(function (l) { return String(l.prova_id) === String(p.provaId); });
  return correcoesVisiveis(u, linhas, lerProvas_());
}

// --- GERAÇÃO DO PDF OFICIAL ---

// Ordem das alternativas: sorteio fixo por prova e questão (alternativasNaProva, nas regras compartilhadas).
// Gerar de novo dá as mesmas letras, e o gabarito da correção de cartões bate com o caderno impresso.
function questaoComAlternativas_(q) {
  return { id: String(q.id), tipo: q.tipo, gabarito: q.gabarito, alternativas: jsonSeguro_(q.alternativas_json, []),
    disciplina: q.disciplina, descritor: q.descritor };
}

function prepararQuestao_(q, numero, prova) {
  const r = alternativasNaProva(prova, questaoComAlternativas_(q));
  const alternativas = r.alternativas;
  const gabarito = r.gabarito;
  return {
    numero: numero, enunciado: String(q.enunciado || ''), alternativas: alternativas, gabarito: gabarito,
    comentario: String(q.comentario || ''), tipo: q.tipo, imagemFileId: q.imagem_file_id || '', descritor: q.descritor || '',
    disciplina: String(q.disciplina || ''),
  };
}

function escapeRegex_(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function substituir_(secao, marcador, valor) {
  const seguro = String(valor == null ? '' : valor).replace(/\\/g, '\\\\').replace(/\$/g, '\\$');
  secao.replaceText(escapeRegex_(marcador), seguro);
}

const dois_ = function (n) { return (n < 10 ? '0' : '') + n; };

function dataBr_(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[3] + '/' + m[2] + '/' + m[1] : String(iso || '');
}

/**
 * Modelos sem marcadores (como o da escola, com a tabela "ÁREA DE CONHECIMENTO:", "PROFESSOR (A):",
 * "1º BIM (  )"...): o texto é escrito logo depois de cada rótulo, só na CÓPIA do modelo.
 */
// A busca do Google Docs não aceita (?i) nem grupos: a caixa é tratada letra a letra.
function semCaixa_(palavra) {
  const variantes = { 'Á': 'ÁáAa', 'É': 'ÉéEe', 'Í': 'ÍíIi', 'Ó': 'ÓóOo', 'Ú': 'ÚúUu', 'Ç': 'ÇçCc', 'Ã': 'ÃãAa', 'Ê': 'ÊêEe' };
  return palavra.split('').map(function (c) {
    if (c === ' ') return '\\s+';
    const v = variantes[c] || (c.toUpperCase() !== c.toLowerCase() ? c.toUpperCase() + c.toLowerCase() : '');
    return v ? '[' + v + ']' : c;
  }).join('');
}

const ROTULOS_MODELO = [
  { chave: 'area', nome: 'Área de conhecimento', buscas: [semCaixa_('ÁREA D') + '[EeOo]' + '\\s+' + semCaixa_('CONHECIMENTO') + '\\s*:'] },
  { chave: 'disciplina', nome: 'Componente curricular', buscas: [semCaixa_('COMPONENTE CURRICULAR') + '\\s*:', semCaixa_('DISCIPLINA') + '\\s*:'] },
  { chave: 'professor', nome: 'Professor(a)', buscas: [semCaixa_('PROFESSOR') + '\\s*\\([Aa]\\)\\s*:', semCaixa_('PROFESSOR') + '[Aa]?\\s*:'] },
  { chave: 'serie', nome: 'Série', buscas: [semCaixa_('SÉRIE') + '\\s*:'] },
  { chave: 'turma', nome: 'Turma', buscas: [semCaixa_('TURMA') + '\\s*:'] },
  { chave: 'data', nome: 'Data', buscas: [semCaixa_('DATA') + '\\s*:[\\s_]*/[\\s_]*/', semCaixa_('DATA') + '\\s*:'] },
  { chave: 'bimestre', nome: 'Bimestre', buscas: ['[1-4]\\s*[ºo°]\\s*' + semCaixa_('BIM') + '[A-Za-z]*\\s*\\(\\s*\\)'] },
];

function acharRotulo_(secoes, buscas) {
  for (let b = 0; b < buscas.length; b++) {
    for (let i = 0; i < secoes.length; i++) {
      const achado = secoes[i] && secoes[i].findText(buscas[b]);
      if (achado) return achado;
    }
  }
  return null;
}

function rotulosEncontrados_(secoes) {
  return ROTULOS_MODELO.filter(function (r) { return acharRotulo_(secoes, r.buscas); });
}

function preencherPorRotulos_(secoes, dados) {
  const escrever = function (buscas, valor, substituirTudo) {
    const achado = acharRotulo_(secoes, buscas);
    if (!achado || !valor) return false;
    const texto = achado.getElement().asText();
    const ini = achado.getStartOffset();
    const fim = achado.getEndOffsetInclusive();
    if (substituirTudo) {
      texto.deleteText(ini, fim);
      texto.insertText(ini, valor);
    } else {
      texto.insertText(fim + 1, ' ' + valor);
      texto.setBold(fim + 1, fim + 1 + valor.length, false);
    }
    return true;
  };
  const r = {};
  ROTULOS_MODELO.forEach(function (x) { r[x.chave] = x.buscas; });
  escrever(r.area, dados.area);
  escrever(r.disciplina, dados.disciplina);
  escrever(r.professor, dados.professor);
  escrever(r.serie, dados.serie);
  escrever(r.turma, dados.turma);
  if (dados.data) {
    if (!escrever([r.data[0]], 'DATA: ' + dados.data, true)) escrever([r.data[1]], dados.data);
  }
  // Marca o bimestre da prova: "2º BIM (  )" vira "2º BIM ( X )"; recuperação marca "REC (  )"
  const n = (String(dados.bimestre).match(/[1-4]/) || [])[0];
  if (/recupera/i.test(dados.bimestre)) escrever([semCaixa_('REC') + '[A-Za-zÇçÃã]*\\s*\\(\\s*\\)'], 'REC ( X )', true);
  else if (n) escrever([n + '\\s*[ºo°]\\s*' + semCaixa_('BIM') + '[A-Za-z]*\\s*\\(\\s*\\)'], n + 'º BIM ( X )', true);
}

function inserirCorpo_(body, questoes, separar, titulo) {
  const larguraUtil = body.getPageWidth() - body.getMarginLeft() - body.getMarginRight();
  const achado = body.findText(escapeRegex_('{{CORPO_DA_PROVA}}'));
  let pos;
  if (achado) {
    let el = achado.getElement();
    while (el.getParent() && el.getParent().getType() !== DocumentApp.ElementType.BODY_SECTION) el = el.getParent();
    pos = body.getChildIndex(el) + 1;
    if (el.getType() === DocumentApp.ElementType.PARAGRAPH) {
      el.asParagraph().editAsText().replaceText(escapeRegex_('{{CORPO_DA_PROVA}}'), '');
      if (!el.asParagraph().getText().trim()) el.asParagraph().setText(' ');
    } else {
      achado.getElement().asText().replaceText(escapeRegex_('{{CORPO_DA_PROVA}}'), '');
    }
  } else {
    pos = body.getNumChildren();
  }

  const par = function (texto, op) {
    op = op || {};
    const p = body.insertParagraph(pos++, texto);
    p.setHeading(DocumentApp.ParagraphHeading.NORMAL);
    if (texto) p.editAsText().setBold(!!op.negrito);
    if (op.recuo) p.setIndentStart(op.recuo).setIndentFirstLine(op.recuo);
    p.setSpacingAfter(op.depois == null ? 4 : op.depois);
    return p;
  };

  // Modelo sem {{TITULO_AVALIACAO}}: título e valor logo antes das questões
  if (titulo) {
    const t = par(titulo, { negrito: true, depois: 8 });
    t.setAlignment(DocumentApp.HorizontalAlignment.CENTER).setSpacingBefore(8);
  }

  let disciplinaAtual = '';
  questoes.forEach(function (q) {
    // Caderno da área: subtítulo discreto quando muda a disciplina (numeração continua)
    if (separar && q.disciplina && q.disciplina !== disciplinaAtual) {
      disciplinaAtual = q.disciplina;
      const sub = par(q.disciplina.toUpperCase(), { negrito: true, depois: 6 });
      sub.editAsText().setFontSize(10).setForegroundColor('#374151');
      sub.setSpacingBefore(10);
    }
    par('Questão ' + dois_(q.numero), { negrito: true, depois: 2 });
    q.enunciado.split('\n').forEach(function (l) { par(l, { depois: 2 }); });

    if (q.imagemFileId) {
      try {
        const holder = body.insertParagraph(pos++, '');
        const img = holder.appendInlineImage(DriveApp.getFileById(q.imagemFileId).getBlob());
        const maximo = Math.min(larguraUtil, 420);
        if (img.getWidth() > maximo) {
          img.setHeight(Math.round(img.getHeight() * maximo / img.getWidth()));
          img.setWidth(Math.round(maximo));
        }
        holder.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
      } catch (e) {
        par('[imagem indisponível]', {});
      }
    }

    if (q.alternativas.length) {
      q.alternativas.forEach(function (a) { par('(' + a.letra + ') ' + a.texto, { recuo: 18, depois: 1 }); });
    } else {
      for (let i = 0; i < 5; i++) par('____________________________________________________________________________', { depois: 6 });
    }
    par('', { depois: 8 });
  });
}

function nomeSeguro_(s) {
  return String(s).replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120);
}

/** Coordenação: copia o modelo oficial para Provas_Geradas, preenche, exporta em PDF e devolve em Base64. */
function gerarProvaOficial_(p) {
  const provas = lerProvas_();
  const prova = provas.filter(function (x) { return x.id === String(p.id); })[0];
  if (!prova) throw erro_('Prova não encontrada.', 'NAO_ENCONTRADO');
  if (['Aguardando Coordenação', 'Aprovada para impressão', 'Impressa'].indexOf(prova.status) < 0) {
    throw erro_('O PDF oficial é gerado para provas que já chegaram à Coordenação.', 'VALIDACAO');
  }
  if (!prova.questoes_ids.length) throw erro_('A prova não tem questões.', 'VALIDACAO');
  const templateId = resolverTemplateId_();
  if (!templateId) throw erro_('Nenhum modelo de prova vinculado. Vincule o Google Docs da escola em Configurações.', 'SEM_TEMPLATE');

  const mapa = {};
  lerAba_('questoes').forEach(function (q) { mapa[String(q.id)] = q; });
  const questoes = prova.questoes_ids.map(function (id, i) {
    if (!mapa[id]) throw erro_('Uma questão desta prova não existe mais no banco (' + id + ').', 'NAO_ENCONTRADA');
    return prepararQuestao_(mapa[id], i + 1, prova);
  });

  const caderno = prova.tipo_caderno === 'Area_Consolidada';
  let professores = prova.autor_nome;
  if (caderno) {
    const nomes = provas.filter(function (x) { return prova.provas_origem_ids.indexOf(x.id) >= 0; })
      .map(function (x) { return x.autor_nome; }).filter(function (n, i, a) { return n && a.indexOf(n) === i; });
    if (nomes.length) professores = nomes.join(', ');
  }
  const cfg = lerConfig_();
  const valores = {
    '{{ESCOLA}}': cfg.NOME_ESCOLA || NOME_ESCOLA_PADRAO,
    '{{TITULO_AVALIACAO}}': prova.titulo || 'Avaliação',
    '{{AREA}}': prova.area,
    '{{DISCIPLINA}}': prova.disciplinas.join(', '),
    '{{PROFESSOR}}': professores,
    '{{TURMA}}': prova.turmas.join(', '),
    '{{SERIE}}': prova.serie,
    '{{DATA}}': dataBr_(prova.data_aplicacao),
    '{{BIMESTRE}}': prova.bimestre,
    '{{VALOR}}': prova.valor || cfg.VALOR_PADRAO_PROVA || '',
  };

  const pastaProvas = DriveApp.getFolderById(prop_('PASTA_PROVAS_ID'));
  const carimbo = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HHmm');
  const base = nomeSeguro_([prova.serie, prova.disciplinas.length > 1 ? prova.area : prova.disciplinas[0], prova.bimestre, carimbo].filter(String).join(' - '));

  let copia;
  try {
    copia = DriveApp.getFileById(templateId).makeCopy(base, pastaProvas);
  } catch (e) {
    throw erro_('Não foi possível copiar o modelo de prova. Verifique se a conta da escola tem acesso ao documento.', 'SEM_ACESSO');
  }
  const doc = DocumentApp.openById(copia.getId());
  const secoes = [doc.getHeader(), doc.getBody(), doc.getFooter()];
  const temMarcador = function (m) { return secoes.some(function (s) { return s && s.findText(escapeRegex_(m)); }); };
  const temTitulo = temMarcador('{{TITULO_AVALIACAO}}');
  // Rótulos só valem para modelos SEM marcadores (senão "Disciplina: {{DISCIPLINA}}" sairia repetido)
  const usaMarcadores = MARCADORES.some(temMarcador);
  secoes.forEach(function (secao) {
    if (!secao) return;
    Object.keys(valores).forEach(function (m) { substituir_(secao, m, valores[m]); });
  });
  if (!usaMarcadores) preencherPorRotulos_(secoes, {
    area: valores['{{AREA}}'], disciplina: valores['{{DISCIPLINA}}'], professor: valores['{{PROFESSOR}}'],
    serie: valores['{{SERIE}}'], turma: valores['{{TURMA}}'], data: valores['{{DATA}}'], bimestre: valores['{{BIMESTRE}}'],
  });
  const titulo = temTitulo ? '' : String(valores['{{TITULO_AVALIACAO}}']).toUpperCase() +
    (valores['{{VALOR}}'] ? ' · VALOR: ' + valores['{{VALOR}}'] + ' PONTOS' : '');
  inserirCorpo_(doc.getBody(), questoes, caderno && p.separarDisciplinas !== false, titulo);
  doc.saveAndClose();
  const pdfProva = copia.getAs(MimeType.PDF).setName(base + '.pdf');

  let pdfGabarito = null;
  let docGabarito = null;
  if (p.incluirGabarito !== false) {
    docGabarito = criarGabarito_(questoes, base, prova, valores, pastaProvas);
    pdfGabarito = docGabarito.getAs(MimeType.PDF).setName(base + ' - GABARITO.pdf');
  }

  // Cópia privada (sem compartilhamento) e remoção dos Docs temporários, todos dentro de Provas_Geradas
  const salvar = p.salvarCopia !== false;
  let pdfId = '';
  if (salvar) {
    pdfId = pastaProvas.createFile(pdfProva).getId();
    if (pdfGabarito) pastaProvas.createFile(pdfGabarito);
  }
  copia.setTrashed(true);
  if (docGabarito) docGabarito.setTrashed(true);
  if (pdfId) {
    comLock_(function () {
      const atual = lerProvas_().filter(function (x) { return x.id === prova.id; })[0];
      if (atual) { atual.pdf_file_id = pdfId; gravarProvas_([atual]); }
    });
  }

  return {
    caderno: { nome: base + '.pdf', base64: Utilities.base64Encode(pdfProva.getBytes()) },
    gabarito: pdfGabarito ? { nome: base + ' - GABARITO.pdf', base64: Utilities.base64Encode(pdfGabarito.getBytes()) } : null,
    copiaSalva: salvar,
  };
}

function criarGabarito_(questoes, base, prova, valores, pastaProvas) {
  const doc = DocumentApp.create(base + ' - GABARITO');
  const arquivo = DriveApp.getFileById(doc.getId());
  arquivo.moveTo(pastaProvas); // nada fica solto no Meu Drive
  const body = doc.getBody();
  body.appendParagraph(valores['{{ESCOLA}}']).setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph('Gabarito comentado · ' + valores['{{TITULO_AVALIACAO}}']).setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendParagraph(valores['{{AREA}}'] + ' · ' + valores['{{DISCIPLINA}}'] + ' · ' + valores['{{SERIE}}'] + ' · ' +
    valores['{{BIMESTRE}}'] + (valores['{{DATA}}'] ? ' · ' + valores['{{DATA}}'] : ''));
  body.appendParagraph('Professor(a): ' + valores['{{PROFESSOR}}']);
  body.appendParagraph('Documento de uso exclusivo dos professores e da Coordenação.').editAsText().setItalic(true).setFontSize(9);
  const objetivas = questoes.filter(function (q) { return q.gabarito; });
  if (objetivas.length) {
    body.appendTable([['Questão', 'Disciplina', 'Resposta']].concat(objetivas.map(function (q) { return [dois_(q.numero), q.disciplina, q.gabarito]; })));
  }
  questoes.forEach(function (q) {
    body.appendParagraph('Questão ' + dois_(q.numero) + (q.gabarito ? ' · Alternativa ' + q.gabarito : ' · Discursiva'))
      .setHeading(DocumentApp.ParagraphHeading.HEADING3);
    if (q.descritor) body.appendParagraph('Descritor: ' + q.descritor).editAsText().setItalic(true).setFontSize(9);
    body.appendParagraph(q.comentario || 'Sem comentário cadastrado.');
  });
  doc.saveAndClose();
  return arquivo;
}

/**
 * Agendável: só olha dentro de Provas_Geradas (pelo ID guardado) e só move para a lixeira
 * arquivos com mais de 30 dias (ou do prazo maior definido em RETENCAO_DIAS_PDF). Nada é excluído de vez.
 */
function limparProvasAntigas() {
  const pasta = DriveApp.getFolderById(prop_('PASTA_PROVAS_ID'));
  const dias = Math.max(30, Number(lerConfig_().RETENCAO_DIAS_PDF) || 30);
  const limite = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);
  const it = pasta.getFiles();
  let total = 0;
  while (it.hasNext()) {
    const f = it.next();
    if (f.getDateCreated() < limite) { f.setTrashed(true); total++; }
  }
  Logger.log('limparProvasAntigas: ' + total + ' arquivo(s) de Provas_Geradas na lixeira (mais de ' + dias + ' dias).');
  return total;
}

// --- ALUNOS, TURMAS E ESPELHOS ---

function salvarTurma_(t) {
  const nome = normalizarTurma(t && t.nome_turma);
  if (!nome) throw erro_('Informe o nome da turma.', 'VALIDACAO');
  const ano = Number(t.ano_letivo) || Number(lerConfig_().ANO_LETIVO_ATUAL);
  const id = idTurma(nome, ano);
  // Mantém o(a) diretor(a) de turma já definido(a)
  const existente = lerAba_('turmas').filter(function (x) { return String(x.id_turma) === id; })[0] || {};
  return upsert_('turmas', 'id_turma', [Object.assign({}, existente, {
    id_turma: id, nome_turma: nome, serie: t.serie || existente.serie || '', turno: t.turno || existente.turno || '', ano_letivo: ano, ativa: t.ativa !== false,
  })])[0];
}

function salvarAluno_(reg) {
  if (!reg || !String(reg.nome || '').trim()) throw erro_('Nome do aluno é obrigatório.', 'VALIDACAO');
  if (!String(reg.matricula || '').trim()) throw erro_('Matrícula é obrigatória.', 'VALIDACAO');
  if (!normalizarTurma(reg.turma_atual)) throw erro_('Turma é obrigatória.', 'VALIDACAO');
  const a = alunoDeLinha_(reg);
  const cfg = lerConfig_();
  if (!a.ano_letivo) a.ano_letivo = Number(cfg.ANO_LETIVO_ATUAL);
  const turmas = lerAba_('turmas').map(turmaDeLinha_);
  if (!turmas.some(function (t) { return t.nome_turma === a.turma_atual && Number(t.ano_letivo) === Number(a.ano_letivo); })) {
    salvarTurma_({ nome_turma: a.turma_atual, ano_letivo: a.ano_letivo });
  }
  const salvo = upsert_('alunos', 'matricula', [alunoParaLinha_(a)])[0];
  if (a.status !== 'Ativo') {
    const liberar = {};
    liberar[a.turma_atual] = [a.matricula];
    gravarEspelhosLiberados_(liberar);
  }
  return salvo;
}

function gravarEspelhosLiberados_(liberar) {
  const espelhos = lerAba_('espelhos_sala').map(espelhoDeLinha_);
  const alterados = liberarAssentosEspelhos(espelhos, liberar);
  if (alterados.length) upsert_('espelhos_sala', 'id', alterados.map(espelhoParaLinha_));
  return alterados.length;
}

/** Núcleo compartilhado pelo site, pela transferência manual e pela pasta do Drive. */
function executarSincronizacao_(registros, opcoes, origem, arquivo) {
  const cfg = lerConfig_();
  const alunos = lerAba_('alunos').map(alunoDeLinha_);
  const turmas = lerAba_('turmas').map(turmaDeLinha_);
  const r = reconciliarAlunos(alunos, turmas, registros, {
    anoLetivo: Number(cfg.ANO_LETIVO_ATUAL) || new Date().getFullYear(),
    modoCompleto: Boolean(opcoes.modoCompleto),
    escopo: opcoes.escopo || 'turmas',
  });
  if (opcoes.simular) return { simulado: true, resumo: r.resumo, itens: r.itens };

  regravarAba_('alunos', r.alunos.map(alunoParaLinha_));
  regravarAba_('turmas', r.turmas);
  const espelhos = gravarEspelhosLiberados_(r.liberarAssentos);
  const s = r.resumo;
  registrarLog_(origem, arquivo, s, s.inseridos + ' novo(s), ' + s.atualizados_turma + ' troca(s) de turma, ' + s.reativados +
    ' reativado(s), ' + s.desativados + ' desativado(s), ' + s.turmas_criadas + ' turma(s) criada(s), ' + espelhos + ' espelho(s) ajustado(s)' +
    (r.itens.avisos.length ? '. Avisos: ' + r.itens.avisos.slice(0, 5).join(' | ') : ''));
  return { simulado: false, resumo: s, itens: r.itens, espelhosAtualizados: espelhos };
}

function syncAlunosLote_(p) {
  if (!Array.isArray(p.registros) || !p.registros.length) throw erro_('Lista de alunos vazia.', 'VALIDACAO');
  if (p.registros.length > 5000) throw erro_('Limite de 5000 linhas por atualização.', 'VALIDACAO');
  if (p.simular) return executarSincronizacao_(p.registros, p, 'site', p.arquivo);
  return comLock_(function () { return executarSincronizacao_(p.registros, p, 'site', p.arquivo || 'colagem'); });
}

function transferirAluno_(p) {
  const reg = lerAba_('alunos').map(alunoDeLinha_).filter(function (a) { return a.matricula === String(p.matricula); })[0];
  if (!reg) throw erro_('Aluno não encontrado.', 'NAO_ENCONTRADO');
  const destino = normalizarTurma(p.novaTurma);
  if (!destino) throw erro_('Informe a turma de destino.', 'VALIDACAO');
  return executarSincronizacao_([{ matricula: reg.matricula, nome: reg.nome, turma: destino }], { modoCompleto: false }, 'manual',
    'Transferência ' + reg.turma_atual + ' -> ' + destino);
}

function salvarEspelho_(e) {
  if (!e || !String(e.turma || '').trim()) throw erro_('Espelho sem turma.', 'VALIDACAO');
  if (!e.id) e.id = idEspelho(e.turma, e.ano_letivo);
  return upsert_('espelhos_sala', 'id', [e])[0];
}

function promoverTurmasAnoLetivo_(p, automatica) {
  const novoAno = Number(p.novoAno);
  const cfg = lerConfig_();
  if (!novoAno || novoAno <= Number(cfg.ANO_LETIVO_ATUAL)) throw erro_('O novo ano letivo deve ser maior que o atual.', 'VALIDACAO');
  if (!p.mapa || !Object.keys(p.mapa).length) throw erro_('Mapa de transição vazio.', 'VALIDACAO');
  const r = promoverTurmas(
    lerAba_('alunos').map(alunoDeLinha_),
    lerAba_('turmas').map(turmaDeLinha_),
    lerAba_('espelhos_sala').map(espelhoDeLinha_),
    p.mapa, novoAno);
  regravarAba_('alunos', r.alunos.map(alunoParaLinha_));
  regravarAba_('turmas', r.turmas);
  regravarAba_('espelhos_sala', r.espelhos.map(espelhoParaLinha_));
  gravarConfig_('ANO_LETIVO_ATUAL', String(novoAno));
  const s = r.resumo;
  registrarLog_('virada_ano', automatica ? 'automática' : JSON.stringify(p.mapa), s, (automatica ? 'Virada automática' : 'Virada') + ' para ' + novoAno + ': ' + s.promovidos + ' promovido(s), ' + s.egressos +
    ' egresso(s), ' + s.sem_mapeamento + ' sem mapeamento, ' + s.turmas_criadas + ' turma(s) criada(s), ' + s.espelhos_arquivados + ' espelho(s) arquivado(s)');
  return { resumo: s };
}

// --- PASTA DO DRIVE: Atualizacao_Alunos (gatilho automático) ---

/** Agendável (a cada hora ou diariamente) e também acionado pelo site. */
function processarPastaAtualizacaoAlunos() {
  const pasta = DriveApp.getFolderById(prop_('PASTA_ATUALIZACAO_ID'));
  const processados = DriveApp.getFolderById(prop_('PASTA_PROCESSADOS_ID'));
  const cfg = lerConfig_();
  const opcoes = { modoCompleto: String(cfg.SYNC_MODO_COMPLETO).toLowerCase() === 'true', escopo: cfg.SYNC_ESCOPO || 'turmas' };
  const resultados = [];
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) throw erro_('Outra atualização está em andamento. Tente novamente em instantes.', 'OCUPADO');
  try {
    const it = pasta.getFiles();
    while (it.hasNext()) {
      const arquivo = it.next();
      const nome = arquivo.getName();
      const carimbo = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HHmm');
      try {
        const linhas = lerArquivoAlunos_(arquivo);
        const mapeado = mapearRegistros(linhas, {});
        if (!mapeado.registros.length) throw new Error('Nenhum aluno reconhecido (confira as colunas Matrícula, Nome e Turma).');
        const r = executarSincronizacao_(mapeado.registros, opcoes, 'pasta_drive', nome);
        arquivo.setName(carimbo + ' - ' + nome);
        arquivo.moveTo(processados);
        resultados.push({ arquivo: nome, texto: r.resumo.inseridos + ' novo(s), ' + r.resumo.atualizados_turma + ' troca(s), ' +
          r.resumo.reativados + ' reativado(s), ' + r.resumo.desativados + ' desativado(s).', resumo: r.resumo });
      } catch (e) {
        registrarLog_('pasta_drive', nome, {}, 'ERRO: ' + e.message);
        arquivo.setName(carimbo + ' - ERRO - ' + nome);
        arquivo.moveTo(processados);
        resultados.push({ arquivo: nome, erro: e.message });
      }
    }
  } finally {
    lock.releaseLock();
  }
  Logger.log('processarPastaAtualizacaoAlunos: ' + resultados.length + ' arquivo(s). ' + JSON.stringify(resultados));
  return { arquivos: resultados };
}

function lerArquivoAlunos_(arquivo) {
  const mime = arquivo.getMimeType();
  if (mime === MimeType.GOOGLE_SHEETS) return SpreadsheetApp.openById(arquivo.getId()).getSheets()[0].getDataRange().getDisplayValues();
  if (/spreadsheetml|ms-excel/.test(mime) || /\.xlsx?$/i.test(arquivo.getName())) {
    const tempId = converterParaPlanilha_(arquivo);
    try {
      return SpreadsheetApp.openById(tempId).getSheets()[0].getDataRange().getDisplayValues();
    } finally {
      DriveApp.getFileById(tempId).setTrashed(true);
    }
  }
  if (/text|csv|tab-separated/.test(mime) || /\.(csv|txt|tsv)$/i.test(arquivo.getName())) {
    let texto = arquivo.getBlob().getDataAsString('UTF-8');
    if (texto.indexOf('�') >= 0) texto = arquivo.getBlob().getDataAsString('ISO-8859-1'); // CSV salvo pelo Excel no Windows
    return parseTabela(texto);
  }
  throw new Error('Formato não suportado (' + mime + '). Use Planilha Google, .xlsx ou .csv.');
}

function converterParaPlanilha_(arquivo) {
  if (typeof Drive === 'undefined') {
    throw new Error('Para ler .xlsx ative o serviço avançado "Drive API" no editor (Serviços > + > Drive API) ou envie como Planilha Google/CSV.');
  }
  let novo;
  try {
    novo = Drive.Files.copy({ name: 'tmp_' + arquivo.getName(), mimeType: MimeType.GOOGLE_SHEETS, parents: [prop_('PASTA_PROCESSADOS_ID')] }, arquivo.getId()); // Drive API v3
  } catch (e) {
    novo = Drive.Files.copy({ title: 'tmp_' + arquivo.getName(), mimeType: MimeType.GOOGLE_SHEETS, parents: [{ id: prop_('PASTA_PROCESSADOS_ID') }] }, arquivo.getId()); // v2
  }
  return novo.id;
}

// =====================================================================
// CALENDÁRIO ESCOLAR AUTOMÁTICO
// Cópia fiel de js/calendario.js (gerada por apps-script/embutir-motor.js).
// =====================================================================

// Padrão aproximado da rede estadual do Ceará. A Coordenação ajusta em Configurações.
const CALENDARIO_PADRAO = {
  VIRADA_ANO: '20/01', // a partir deste dia o ano letivo passa a ser o novo (antes dele, ainda vale o anterior)
  INICIO_BIMESTRES: '02/02, 20/04, 27/07, 05/10',
  VIRADA_AUTOMATICA: 'true',
};

const NOMES_BIMESTRES = ['1º Bimestre', '2º Bimestre', '3º Bimestre', '4º Bimestre'];
const DIAS_NO_MES = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** 'DD/MM' -> número MMDD (ex.: '20/01' -> 120). Devolve 0 se inválido. */
function lerDiaMes(texto) {
  const m = String(texto || '').trim().match(/^(\d{1,2})\/(\d{1,2})$/);
  if (!m) return 0;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > DIAS_NO_MES[mes - 1]) return 0;
  return mes * 100 + dia;
}

function formatarDiaMes(mmdd) {
  const dia = mmdd % 100;
  const mes = Math.floor(mmdd / 100);
  return (dia < 10 ? '0' : '') + dia + '/' + (mes < 10 ? '0' : '') + mes;
}

/** Lê e confere o calendário. Lança erro com mensagem clara se algo não fizer sentido. */
function validarCalendario(virada, inicios) {
  const v = lerDiaMes(virada);
  if (!v) throw new Error('Data da virada inválida. Use dia/mês, por exemplo 20/01.');
  const lista = (Array.isArray(inicios) ? inicios : String(inicios || '').split(','))
    .map((s) => String(s).trim()).filter(Boolean);
  if (lista.length !== 4) throw new Error('Informe o início dos 4 bimestres (dia/mês).');
  const nums = lista.map(lerDiaMes);
  nums.forEach((n, i) => { if (!n) throw new Error('Início do ' + NOMES_BIMESTRES[i] + ' inválido. Use dia/mês.'); });
  for (let i = 1; i < 4; i++) {
    if (nums[i] <= nums[i - 1]) throw new Error('Os bimestres precisam estar em ordem: o ' + NOMES_BIMESTRES[i] + ' começa depois do anterior.');
  }
  if (v >= nums[0]) throw new Error('A virada do ano precisa ser antes do início do 1º Bimestre.');
  return { virada: formatarDiaMes(v), inicios: nums.map(formatarDiaMes) };
}

/** Calendário a partir das configurações da escola; valores ausentes ou inválidos usam o padrão. */
function lerCalendario(cfg) {
  const c = cfg || {};
  let cal;
  try {
    cal = validarCalendario(c.VIRADA_ANO || CALENDARIO_PADRAO.VIRADA_ANO, c.INICIO_BIMESTRES || CALENDARIO_PADRAO.INICIO_BIMESTRES);
  } catch (e) {
    cal = validarCalendario(CALENDARIO_PADRAO.VIRADA_ANO, CALENDARIO_PADRAO.INICIO_BIMESTRES);
  }
  cal.automatica = String(c.VIRADA_AUTOMATICA === undefined ? CALENDARIO_PADRAO.VIRADA_AUTOMATICA : c.VIRADA_AUTOMATICA).toLowerCase() !== 'false';
  return cal;
}

const mesDiaDe = (data) => (data.getMonth() + 1) * 100 + data.getDate();

/** Ano letivo de uma data: antes da virada (início de janeiro) ainda vale o ano anterior. */
function anoLetivoPorData(data, cfg) {
  const d = data || new Date();
  const cal = lerCalendario(cfg);
  return mesDiaDe(d) < lerDiaMes(cal.virada) ? d.getFullYear() - 1 : d.getFullYear();
}

/** Bimestre de uma data. Nas férias de janeiro vale o 4º do ano anterior; depois da virada, o 1º. */
function bimestrePorData(data, cfg) {
  const d = data || new Date();
  const cal = lerCalendario(cfg);
  const md = mesDiaDe(d);
  if (md < lerDiaMes(cal.virada)) return NOMES_BIMESTRES[3];
  let indice = 0;
  cal.inicios.forEach((ini, i) => { if (md >= lerDiaMes(ini)) indice = i; });
  return NOMES_BIMESTRES[indice];
}

/** Tudo o que o site precisa mostrar sobre o calendário. */
function resumoCalendario(cfg, data) {
  const d = data || new Date();
  const cal = lerCalendario(cfg);
  const ano = anoLetivoPorData(d, cfg);
  return {
    anoLetivo: ano,
    bimestre: bimestrePorData(d, cfg),
    virada: cal.virada,
    inicios: cal.inicios,
    viradaAutomatica: cal.automatica,
    proximaVirada: cal.virada + '/' + (ano + 1),
  };
}

// =====================================================================
// REGRAS DO FLUXO DE PROVAS E PERMISSÕES
// Cópia fiel de js/fluxo-provas.js (gerada por apps-script/embutir-motor.js).
// =====================================================================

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

// =====================================================================
// MOTOR DE SINCRONIZAÇÃO
// Cópia fiel de js/sync-engine.js (gerada por apps-script/embutir-motor.js).
// =====================================================================

const SITUACOES_SAIDA = /(transf|remanej|cancel|desist|evad|abandon|inativ|falec)/i;

const ALIASES_COLUNAS = {
  matricula: ['matricula', 'matr', 'mat', 'cod aluno', 'codigo aluno', 'codigo do aluno', 'ra', 'id aluno', 'inep aluno'],
  nome: ['nome', 'nome do aluno', 'aluno', 'nome aluno', 'estudante', 'nome completo', 'nome do estudante'],
  turma: ['turma', 'classe', 'nome da turma', 'turma atual'],
  serie: ['serie', 'ano serie', 'etapa', 'serie ano', 'ano'],
  turno: ['turno', 'periodo'],
  situacao: ['situacao', 'status', 'situacao do aluno', 'situacao da matricula', 'situacao matricula'],
};

function normalizarNome(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizarMatricula(m) {
  return String(m == null ? '' : m).trim().replace(/\.0+$/, '').replace(/\s+/g, '');
}

function normalizarTurma(t) {
  return String(t == null ? '' : t).replace(/\s+/g, ' ').trim();
}

function idTurma(nome, ano) {
  return normalizarNome(nome).replace(/ /g, '_') + '_' + ano;
}

function idEspelho(turma, ano) {
  return 'esp_' + idTurma(turma, ano);
}

function clonar(obj) {
  return JSON.parse(JSON.stringify(obj));
}

// ---------- Leitura de tabelas (CSV/TSV/colagem) ----------

function detectarSeparador(linha) {
  const contagem = { ';': 0, ',': 0, '\t': 0 };
  let aspas = false;
  for (const c of linha) {
    if (c === '"') aspas = !aspas;
    else if (!aspas && c in contagem) contagem[c]++;
  }
  const melhor = Object.keys(contagem).sort((a, b) => contagem[b] - contagem[a])[0];
  return contagem[melhor] > 0 ? melhor : null;
}

/** Converte texto CSV/TSV em matriz de células, respeitando aspas. */
function parseTabela(texto) {
  const limpo = String(texto || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  // Detecta o separador nas primeiras linhas (relatórios costumam ter uma linha de título sem separador)
  const amostra = limpo.split('\n').filter((l) => l.trim()).slice(0, 15).join('\n');
  const sep = detectarSeparador(amostra);
  if (!sep) return limpo.split('\n').map((l) => [l.trim()]).filter((l) => l[0]);
  const linhas = [];
  let linha = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i < limpo.length; i++) {
    const c = limpo[i];
    if (aspas) {
      if (c === '"' && limpo[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo.trim()); campo = ''; }
    else if (c === '\n') { linha.push(campo.trim()); linhas.push(linha); linha = []; campo = ''; }
    else campo += c;
  }
  if (campo || linha.length) { linha.push(campo.trim()); linhas.push(linha); }
  return linhas.filter((l) => l.some((x) => x !== ''));
}

function identificarColuna(cabecalho) {
  const h = normalizarNome(cabecalho).toLowerCase();
  if (!h) return null;
  for (const campo of Object.keys(ALIASES_COLUNAS)) {
    if (ALIASES_COLUNAS[campo].indexOf(h) >= 0) return campo;
  }
  if (/letivo/.test(h)) return null;
  for (const campo of Object.keys(ALIASES_COLUNAS)) {
    if (ALIASES_COLUNAS[campo].some((a) => a.length > 3 && h.indexOf(a) === 0)) return campo;
  }
  return null;
}

/**
 * Transforma uma matriz (com ou sem cabeçalho) em registros { matricula, nome, turma, serie, turno, situacao }.
 * opcoes.turmaPadrao é usada quando o arquivo não tem coluna de turma.
 */
function mapearRegistros(linhas, opcoes) {
  opcoes = opcoes || {};
  let idxCab = -1;
  let mapa = {};
  for (let i = 0; i < Math.min(linhas.length, 15); i++) {
    const m = {};
    linhas[i].forEach((cel, j) => {
      const campo = identificarColuna(cel);
      if (campo && m[campo] === undefined) m[campo] = j;
    });
    if (m.nome !== undefined) { idxCab = i; mapa = m; break; }
  }
  const avisos = [];
  if (idxCab < 0) {
    // Sem cabeçalho: "Nome" ou "Matrícula;Nome;Turma"
    const largura = Math.max.apply(null, linhas.map((l) => l.length));
    mapa = largura === 1 ? { nome: 0 } : { matricula: 0, nome: 1, turma: 2 };
    avisos.push('Cabeçalho não encontrado: usando ' + (largura === 1 ? '"Nome"' : '"Matrícula; Nome; Turma"') + '.');
  }
  const registros = linhas.slice(idxCab + 1).map((l) => {
    const v = (campo) => (mapa[campo] === undefined ? '' : String(l[mapa[campo]] == null ? '' : l[mapa[campo]]).trim());
    let turma = normalizarTurma(v('turma'));
    const serie = v('serie');
    if (turma && serie && /^[A-Za-z]$/.test(turma)) turma = normalizarTurma(serie + ' ' + turma.toUpperCase());
    if (!turma) turma = normalizarTurma(opcoes.turmaPadrao || serie);
    return { matricula: normalizarMatricula(v('matricula')), nome: v('nome').replace(/\s+/g, ' '), turma, serie, turno: v('turno'), situacao: v('situacao') };
  }).filter((r) => r.nome || r.matricula);
  return { registros, colunas: Object.keys(mapa), avisos };
}

// ---------- Reconciliação (diff) ----------

/**
 * alunos/turmas: objetos já convertidos (restricoes e historico como arrays).
 * registros: lista oficial. opcoes: { anoLetivo, modoCompleto, escopo: 'turmas'|'escola', agora }
 * Não altera as entradas: devolve cópias atualizadas, resumo e itens do diff.
 */
function reconciliarAlunos(alunosAtuais, turmasAtuais, registros, opcoes) {
  const opc = Object.assign({ modoCompleto: false, escopo: 'turmas', agora: new Date().toISOString() }, opcoes || {});
  const ano = Number(opc.anoLetivo) || new Date().getFullYear();
  const alunos = clonar(alunosAtuais || []);
  const turmas = clonar(turmasAtuais || []);
  const itens = { novos: [], mudancas: [], reativados: [], desativados: [], avisos: [] };
  const resumo = { inseridos: 0, atualizados_turma: 0, desativados: 0, reativados: 0, turmas_criadas: 0, ignorados: 0 };
  const liberar = {};
  const marcarLiberacao = (turma, mat) => { if (turma) (liberar[turma] = liberar[turma] || []).push(mat); };

  const porMat = {};
  const porNome = {};
  alunos.forEach((a) => {
    porMat[a.matricula] = a;
    (porNome[a.nome_normalizado] = porNome[a.nome_normalizado] || []).push(a);
  });

  const garantirTurma = (nome, serie, turno) => {
    const existente = turmas.find((t) => t.nome_turma === nome && Number(t.ano_letivo) === ano);
    if (existente) {
      if (!existente.ativa) { existente.ativa = true; existente.atualizado_em = opc.agora; }
      return;
    }
    turmas.push({ id_turma: idTurma(nome, ano), nome_turma: nome, serie: serieDaTurma(nome) || serie || '', turno: turno || 'Integral', ano_letivo: ano, ativa: true, atualizado_em: opc.agora });
    resumo.turmas_criadas++;
  };

  const vistos = {};
  const turmasNoArquivo = {};

  (registros || []).forEach((reg) => {
    const mat = normalizarMatricula(reg.matricula);
    const nome = String(reg.nome || '').replace(/\s+/g, ' ').trim();
    const nn = normalizarNome(nome);
    const turma = normalizarTurma(reg.turma);
    if (!nome && !mat) return;
    if (!turma) { itens.avisos.push('Sem turma: ' + (nome || mat)); resumo.ignorados++; return; }

    let a = mat ? porMat[mat] : null;
    if (!a && nn) {
      const cands = (porNome[nn] || []).filter((x) => !mat || !x.matricula || /^SEM-/.test(x.matricula));
      if (cands.length === 1) a = cands[0];
    }
    const chave = a ? a.matricula : (mat || 'nome:' + nn);
    if (vistos[chave]) { itens.avisos.push('Linha repetida ignorada: ' + (nome || mat)); resumo.ignorados++; return; }
    vistos[chave] = true;
    turmasNoArquivo[turma] = true;

    if (a && mat && a.matricula !== mat) { // tinha matrícula provisória
      delete porMat[a.matricula];
      a.matricula = mat;
      porMat[mat] = a;
      vistos[mat] = true;
    }

    if (reg.situacao && SITUACOES_SAIDA.test(reg.situacao)) {
      if (a && a.status === 'Ativo') {
        a.status = /transf|remanej/i.test(reg.situacao) ? 'Transferido' : 'Inativo';
        a.atualizado_em = opc.agora;
        marcarLiberacao(a.turma_atual, a.matricula);
        itens.desativados.push({ matricula: a.matricula, nome: a.nome, turma: a.turma_atual, motivo: 'Situação: ' + reg.situacao });
        resumo.desativados++;
      }
      return;
    }

    garantirTurma(turma, reg.serie, reg.turno);

    if (!a) {
      const novo = {
        matricula: mat || 'SEM-' + nn.replace(/ /g, '').slice(0, 12) + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(),
        nome, nome_normalizado: nn, turma_atual: turma, ano_letivo: ano, status: 'Ativo',
        baixa_visao: false, desempenho: 'Medio', restricoes: [], observacoes: '', historico: [], atualizado_em: opc.agora,
      };
      alunos.push(novo);
      porMat[novo.matricula] = novo;
      vistos[novo.matricula] = true;
      itens.novos.push({ matricula: novo.matricula, nome, turma });
      resumo.inseridos++;
      return;
    }

    const mudouTurma = a.turma_atual !== turma;
    const inativo = a.status !== 'Ativo';
    if (mudouTurma) {
      a.historico = (a.historico || []).concat([{ turma: a.turma_atual, ano_letivo: a.ano_letivo, status: a.status, ate: opc.agora }]);
      if (!inativo) marcarLiberacao(a.turma_atual, a.matricula);
      itens.mudancas.push({ matricula: a.matricula, nome: a.nome, de: a.turma_atual, para: turma });
      resumo.atualizados_turma++;
      a.turma_atual = turma;
    }
    if (inativo) {
      itens.reativados.push({ matricula: a.matricula, nome: a.nome, turma, statusAnterior: a.status });
      resumo.reativados++;
      a.status = 'Ativo';
    }
    if (nn && nn !== a.nome_normalizado) { a.nome = nome; a.nome_normalizado = nn; }
    if (mudouTurma || inativo) { a.ano_letivo = ano; a.atualizado_em = opc.agora; }
  });

  if (opc.modoCompleto) {
    alunos.forEach((a) => {
      if (a.status !== 'Ativo' || vistos[a.matricula]) return;
      if (opc.escopo !== 'escola' && !turmasNoArquivo[a.turma_atual]) return;
      a.status = 'Transferido';
      a.atualizado_em = opc.agora;
      marcarLiberacao(a.turma_atual, a.matricula);
      itens.desativados.push({ matricula: a.matricula, nome: a.nome, turma: a.turma_atual, motivo: 'Ausente na lista oficial' });
      resumo.desativados++;
    });
  }

  return { alunos, turmas, resumo, itens, liberarAssentos: liberar };
}

/** Remove das carteiras os alunos listados por turma. Devolve os espelhos alterados. */
function liberarAssentosEspelhos(espelhos, liberar) {
  const alterados = [];
  (espelhos || []).forEach((e) => {
    const lista = liberar[e.turma];
    if (!lista || !lista.length || (e.regras && e.regras.arquivado)) return;
    const assentos = (e.layout && e.layout.assentos) || {};
    let mudou = false;
    Object.keys(assentos).forEach((k) => {
      if (lista.indexOf(assentos[k]) >= 0) { delete assentos[k]; mudou = true; }
    });
    if (mudou) alterados.push(e);
  });
  return alterados;
}

/** Série do Ensino Médio a partir do nome da turma: "2º B" -> "2ª Série". */
function serieDaTurma(turma) {
  const m = String(turma || '').match(/^\s*([123])\s*[ºª°oa]?/);
  return m ? m[1] + 'ª Série' : '';
}

/** Virada de ano no Ensino Médio: 1º -> 2º, 2º -> 3º, 3º -> Egresso. */
function sugerirDestino(turma) {
  const m = String(turma).match(/^(\d)/);
  if (!m) return '';
  const n = Number(m[1]);
  return n >= 3 ? 'Egresso' : turma.replace(/^(\d)/, String(n + 1));
}

/**
 * Virada de ano letivo. mapa: { "1º A": "2º A", "3º A": "Egresso" }.
 */
function promoverTurmas(alunosAtuais, turmasAtuais, espelhosAtuais, mapa, novoAno, agora) {
  agora = agora || new Date().toISOString();
  const ano = Number(novoAno);
  const alunos = clonar(alunosAtuais || []);
  const turmas = clonar(turmasAtuais || []);
  const espelhos = clonar(espelhosAtuais || []);
  const resumo = { promovidos: 0, egressos: 0, sem_mapeamento: 0, turmas_criadas: 0, espelhos_arquivados: 0 };

  alunos.forEach((a) => {
    if (a.status !== 'Ativo') return;
    const destino = normalizarTurma(mapa[a.turma_atual]);
    if (!destino) { resumo.sem_mapeamento++; return; }
    a.historico = (a.historico || []).concat([{ turma: a.turma_atual, ano_letivo: a.ano_letivo, status: a.status, ate: agora }]);
    a.atualizado_em = agora;
    if (/^egress/i.test(destino)) {
      a.status = 'Egresso';
      resumo.egressos++;
      return;
    }
    a.turma_atual = destino;
    a.ano_letivo = ano;
    resumo.promovidos++;
    if (!turmas.some((t) => t.nome_turma === destino && Number(t.ano_letivo) === ano)) {
      const origem = turmas.find((t) => t.nome_turma === Object.keys(mapa).find((k) => mapa[k] === destino));
      turmas.push({ id_turma: idTurma(destino, ano), nome_turma: destino, serie: serieDaTurma(destino), turno: origem ? origem.turno : 'Integral', ano_letivo: ano, ativa: true, atualizado_em: agora });
      resumo.turmas_criadas++;
    }
  });

  turmas.forEach((t) => {
    if (Number(t.ano_letivo) < ano && t.ativa) { t.ativa = false; t.atualizado_em = agora; }
  });
  espelhos.forEach((e) => {
    if (Number(e.ano_letivo) < ano && !(e.regras && e.regras.arquivado)) {
      e.regras = Object.assign({}, e.regras, { arquivado: true });
      e.atualizado_em = agora;
      resumo.espelhos_arquivados++;
    }
  });
  return { alunos, turmas, espelhos, resumo };
}
