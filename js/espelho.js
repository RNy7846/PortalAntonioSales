// Espelho de Sala, ligado à base oficial de alunos e turmas.
// As carteiras guardam a matrícula: quem sai da turma libera a carteira sozinho,
// e quem chega aparece em "Sem carteira".

import { api, usuarioAtual } from './api.js';
import { podeVerEspelho } from './fluxo-provas.js';
import { CONFIG } from './config.js';
import { esc, hojeIso, toast, carregando, confirmar, classeBotao, aviso } from './ui.js';
import { icone } from './icones.js';
import { carregarScript } from './doc-importer.js';
import { idEspelho } from './sync-engine.js';

const PESO_CONFLITO = 100;
const PESO_TUTORIA = 3;
const PESO_BAIXA_VISAO = 4;
const ITERACOES = 25000;

const VIZINHOS_8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const VIZINHOS_AVANTE = [[-1, -1], [-1, 0], [-1, 1], [0, 1]]; // cada par contado uma vez

const LOUSAS = { topo: 'Acima da grade', base: 'Abaixo da grade', esquerda: 'À esquerda', direita: 'À direita' };
const COR_NIVEL = { Alto: 'bg-emerald-500', Medio: 'bg-amber-400', Baixo: 'bg-rose-400' };
const rotuloCampo = 'block text-xs text-gray-500 mb-1';
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

let raiz;
let base = { turmas: [], alunos: [], espelhos: [] };
let estado = null; // espelho aberto
let avisoSync = '';
let precisaRecarregar = false;
let alterado = false;

function novoEstado(turma) {
  return {
    id: idEspelho(turma.nome_turma, turma.ano_letivo),
    turma: turma.nome_turma,
    anoLetivo: Number(turma.ano_letivo),
    linhas: 5,
    colunas: 6,
    lousa: 'topo',
    regras: { tutoria: true, priorizarBaixaVisao: true },
    bloqueados: [],
    assentos: {}, // "r,c" -> matrícula
  };
}

const chave = (r, c) => `${r},${c}`;
const posicao = (k) => k.split(',').map(Number);
const alunosDaTurma = () => (estado ? base.alunos.filter((a) => a.status === 'Ativo' && a.turma_atual === estado.turma) : []);
const alunoPorMatricula = (m) => base.alunos.find((a) => a.matricula === m);

function todasPosicoes() {
  const lista = [];
  for (let r = 0; r < estado.linhas; r++) for (let c = 0; c < estado.colunas; c++) lista.push(chave(r, c));
  return lista;
}

function distancia(k) {
  const [r, c] = posicao(k);
  const { linhas: R, colunas: C, lousa } = estado;
  switch (lousa) {
    case 'base': return (R - 1 - r) + Math.abs(c - (C - 1) / 2) * 0.01;
    case 'esquerda': return c + Math.abs(r - (R - 1) / 2) * 0.01;
    case 'direita': return (C - 1 - c) + Math.abs(r - (R - 1) / 2) * 0.01;
    default: return r + Math.abs(c - (C - 1) / 2) * 0.01;
  }
}

// O conflito vale se qualquer um dos dois registrou o outro em "restrições de conversa".
function emConflito(a, b) {
  return a.restricoes.includes(b.matricula) || b.restricoes.includes(a.matricula);
}

const lateral = () => estado.lousa === 'esquerda' || estado.lousa === 'direita';
const ehDupla = (dr, dc) => (lateral() ? dc === 0 && dr !== 0 : dr === 0 && dc !== 0);
const mesmoNivelRuim = (a, b) => a.desempenho === b.desempenho && a.desempenho !== 'Medio';

// --- Motor de distribuição ---

function custoTotal(mapa) {
  let custo = 0;
  for (const [k, aluno] of Object.entries(mapa)) {
    const [r, c] = posicao(k);
    if (estado.regras.priorizarBaixaVisao && aluno.baixa_visao) custo += distancia(k) * PESO_BAIXA_VISAO;
    for (const [dr, dc] of VIZINHOS_AVANTE) {
      const outro = mapa[chave(r + dr, c + dc)];
      if (!outro) continue;
      if (emConflito(aluno, outro)) custo += PESO_CONFLITO;
      if (estado.regras.tutoria && ehDupla(dr, dc) && mesmoNivelRuim(aluno, outro)) custo += PESO_TUTORIA;
    }
    if (estado.regras.tutoria && lateral()) {
      const abaixo = mapa[chave(r + 1, c)];
      if (abaixo && mesmoNivelRuim(aluno, abaixo)) custo += PESO_TUTORIA;
    }
  }
  return custo;
}

