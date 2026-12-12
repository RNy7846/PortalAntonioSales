// Motor de sincronização de alunos e turmas (funções puras, sem DOM).
//
// IMPORTANTE: o mesmo código está copiado em apps-script/Code.gs (seção "MOTOR DE SINCRONIZAÇÃO").
// Ao alterar uma regra aqui, replique lá, para que o modo demonstração e o servidor se comportem igual.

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

export {
  normalizarNome, normalizarMatricula, normalizarTurma, idTurma, idEspelho,
  parseTabela, mapearRegistros, reconciliarAlunos, liberarAssentosEspelhos, serieDaTurma, sugerirDestino, promoverTurmas,
};