function custoLocal(k, aluno, mapa) {
  const [r, c] = posicao(k);
  let custo = estado.regras.priorizarBaixaVisao && aluno.baixa_visao ? distancia(k) * PESO_BAIXA_VISAO : distancia(k) * 0.1;
  for (const [dr, dc] of VIZINHOS_8) {
    const outro = mapa[chave(r + dr, c + dc)];
    if (!outro) continue;
    if (emConflito(aluno, outro)) custo += PESO_CONFLITO;
    if (estado.regras.tutoria && ehDupla(dr, dc) && mesmoNivelRuim(aluno, outro)) custo += PESO_TUTORIA;
  }
  return custo;
}

function trocar(mapa, k1, k2) {
  const a = mapa[k1];
  const b = mapa[k2];
  if (b) mapa[k1] = b; else delete mapa[k1];
  if (a) mapa[k2] = a; else delete mapa[k2];
}

function mapaAtual() {
  const mapa = {};
  Object.entries(estado.assentos).forEach(([k, m]) => { const a = alunoPorMatricula(m); if (a) mapa[k] = a; });
  return mapa;
}

function livresOrdenadas() {
  const bloq = new Set(estado.bloqueados);
  return todasPosicoes().filter((k) => !bloq.has(k)).sort((a, b) => distancia(a) - distancia(b) || Math.random() - 0.5);
}

// Coloca alunos (gulosa) nas carteiras livres, respeitando quem já está sentado.
function alocarGuloso(alunos, mapa, livres) {
  const ordem = [...alunos].sort((a, b) => (Number(b.baixa_visao) - Number(a.baixa_visao)) || Math.random() - 0.5);
  for (const aluno of ordem) {
    let melhor = null;
    let melhorCusto = Infinity;
    for (const k of livres) {
      if (mapa[k]) continue;
      const c = custoLocal(k, aluno, mapa);
      if (c < melhorCusto) { melhorCusto = c; melhor = k; }
    }
    if (melhor) mapa[melhor] = aluno;
  }
  return mapa;
}

function distribuirTodos() {
  const alunos = alunosDaTurma();
  const livres = livresOrdenadas();
  if (alunos.length > livres.length) {
    throw new Error(`Há ${alunos.length} alunos para ${livres.length} carteiras disponíveis. Aumente a sala ou desbloqueie carteiras.`);
  }
  const mapa = alocarGuloso(alunos, {}, livres);

  // Refinamento por recozimento simulado (trocas entre carteiras, inclusive vazias)
  let custoAtual = custoTotal(mapa);
  let melhorMapa = { ...mapa };
  let melhorCusto = custoAtual;
  let temperatura = 30;
  for (let i = 0; i < ITERACOES && melhorCusto > 0; i++) {
    const k1 = livres[Math.floor(Math.random() * livres.length)];
    const k2 = livres[Math.floor(Math.random() * livres.length)];
    if (k1 === k2 || (!mapa[k1] && !mapa[k2])) continue;
    trocar(mapa, k1, k2);
    const novo = custoTotal(mapa);
    const delta = novo - custoAtual;
    if (delta <= 0 || Math.random() < Math.exp(-delta / temperatura)) {
      custoAtual = novo;
      if (novo < melhorCusto) { melhorCusto = novo; melhorMapa = { ...mapa }; }
    } else {
      trocar(mapa, k1, k2);
    }
    temperatura = Math.max(0.05, temperatura * 0.9995);
  }
  estado.assentos = Object.fromEntries(Object.entries(melhorMapa).map(([k, a]) => [k, a.matricula]));
}

function alocarSomenteNovos() {
  const sentados = new Set(Object.values(estado.assentos));
  const novos = alunosDaTurma().filter((a) => !sentados.has(a.matricula));
  if (!novos.length) return 0;
  const livres = livresOrdenadas();
  const mapa = alocarGuloso(novos, mapaAtual(), livres);
  estado.assentos = Object.fromEntries(Object.entries(mapa).map(([k, a]) => [k, a.matricula]));
  return novos.filter((a) => Object.values(estado.assentos).includes(a.matricula)).length;
}

// --- Sincronização com a base de alunos ---

/** Libera carteiras de quem não está mais ativo na turma. Devolve os nomes liberados. */
function reconciliarComBase() {
  const ativos = new Set(alunosDaTurma().map((a) => a.matricula));
  const liberados = [];
  Object.entries(estado.assentos).forEach(([k, m]) => {
    if (!ativos.has(m)) {
      liberados.push(alunoPorMatricula(m)?.nome || m);
      delete estado.assentos[k];
    }
  });
  const bloq = new Set(estado.bloqueados);
  Object.keys(estado.assentos).forEach((k) => { if (bloq.has(k)) delete estado.assentos[k]; });
  return liberados;
}

function montarAviso(liberados) {
  const sentados = new Set(Object.values(estado.assentos));
  const novos = alunosDaTurma().filter((a) => !sentados.has(a.matricula));
  const partes = [];
  if (liberados.length) partes.push(`${liberados.length === 1 ? 'Saiu da turma e teve a carteira liberada' : 'Saíram da turma e tiveram a carteira liberada'}: ${liberados.join(', ')}.`);
  if (novos.length && Object.keys(estado.assentos).length) partes.push(`${plural(novos.length, 'aluno novo ainda está', 'alunos novos ainda estão')} sem carteira.`);
  avisoSync = partes.join(' ');
}

// --- Diagnóstico ---

function diagnosticar() {
  const alunos = alunosDaTurma();
  if (!alunos.length) return [{ ok: null, texto: 'Esta turma não tem alunos ativos. Cadastre-os em Alunos e Turmas.' }];
  const itens = [];
  const mapa = mapaAtual();
  const sentados = new Set(Object.values(mapa).map((a) => a.matricula));
  const semCarteira = alunos.filter((a) => !sentados.has(a.matricula));
  itens.push(semCarteira.length
    ? { ok: false, texto: `${plural(semCarteira.length, 'aluno sem carteira', 'alunos sem carteira')}.` }
    : { ok: true, texto: `Todos os ${alunos.length} alunos ativos têm carteira.` });

  const pares = [];
  let totalRestricoes = 0;
  alunos.forEach((a, i) => alunos.slice(i + 1).forEach((b) => { if (emConflito(a, b)) totalRestricoes++; }));
  for (const [k, a] of Object.entries(mapa)) {
    const [r, c] = posicao(k);
    for (const [dr, dc] of VIZINHOS_AVANTE) {
      const b = mapa[chave(r + dr, c + dc)];
      if (b && emConflito(a, b)) pares.push(`${a.nome} e ${b.nome}`);
    }
  }
  if (totalRestricoes) {
    itens.push(pares.length
      ? { ok: false, texto: `Ainda sentam lado a lado, por falta de espaço na sala: ${pares.join('; ')}.` }
      : { ok: true, texto: `${plural(totalRestricoes, 'restrição de conversa respeitada', 'restrições de conversa respeitadas')}, inclusive na diagonal.` });
  }

  const bv = alunos.filter((a) => a.baixa_visao);
  if (bv.length && estado.regras.priorizarBaixaVisao) {
    const dists = livresOrdenadas().map((k) => Math.floor(distancia(k))).sort((a, b) => a - b);
    const limite = dists[Math.min(bv.length, dists.length) - 1] ?? 0;
    const longe = bv.filter((a) => {
      const k = Object.keys(estado.assentos).find((x) => estado.assentos[x] === a.matricula);
      return !k || Math.floor(distancia(k)) > limite;
    });
    itens.push(longe.length
      ? { ok: false, texto: `Baixa visão longe da lousa: ${longe.map((a) => a.nome).join(', ')}.` }
      : { ok: true, texto: `Baixa visão: ${plural(bv.length, 'aluno', 'alunos')} nas fileiras mais próximas da lousa.` });
  }

  if (estado.regras.tutoria) {
    let ruins = 0;
    for (const [k, a] of Object.entries(mapa)) {
      const [r, c] = posicao(k);
      const viz = lateral() ? mapa[chave(r + 1, c)] : mapa[chave(r, c + 1)];
      if (viz && mesmoNivelRuim(a, viz)) ruins++;
    }
    itens.push(ruins
      ? { ok: false, texto: `Tutoria: ${plural(ruins, 'dupla com o mesmo nível', 'duplas com o mesmo nível')} lado a lado (alto com alto ou baixo com baixo).` }
      : { ok: true, texto: 'Tutoria: as duplas misturam níveis de desempenho.' });
  }
  if (estado.bloqueados.length) itens.push({ ok: true, texto: `${plural(estado.bloqueados.length, 'carteira bloqueada ficou vazia', 'carteiras bloqueadas ficaram vazias')}.` });
  return itens;
}

// --- Carga ---

export function iniciarEspelho() {
  raiz = document.getElementById('view-espelho');
  raiz.addEventListener('click', aoClicar);
  raiz.addEventListener('change', aoAlterar);
  raiz.addEventListener('contextmenu', (e) => {
    const cel = e.target.closest('.carteira[data-k]');
    if (!cel) return;
    e.preventDefault();
    alternarBloqueio(cel.dataset.k);
  });
  ligarArraste();
  window.addEventListener('portal:alunos-atualizados', () => { precisaRecarregar = true; });
  carregarBase();
  return {
    aoMostrar: () => {
      if (precisaRecarregar) { precisaRecarregar = false; carregarBase(true); }
    },
  };
}

async function carregarBase(manterAberto = false) {
  carregando(true, 'Carregando turmas e alunos...');
  try {
    const [turmas, alunos, espelhos] = await Promise.all([api.listTurmas(), api.listAlunos(), api.listEspelhos()]);
    base = { turmas, alunos, espelhos };
  } catch (e) {
    toast(e.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
  if (manterAberto && estado) {
    const liberados = reconciliarComBase();
    montarAviso(liberados);
    if (liberados.length) alterado = true;
  } else if (!estado) {
    const primeira = turmasAtivas()[0];
    if (primeira) abrirTurma(primeira.nome_turma, false);
  }
  render();
}

// Coordenação vê todas; o(a) diretor(a) de turma, só as turmas que dirige.
const turmasAtivas = () => base.turmas.filter((t) => t.ativa && podeVerEspelho(usuarioAtual(), [t], t.nome_turma, t.ano_letivo))
  .sort((a, b) => a.nome_turma.localeCompare(b.nome_turma, 'pt-BR', { numeric: true }));

function abrirTurma(nome, renderizar = true) {
  const turma = base.turmas.find((t) => t.nome_turma === nome && t.ativa);
  if (!turma) return;
  const salvo = base.espelhos
    .filter((e) => e.turma === nome && Number(e.ano_letivo) === Number(turma.ano_letivo) && !e.regras?.arquivado)
    .sort((a, b) => String(b.atualizado_em).localeCompare(String(a.atualizado_em)))[0];
  estado = novoEstado(turma);
  if (salvo) {
    Object.assign(estado, {
      id: salvo.id,
      linhas: salvo.linhas,
      colunas: salvo.colunas,
      lousa: salvo.posicao_lousa || 'topo',
      regras: { tutoria: salvo.regras?.tutoria !== false, priorizarBaixaVisao: salvo.regras?.priorizarBaixaVisao !== false },
      bloqueados: [...(salvo.layout?.bloqueados || [])],
      assentos: { ...(salvo.layout?.assentos || {}) },
    });
  }
  const liberados = reconciliarComBase();
  montarAviso(liberados);
  alterado = liberados.length > 0;
  if (renderizar) render();
}

// --- Renderização ---

function render() {
  if (!estado) {
    raiz.innerHTML = `<div class="bg-white border border-gray-200 rounded-lg p-10 text-center text-sm text-gray-500">
      ${usuarioAtual()?.perfil === 'Coordenacao'
        ? 'Nenhuma turma ativa. Cadastre turmas e alunos em <a href="#turmas" class="text-marca-700 hover:underline">Turmas</a>.'
        : 'O Espelho de Sala aparece para o(a) diretor(a) de turma. A Coordenação define quem dirige cada turma.'}</div>`;
    return;
  }
  const n = alunosDaTurma().length;
  raiz.innerHTML = `
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <div class="flex items-center gap-3 mr-auto">
        <h1 class="text-lg font-semibold text-gray-900">Espelho de Sala</h1>
        <select data-campo="turma" aria-label="Turma" class="px-2.5 py-1.5 text-sm font-medium">
          ${turmasAtivas().map((t) => `<option ${t.nome_turma === estado.turma ? 'selected' : ''}>${esc(t.nome_turma)}</option>`).join('')}
        </select>
        <span class="text-sm text-gray-500 tabular">${plural(n, 'aluno', 'alunos')} · ${estado.anoLetivo}</span>
        ${alterado ? '<span class="text-xs text-amber-700">Alterações não salvas</span>' : ''}
      </div>
      <div class="inline-flex items-center rounded-md border border-gray-200 bg-white">
        <button class="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 rounded-l-md" data-es="pdf">${icone('baixar')}PDF</button>
        <select id="es-orientacao" class="!border-0 !border-l !border-gray-200 !rounded-none !rounded-r-md px-2 py-2 text-sm text-gray-600" aria-label="Orientação do PDF" title="O PDF mostra só os nomes, para afixar na sala">
          <option value="l">Paisagem</option><option value="p">Retrato</option></select>
      </div>
      <button class="${classeBotao.secundario}" data-es="distribuir" title="Distribuição automática seguindo as regras da sala">${icone('grade')}Distribuir</button>
      <button class="${classeBotao.primario}" data-es="salvar">${icone('salvar')}Salvar</button>
    </div>

    ${avisoSync ? `<div class="mb-4">${aviso(esc(avisoSync), 'info')}</div>` : ''}

    <div class="grid xl:grid-cols-[1fr_300px] gap-6 items-start">
      <section class="min-w-0 space-y-2">
        <div class="bg-white border border-gray-200 rounded-lg p-4 overflow-x-auto" id="es-quadro"></div>
        <p class="text-xs text-gray-500">Arraste para trocar alunos de lugar. Clique com o botão direito numa carteira, ou no cadeado, para bloqueá-la.</p>
      </section>
      <aside class="space-y-4">
        <div class="bg-white border border-gray-200 rounded-lg" id="es-novos"></div>
        <div class="bg-white border border-gray-200 rounded-lg p-4 space-y-3 text-sm">
          <div class="flex items-center justify-between">
            <h2 class="font-medium text-gray-900">Sala</h2>
            <button class="text-xs text-gray-500 hover:text-gray-900" data-es="limpar-grade">Esvaziar carteiras</button>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <label class="col-span-2"><span class="${rotuloCampo}">Lousa</span><select data-campo="lousa" class="w-full px-2.5 py-1.5">
              ${Object.entries(LOUSAS).map(([v, t]) => `<option value="${v}" ${v === estado.lousa ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
            <label><span class="${rotuloCampo}">Fileiras</span><input type="number" min="1" max="15" data-campo="linhas" value="${estado.linhas}" class="w-full px-2.5 py-1.5 tabular"></label>
            <label><span class="${rotuloCampo}">Colunas</span><input type="number" min="1" max="15" data-campo="colunas" value="${estado.colunas}" class="w-full px-2.5 py-1.5 tabular"></label>
          </div>
          <div class="space-y-1.5 pt-1">
            <label class="flex items-center gap-2 text-gray-700"><input type="checkbox" data-regra="priorizarBaixaVisao" ${estado.regras.priorizarBaixaVisao ? 'checked' : ''}> Baixa visão na frente</label>
            <label class="flex items-center gap-2 text-gray-700"><input type="checkbox" data-regra="tutoria" ${estado.regras.tutoria ? 'checked' : ''}> Misturar níveis nas duplas</label>
          </div>
          <p class="text-xs text-gray-500">Baixa visão, desempenho e restrições vêm do cadastro em <a href="#alunos" class="text-marca-700 hover:underline">Alunos e Turmas</a>.</p>
        </div>
        <div class="bg-white border border-gray-200 rounded-lg p-4" id="es-diagnostico"></div>
      </aside>
    </div>`;
  renderQuadro();
}

function renderQuadro() {
  const bloq = new Set(estado.bloqueados);
  const lousa = `<div class="bg-gray-100 text-gray-500 text-center text-xs tracking-wide rounded-md flex items-center justify-center ${lateral() ? 'px-2 py-6 [writing-mode:vertical-rl]' : 'py-1.5'}">Lousa</div>`;
  let celulas = '';
  for (let r = 0; r < estado.linhas; r++) {
    for (let c = 0; c < estado.colunas; c++) {
      const k = chave(r, c);
      const aluno = alunoPorMatricula(estado.assentos[k]);
      const bloqueada = bloq.has(k);
      celulas += `
        <div data-k="${k}" ${aluno && !bloqueada ? 'draggable="true"' : ''}
          class="carteira group relative border rounded-md px-1.5 py-2 text-center flex flex-col justify-center ${bloqueada ? 'bloqueada border-gray-200' : aluno ? 'bg-white border-gray-300 hover:border-gray-400' : 'bg-white border-dashed border-gray-200'}">
          <button data-es="bloquear" data-k="${k}" class="absolute top-1 right-1 p-0.5 rounded ${bloqueada ? 'text-gray-500' : 'text-gray-300 opacity-0 group-hover:opacity-100 focus:opacity-100'} hover:text-gray-700" title="${bloqueada ? 'Desbloquear' : 'Bloquear'} carteira" aria-label="${bloqueada ? 'Desbloquear' : 'Bloquear'} carteira">${icone('cadeado', 'w-3 h-3')}</button>
          ${bloqueada ? '<span class="text-[11px] text-gray-400">Bloqueada</span>'
            : aluno ? `
              <span class="text-xs font-medium text-gray-900 leading-snug line-clamp-2">${esc(aluno.nome)}</span>
              <span class="flex justify-center items-center gap-1.5 mt-1 text-gray-400">
                <span class="w-1.5 h-1.5 rounded-full ${COR_NIVEL[aluno.desempenho] || 'bg-gray-300'}" title="Desempenho ${esc((CONFIG.ROTULO_NIVEL[aluno.desempenho] || '').toLowerCase())}"></span>
                ${aluno.baixa_visao ? `<span title="Baixa visão">${icone('olho', 'w-3 h-3')}</span>` : ''}
                ${aluno.restricoes.length ? '<span class="text-[10px] leading-none font-medium" title="Tem restrição de conversa">R</span>' : ''}
              </span>`
            : '<span class="text-[11px] text-gray-300">Livre</span>'}
        </div>`;
    }
  }
  const grade = `<div class="grid gap-2 flex-1" style="grid-template-columns:repeat(${estado.colunas},minmax(92px,1fr))">${celulas}</div>`;
  const ordem = estado.lousa === 'topo' || estado.lousa === 'esquerda' ? lousa + grade : grade + lousa;
  raiz.querySelector('#es-quadro').innerHTML = `
    <div class="flex ${lateral() ? 'flex-row' : 'flex-col'} gap-3 min-w-fit">${ordem}</div>
    <p class="mt-4 text-[11px] text-gray-500 flex gap-x-4 gap-y-1 flex-wrap items-center">
      <span class="inline-flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Alto</span>
      <span class="inline-flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>Médio</span>
      <span class="inline-flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-rose-400"></span>Baixo</span>
      <span class="inline-flex items-center gap-1">${icone('olho', 'w-3 h-3')}Baixa visão</span>
      <span><b class="font-medium">R</b> Restrição de conversa</span>
      <span class="text-gray-400">Nada disso aparece no PDF da parede.</span>
    </p>`;
  renderNovos();
  renderDiagnostico();
}

function renderNovos() {
  const sentados = new Set(Object.values(estado.assentos));
  const pendentes = alunosDaTurma().filter((a) => !sentados.has(a.matricula)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const espelhoVazio = !Object.keys(estado.assentos).length;
  raiz.querySelector('#es-novos').innerHTML = `
    <div class="flex items-center justify-between px-4 h-11 border-b border-gray-100">
      <h2 class="text-sm font-medium text-gray-900">${espelhoVazio ? 'Sem carteira' : 'Novos sem carteira'}</h2>
      <span class="text-xs text-gray-500 tabular">${pendentes.length}</span>
    </div>
    <div class="p-3 space-y-2">
      <div class="flex flex-wrap gap-1.5 min-h-[2.25rem] rounded-md p-1.5 ${pendentes.length ? '' : 'items-center justify-center'} border border-dashed border-gray-200" data-zona="fora">
        ${pendentes.map((a) => `<span draggable="true" data-aluno-livre="${esc(a.matricula)}" class="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-gray-50 border border-gray-200 text-gray-800 hover:border-gray-300">${esc(a.nome)}${a.baixa_visao ? `<span class="text-gray-400" title="Baixa visão">${icone('olho', 'w-3 h-3')}</span>` : ''}</span>`).join('')
          || '<span class="text-xs text-gray-400">Todos têm carteira.</span>'}
      </div>
      <p class="text-xs text-gray-500">Arraste um nome para uma carteira livre. Para tirar alguém do lugar, arraste-o para cá.</p>
      ${pendentes.length && !espelhoVazio ? `<button class="${classeBotao.secundario} w-full justify-center !text-xs" data-es="alocar-novos">Colocar nas carteiras livres</button>` : ''}
    </div>`;
}

function renderDiagnostico() {
  const marca = (ok) => (ok === null ? icone('info', 'w-3.5 h-3.5') : ok ? icone('check', 'w-3.5 h-3.5') : icone('alerta', 'w-3.5 h-3.5'));
  const cor = (ok) => (ok === null ? 'text-gray-400' : ok ? 'text-emerald-600' : 'text-amber-600');
  raiz.querySelector('#es-diagnostico').innerHTML = `
    <h2 class="text-sm font-medium text-gray-900 mb-2">Conferência das regras</h2>
    <ul class="space-y-1.5 text-xs">${diagnosticar().map((i) => `<li class="flex gap-2 items-start ${i.ok === false ? 'text-gray-900' : 'text-gray-600'}"><span class="mt-px ${cor(i.ok)}">${marca(i.ok)}</span><span>${esc(i.texto)}</span></li>`).join('')}</ul>`;
}

function marcarAlterado() {
  alterado = true;
  avisoSync = '';
  render();
}

// --- Eventos ---

function ligarArraste() {
  let origem = null;
  raiz.addEventListener('dragstart', (e) => {
    const cel = e.target.closest('.carteira[data-k]');
    const livre = e.target.closest('[data-aluno-livre]');
    if (cel) origem = { tipo: 'assento', k: cel.dataset.k };
    else if (livre) origem = { tipo: 'livre', matricula: livre.dataset.alunoLivre };
    else return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', JSON.stringify(origem));
  });
  raiz.addEventListener('dragover', (e) => {
    if (!origem) return;
    const cel = e.target.closest('.carteira[data-k]');
    const fora = e.target.closest('[data-zona="fora"]');
    if ((cel && !estado.bloqueados.includes(cel.dataset.k)) || fora) {
      e.preventDefault();
      (cel || fora).classList.add('alvo-drop');
    }
  });
  raiz.addEventListener('dragleave', (e) => e.target.closest?.('.carteira, [data-zona]')?.classList.remove('alvo-drop'));
  raiz.addEventListener('drop', (e) => {
    if (!origem) return;
    e.preventDefault();
    const cel = e.target.closest('.carteira[data-k]');
    const fora = e.target.closest('[data-zona="fora"]');
    if (fora && origem.tipo === 'assento') {
      delete estado.assentos[origem.k];
    } else if (cel && !estado.bloqueados.includes(cel.dataset.k)) {
      const destino = cel.dataset.k;
      if (origem.tipo === 'assento') {
        const a = estado.assentos[origem.k];
        const b = estado.assentos[destino];
        if (b) estado.assentos[origem.k] = b; else delete estado.assentos[origem.k];
        estado.assentos[destino] = a;
      } else {
        estado.assentos[destino] = origem.matricula;
      }
    }
    origem = null;
    marcarAlterado();
  });
  raiz.addEventListener('dragend', () => { origem = null; });
}

function alternarBloqueio(k) {
  if (estado.bloqueados.includes(k)) estado.bloqueados = estado.bloqueados.filter((x) => x !== k);
  else {
    estado.bloqueados.push(k);
    delete estado.assentos[k];
  }
  marcarAlterado();
}

async function aoAlterar(e) {
  const t = e.target;
  if (t.dataset.campo === 'turma') {
    if (alterado && !(await confirmar('Este espelho tem alterações não salvas. Trocar de turma mesmo assim?'))) {
      t.value = estado.turma;
      return;
    }
    abrirTurma(t.value);
    return;
  }
  if (t.dataset.campo === 'linhas' || t.dataset.campo === 'colunas') {
    estado[t.dataset.campo] = Math.max(1, Math.min(15, Number(t.value) || 1));
    const validas = new Set(todasPosicoes());
    estado.assentos = Object.fromEntries(Object.entries(estado.assentos).filter(([k]) => validas.has(k)));
    estado.bloqueados = estado.bloqueados.filter((k) => validas.has(k));
    marcarAlterado();
  } else if (t.dataset.campo === 'lousa') {
    estado.lousa = t.value;
    marcarAlterado();
  } else if (t.dataset.regra) {
    estado.regras[t.dataset.regra] = t.checked;
    alterado = true;
    renderDiagnostico();
  }
}

async function aoClicar(e) {
  const btn = e.target.closest('[data-es]');
  if (!btn) return;
  switch (btn.dataset.es) {
    case 'distribuir':
      if (!alunosDaTurma().length) { toast('Esta turma não tem alunos ativos.', 'aviso'); return; }
      if (Object.keys(estado.assentos).length && !(await confirmar('Redistribuir todos os alunos? As posições atuais serão substituídas.'))) return;
      carregando(true, 'Calculando a melhor distribuição...');
      setTimeout(() => {
        try {
          distribuirTodos();
          marcarAlterado();
          toast('Alunos distribuídos. Confira as regras ao lado.', 'ok');
        } catch (err) {
          toast(err.message, 'erro', 7000);
        } finally {
          carregando(false);
        }
      }, 30);
      break;
    case 'alocar-novos': {
      const n = alocarSomenteNovos();
      marcarAlterado();
      toast(n ? `${plural(n, 'aluno colocado', 'alunos colocados')} nas carteiras livres.` : 'Não há carteiras livres suficientes.', n ? 'ok' : 'aviso');
      break;
    }
    case 'limpar-grade':
      if (await confirmar('Tirar todos os alunos das carteiras? Os bloqueios continuam.')) {
        estado.assentos = {};
        marcarAlterado();
      }
      break;
    case 'bloquear': alternarBloqueio(btn.dataset.k); break;
    case 'salvar': await salvar(); break;
    case 'pdf': await exportarPdf(raiz.querySelector('#es-orientacao').value); break;
    default: break;
  }
}

async function salvar() {
  carregando(true, 'Salvando o espelho...');
  try {
    const salvo = await api.saveEspelho({
      id: estado.id,
      turma: estado.turma,
      ano_letivo: estado.anoLetivo,
      linhas: estado.linhas,
      colunas: estado.colunas,
      posicao_lousa: estado.lousa,
      layout: { bloqueados: estado.bloqueados, assentos: estado.assentos },
      regras: estado.regras,
    });
    const i = base.espelhos.findIndex((x) => x.id === salvo.id);
    if (i >= 0) base.espelhos[i] = salvo; else base.espelhos.push(salvo);
    alterado = false;
    avisoSync = '';
    render();
    toast('Espelho salvo.', 'ok');
  } catch (err) {
    toast(err.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
}

// --- PDF para a parede (sem rótulos sensíveis) ---

async function exportarPdf(orientacao = 'l') {
  if (!Object.keys(estado.assentos).length) { toast('Distribua os alunos antes de exportar.', 'aviso'); return; }
  carregando(true, 'Gerando o PDF...');
  try {
    if (!window.jspdf) await carregarScript(CONFIG.BIBLIOTECAS.jspdf);
    const doc = new window.jspdf.jsPDF({ orientation: orientacao, unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const m = 12;
    const { linhas: R, colunas: C, lousa } = estado;
    const bloq = new Set(estado.bloqueados);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(`Espelho de Sala · ${estado.turma} · ${CONFIG.ESCOLA.nome}`, m, m + 4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const [a, mes, d] = hojeIso().split('-');
    doc.text(`${CONFIG.ESCOLA.nomeCompleto} · Ano letivo ${estado.anoLetivo} · Atualizado em ${d}/${mes}/${a}`, m, m + 10);

    const topo = m + 16;
    const espessura = 10;
    const vao = 4;
    let area = { x: m, y: topo, w: W - 2 * m, h: H - topo - m };
    let barra;
    if (lousa === 'topo') {
      barra = { x: m, y: topo, w: area.w, h: espessura };
      area = { ...area, y: topo + espessura + vao, h: area.h - espessura - vao };
    } else if (lousa === 'base') {
      barra = { x: m, y: H - m - espessura, w: area.w, h: espessura };
      area = { ...area, h: area.h - espessura - vao };
    } else if (lousa === 'esquerda') {
      barra = { x: m, y: topo, w: espessura, h: area.h };
      area = { ...area, x: m + espessura + vao, w: area.w - espessura - vao };
    } else {
      barra = { x: W - m - espessura, y: topo, w: espessura, h: area.h };
      area = { ...area, w: area.w - espessura - vao };
    }

    doc.setFillColor(55, 65, 81);
    doc.rect(barra.x, barra.y, barra.w, barra.h, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    if (lousa === 'topo' || lousa === 'base') {
      doc.text('LOUSA', barra.x + barra.w / 2, barra.y + barra.h / 2 + 1.5, { align: 'center' });
    } else {
      doc.text('LOUSA', barra.x + barra.w / 2 + 1.5, barra.y + barra.h / 2 + 6, { angle: 90 });
    }
    doc.setTextColor(0, 0, 0);

    const g = 2;
    const cw = (area.w - g * (C - 1)) / C;
    const ch = Math.min((area.h - g * (R - 1)) / R, 32);
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const k = chave(r, c);
        const x = area.x + c * (cw + g);
        const y = area.y + r * (ch + g);
        if (bloq.has(k)) {
          doc.setFillColor(243, 244, 246);
          doc.rect(x, y, cw, ch, 'F');
          continue;
        }
        doc.setDrawColor(156, 163, 175);
        doc.rect(x, y, cw, ch);
        const aluno = alunoPorMatricula(estado.assentos[k]);
        if (!aluno) continue;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(cw < 30 ? 7.5 : 9);
        const linhasNome = doc.splitTextToSize(aluno.nome, cw - 3).slice(0, 2);
        const baseY = y + ch / 2 - (linhasNome.length - 1) * 1.8 + 1;
        linhasNome.forEach((l, i) => doc.text(l, x + cw / 2, baseY + i * 3.6, { align: 'center' }));
      }
    }
    doc.save(`Espelho_${estado.turma.replace(/[^\p{L}\p{N}]+/gu, '_')}_${hojeIso()}.pdf`);
    toast('PDF gerado.', 'ok');
  } catch (err) {
    toast(`Não foi possível gerar o PDF: ${err.message}`, 'erro', 7000);
  } finally {
    carregando(false);
  }
}
