// Provas: montagem pelo professor, fila do PCA por área (com Caderno da Área),
// recebimento e aprovação pela Coordenação, histórico de tramitação e PDFs.

import { api, usuarioAtual } from './api.js';
import { CONFIG } from './config.js';
import {
  esc, toast, carregando, confirmar, abrirModal, fecharModal, classeBotao, baixarBase64, etiqueta, aviso,
  formatarDataHora, hojeIso,
} from './ui.js';
import { icone } from './icones.js';
import { carregarScript } from './doc-importer.js';
import { tomDificuldade } from './questoes.js';
import {
  ETAPAS_PROVA, ACOES_FLUXO, indiceCadernos, comQuemEsta, podeEditarProva, podeExcluirProva,
  situacaoMatriz, SITUACOES_MATRIZ, listaDisciplinas, alternativasNaProva, podeCorrigirProva, STATUS_CORRECAO,
} from './fluxo-provas.js';
import { imgQuestao, imagensDasQuestoes } from './imagens.js';

const estado = {
  provas: [], questoes: [], turmas: [], aba: '', filtroArea: '', filtroSerie: '', bimestre: '',
  selecao: new Set(), edicao: null, busca: { texto: '', disciplina: '', serie: '', descritor: '', dificuldade: '' },
};
let raiz;

const TOM_STATUS = {
  'Rascunho': 'neutro', 'Aguardando PCA': 'azul', 'Ajustes solicitados': 'aviso',
  'Aguardando Coordenação': 'marca', 'Aprovada para impressão': 'ok', 'Impressa': 'contorno',
};
const TOM_MATRIZ = ['neutro', 'azul', 'marca', 'ok', 'contorno'];
const ROTULO_ACAO = {
  enviar_pca: 'Enviou ao PCA', devolver_professor: 'Devolveu ao professor', enviar_coordenacao: 'Enviou à Coordenação',
  devolver_pca: 'Devolveu ao PCA', aprovar: 'Aprovou para impressão', marcar_impressa: 'Marcou como impressa',
  consolidar: 'Montou o caderno da área', desfazer_caderno: 'Desfez o caderno',
};

const eu = () => usuarioAtual();
const opcoes = (lista, sel = '', vazio = null) => (vazio !== null ? `<option value="">${esc(vazio)}</option>` : '')
  + lista.map((v) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const dataCurta = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso || '') ? iso.slice(0, 10).split('-').reverse().join('/') : iso || '');
const botaoPequeno = `${classeBotao.pequeno} !py-1`;
const botaoPrimarioPequeno = `${classeBotao.primario} !py-1 !px-2.5 !text-xs`;
const ehPcaDa = (p) => (eu().perfil === 'PCA' && eu().area === p.area) || eu().perfil === 'Coordenacao';

function rotuloComQuem(p) {
  const papel = comQuemEsta(p);
  if (papel === 'Professor') return p.autor_id === eu().id ? 'Com você' : `Com ${p.autor_nome}`;
  if (papel === 'PCA') return eu().perfil === 'PCA' && eu().area === p.area ? 'Com você (PCA)' : `Com o PCA de ${p.area}`;
  if (papel === 'Coordenacao') return eu().perfil === 'Coordenacao' ? 'Com a Coordenação (você)' : 'Com a Coordenação';
  return 'Concluída';
}

const mapaQuestoes = () => Object.fromEntries(estado.questoes.map((q) => [q.id, q]));
const cadernos = () => indiceCadernos(estado.provas);

// --- Inicialização e carga ---

export function iniciarProvas() {
  raiz = document.getElementById('view-provas');
  raiz.addEventListener('click', aoClicar);
  raiz.addEventListener('change', aoAlterar);
  raiz.addEventListener('input', aoDigitar);
  carregar();
  return { aoMostrar: () => { if (!estado.edicao) carregar(); } };
}

async function carregar() {
  carregando(true, 'Carregando provas...');
  try {
    const [provas, questoes, turmas] = await Promise.all([api.listProvas(), api.listQuestoes(), api.listTurmas()]);
    estado.provas = provas;
    estado.questoes = questoes;
    estado.turmas = turmas.filter((t) => t.ativa);
    window.dispatchEvent(new CustomEvent('portal:provas-atualizadas', { detail: provas }));
  } catch (e) {
    toast(e.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
  if (!estado.bimestre) estado.bimestre = bimestreAtual();
  if (!estado.aba || !abas().some((a) => a.id === estado.aba)) estado.aba = abaPadrao();
  estado.selecao.clear();
  if (estado.edicao) renderEditor(); else render();
}

// Bimestre corrente pelo calendário da escola (automático, pela data de hoje).
const bimestreAtual = () => CONFIG.ESCOLA.bimestreAtual || CONFIG.BIMESTRES[0];

// --- Abas por perfil ---

function abas() {
  const u = eu();
  const absorvida = cadernos();
  const visiveis = estado.provas.filter((p) => !absorvida[p.id]);
  const daArea = visiveis.filter((p) => p.area === u.area);
  if (u.perfil === 'Professor') {
    const minhas = estado.provas.filter((p) => p.autor_id === u.id);
    return [
      { id: 'devolvidas', rotulo: 'Devolvidas para ajuste', destaque: true, lista: minhas.filter((p) => !absorvida[p.id] && p.status === 'Ajustes solicitados') },
      { id: 'minhas', rotulo: 'Em elaboração e enviadas', lista: minhas.filter((p) => absorvida[p.id] || p.status !== 'Ajustes solicitados'), linhaDoTempo: true },
    ];
  }
  if (u.perfil === 'PCA') {
    return [
      { id: 'recebidas', rotulo: 'Recebidas para revisão', destaque: true, agrupar: true, consolidar: true,
        lista: daArea.filter((p) => p.status === 'Aguardando PCA') },
      { id: 'devolvidas', rotulo: 'Devolvidas pela Coordenação', destaque: true,
        lista: daArea.filter((p) => p.status === 'Ajustes solicitados' && comQuemEsta(p) === 'PCA') },
      { id: 'enviadas', rotulo: 'Enviadas à Coordenação', agrupar: true,
        lista: daArea.filter((p) => ['Aguardando Coordenação', 'Aprovada para impressão', 'Impressa'].includes(p.status)) },
      { id: 'minhas', rotulo: 'Minhas provas', linhaDoTempo: true,
        lista: estado.provas.filter((p) => p.autor_id === u.id && p.tipo_caderno !== 'Area_Consolidada') },
    ];
  }
  const filtrar = (l) => l.filter((p) => (!estado.filtroArea || p.area === estado.filtroArea) && (!estado.filtroSerie || p.serie === estado.filtroSerie));
  return [
    { id: 'recebidas', rotulo: 'Recebidas dos PCAs', destaque: true, agrupar: true, matriz: true, filtros: true,
      lista: filtrar(visiveis.filter((p) => p.status === 'Aguardando Coordenação')) },
    { id: 'aprovadas', rotulo: 'Aprovadas e impressas', agrupar: true, filtros: true,
      lista: filtrar(visiveis.filter((p) => ['Aprovada para impressão', 'Impressa'].includes(p.status))) },
    { id: 'todas', rotulo: 'Todas as provas', agrupar: true, filtros: true, lista: filtrar(visiveis) },
  ];
}

function abaPadrao() {
  const lista = abas();
  if (eu().perfil === 'Professor') return lista[0].lista.length ? 'devolvidas' : 'minhas';
  return lista[0].id;
}

// --- Tela principal ---

function subtitulo() {
  const u = eu();
  if (u.perfil === 'Professor') return `${u.disciplina || u.area} · as provas seguem para o PCA de ${u.area}`;
  if (u.perfil === 'PCA') return `Fila da área de ${u.area}`;
  return 'Todas as áreas do conhecimento';
}

function render() {
  const lista = abas();
  const aba = lista.find((a) => a.id === estado.aba) || lista[0];
  raiz.innerHTML = `
    <div class="flex flex-wrap items-end gap-3 mb-4">
      <div class="mr-auto">
        <h1 class="text-lg font-semibold text-gray-900">Provas</h1>
        <p class="text-sm text-gray-500">${esc(subtitulo())}</p>
      </div>
      <button class="${classeBotao.discreto}" data-pv="recarregar" title="Recarregar">${icone('atualizar')}</button>
      <button class="${classeBotao.primario}" data-pv="nova">${icone('mais')}Nova prova</button>
    </div>
    <nav class="flex gap-5 border-b border-gray-200 mb-4 overflow-x-auto" aria-label="Caixas de provas">
      ${lista.map((a) => {
        const ativo = a.id === aba.id;
        const n = a.lista.length;
        return `<button data-pv="aba" data-aba="${a.id}" class="pb-2 -mb-px border-b-2 text-sm whitespace-nowrap ${ativo ? 'border-marca-600 text-gray-900 font-medium' : 'border-transparent text-gray-500 hover:text-gray-900'}">
          ${esc(a.rotulo)}${n ? ` <span class="ml-1 tabular text-xs ${a.destaque ? 'px-1.5 py-0.5 rounded bg-amber-50 text-amber-800' : 'text-gray-400'}">${n}</span>` : ''}</button>`;
      }).join('')}
    </nav>
    ${aba.matriz ? renderMatriz() : ''}
    ${aba.filtros ? renderFiltrosCoordenacao() : ''}
    ${aba.consolidar ? '<div id="pv-selecao"></div>' : ''}
    <div id="pv-lista">${renderLista(aba)}</div>`;
  if (aba.consolidar) renderBarraSelecao();
}

function renderLista(aba) {
  if (!aba.lista.length) {
    const vazio = {
      devolvidas: 'Nenhuma prova devolvida. Quando houver ajuste pedido, ela aparece aqui com o motivo.',
      minhas: 'Você ainda não montou provas. Use "Nova prova" para começar.',
      recebidas: eu().perfil === 'PCA' ? 'Nenhuma prova aguardando a sua revisão.' : 'Nenhuma prova aguardando a Coordenação.',
      enviadas: 'Nada enviado à Coordenação ainda.',
      aprovadas: 'Nenhuma prova aprovada.',
      todas: 'Nenhuma prova com esses filtros.',
    }[aba.id];
    return `<div class="bg-white border border-gray-200 rounded-lg p-8 text-center text-sm text-gray-500">${vazio}</div>`;
  }
  const ordenada = [...aba.lista].sort((a, b) => String(b.atualizado_em).localeCompare(String(a.atualizado_em)));
  if (!aba.agrupar) return `<ul class="bg-white border border-gray-200 rounded-lg divide-y divide-gray-100">${ordenada.map((p) => linhaProva(p, aba)).join('')}</ul>`;
  const grupos = {};
  ordenada.forEach((p) => { (grupos[`${p.serie} · ${p.bimestre}`] ||= []).push(p); });
  return Object.keys(grupos).sort().map((g) => `
    <h2 class="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1.5 mt-4 first:mt-0">${esc(g)}</h2>
    <ul class="bg-white border border-gray-200 rounded-lg divide-y divide-gray-100">${grupos[g].map((p) => linhaProva(p, aba)).join('')}</ul>`).join('');
}

function linhaProva(p, aba) {
  const caderno = cadernos()[p.id];
  const visivel = caderno || p;
  const eCaderno = p.tipo_caderno === 'Area_Consolidada';
  const selecionavel = aba.consolidar && !eCaderno && p.status === 'Aguardando PCA';
  const meta = [p.disciplinas.join(', '), p.serie, p.turmas.join(', '), p.bimestre, plural(p.questoes_ids.length, 'questão', 'questões'),
    p.data_aplicacao ? `aplicação ${dataCurta(p.data_aplicacao)}` : ''].filter(Boolean).map(esc).join(' · ');
  const mostrarMotivo = p.status === 'Ajustes solicitados' && p.observacao_revisao;
  return `
    <li class="px-4 py-3 flex gap-3 items-start" data-id="${esc(p.id)}">
      ${selecionavel ? `<input type="checkbox" class="mt-1" data-pv="selecionar" aria-label="Selecionar para o caderno" ${estado.selecao.has(p.id) ? 'checked' : ''}>` : ''}
      <div class="flex-1 min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <button data-pv="ver" class="font-medium text-gray-900 hover:underline text-left">${esc(p.titulo || 'Prova sem título')}</button>
          ${etiqueta(visivel.status === 'Aprovada para impressão' ? 'Aprovada' : visivel.status, TOM_STATUS[visivel.status])}
          ${eCaderno ? `<span class="inline-flex items-center gap-1 text-xs text-gray-500">${icone('camadas', 'w-3.5 h-3.5')}Caderno da área</span>` : ''}
        </div>
        <p class="text-xs text-gray-500 mt-1 tabular">${meta}</p>
        <p class="text-xs text-gray-500 mt-0.5">${esc(eCaderno ? `Montado por ${p.autor_nome}` : p.autor_nome)} · ${esc(caderno ? `No ${caderno.titulo}` : rotuloComQuem(p))} · atualizada ${esc(formatarDataHora(p.atualizado_em))}</p>
        ${mostrarMotivo ? `<div class="mt-2">${aviso(`<span class="font-medium">Motivo da devolução:</span> ${esc(p.observacao_revisao)}`, 'aviso')}</div>` : ''}
        ${aba.linhaDoTempo ? linhaDoTempo(visivel) : ''}
      </div>
      <div class="flex flex-wrap justify-end gap-1.5 shrink-0 max-w-[50%]">${acoesDaProva(p).join('')}</div>
    </li>`;
}

function linhaDoTempo(p) {
  const devolvida = p.status === 'Ajustes solicitados';
  const papel = comQuemEsta(p);
  // Prova devolvida volta visualmente à etapa de quem precisa ajustar
  const atual = devolvida ? (papel === 'PCA' ? 1 : 0) : ETAPAS_PROVA.indexOf(p.status);
  const rotulos = ['Rascunho', 'PCA', 'Coordenação', 'Aprovada', 'Impressa'];
  return `<div class="flex mt-3 max-w-xl" aria-label="Linha do tempo">${rotulos.map((r, i) => `
    <span class="etapa ${i < atual || (i === atual && p.status === 'Impressa') ? 'feita' : ''} ${i === atual ? 'atual' : ''}">${r}${i === atual && devolvida ? ' (ajuste)' : ''}</span>`).join('')}</div>`;
}

function acoesDaProva(p, noModal = false) {
  const u = eu();
  const b = [];
  if (cadernos()[p.id]) return [`<button class="${botaoPequeno}" data-pv="ver">Ver</button>`];
  const papel = comQuemEsta(p);
  const editavel = podeEditarProva(u, p, estado.provas);
  // Na lista da Coordenação, editar fica dentro de "Conferir" para não poluir a linha
  if (editavel && (papel !== 'Coordenacao' || noModal)) b.push(`<button class="${botaoPequeno}" data-pv="editar">${icone('editar', 'w-3.5 h-3.5')}${papel === 'PCA' ? 'Revisar' : 'Editar'}</button>`);
  if (papel === 'Professor' && p.autor_id === u.id) {
    b.push(`<button class="${botaoPrimarioPequeno}" data-pv="mover" data-acao="enviar_pca">${icone('enviar', 'w-3.5 h-3.5')}Enviar para o PCA</button>`);
  }
  if (papel === 'PCA' && ehPcaDa(p)) {
    if (p.status === 'Aguardando PCA' && p.tipo_caderno !== 'Area_Consolidada') {
      b.push(`<button class="${botaoPequeno}" data-pv="mover" data-acao="devolver_professor">${icone('devolver', 'w-3.5 h-3.5')}Devolver ao professor</button>`);
    }
    if (p.tipo_caderno === 'Area_Consolidada') b.push(`<button class="${botaoPequeno}" data-pv="desfazer">Desfazer caderno</button>`);
    b.push(`<button class="${botaoPrimarioPequeno}" data-pv="mover" data-acao="enviar_coordenacao">${icone('enviar', 'w-3.5 h-3.5')}Enviar para a Coordenação</button>`);
  }
  if (u.perfil === 'Coordenacao') {
    if (p.status === 'Aguardando Coordenação') {
      b.push(`<button class="${botaoPequeno}" data-pv="ver">Conferir</button>`);
      b.push(`<button class="${botaoPequeno}" data-pv="mover" data-acao="devolver_pca">${icone('devolver', 'w-3.5 h-3.5')}Devolver ao PCA</button>`);
      b.push(`<button class="${botaoPrimarioPequeno}" data-pv="aprovar">${icone('check', 'w-3.5 h-3.5')}Aprovar e gerar PDF oficial</button>`);
    }
    if (p.status === 'Aprovada para impressão') {
      b.push(`<button class="${botaoPequeno}" data-pv="oficial">${icone('documento', 'w-3.5 h-3.5')}PDF oficial</button>`);
      b.push(`<button class="${botaoPrimarioPequeno}" data-pv="mover" data-acao="marcar_impressa">${icone('impressora', 'w-3.5 h-3.5')}Marcar como impressa</button>`);
    }
    if (p.status === 'Impressa') b.push(`<button class="${botaoPequeno}" data-pv="oficial">${icone('documento', 'w-3.5 h-3.5')}PDF oficial</button>`);
  }
  if (podeExcluirProva(u, p)) b.push(`<button class="${botaoPequeno} hover:!text-rose-700" data-pv="excluir" title="Excluir rascunho" aria-label="Excluir rascunho">${icone('lixeira', 'w-3.5 h-3.5')}</button>`);
  if (!b.length) b.push(`<button class="${botaoPequeno}" data-pv="ver">Ver</button>`);
  return b;
}

// --- Coordenação: matriz Série x Área e filtros ---

function renderMatriz() {
  const ano = CONFIG.ESCOLA.anoLetivo;
  return `
    <section class="bg-white border border-gray-200 rounded-lg mb-4 overflow-x-auto">
      <div class="flex items-center justify-between px-4 h-11 border-b border-gray-100">
        <h2 class="text-sm font-medium text-gray-900">Acompanhamento por série e área</h2>
        <select data-pv="bimestre" aria-label="Bimestre" class="px-2 py-1 text-xs">${opcoes(CONFIG.BIMESTRES, estado.bimestre)}</select>
      </div>
      <table class="w-full text-sm">
        <thead><tr class="text-xs text-gray-500"><th class="text-left font-normal px-4 py-2 w-28">Série</th>
          ${CONFIG.AREAS_PRINCIPAIS.map((a) => `<th class="text-left font-normal px-3 py-2">${esc(a)}</th>`).join('')}</tr></thead>
        <tbody>${CONFIG.SERIES.map((s) => `
          <tr class="border-t border-gray-100"><td class="px-4 py-2 text-gray-700">${esc(s)}</td>
            ${CONFIG.AREAS_PRINCIPAIS.map((a) => {
              const c = situacaoMatriz(estado.provas, s, a, estado.bimestre, ano);
              return `<td class="px-3 py-2"><button data-pv="celula" data-area="${esc(a)}" data-serie="${esc(s)}" class="inline-flex items-center gap-1.5 hover:opacity-80" title="${esc(c.total ? plural(c.total, 'prova', 'provas') : 'Nenhuma prova')}">
                ${etiqueta(c.rotulo, TOM_MATRIZ[c.nivel])}${c.total > 1 ? `<span class="text-xs text-gray-400 tabular">${c.total}</span>` : ''}</button></td>`;
            }).join('')}</tr>`).join('')}</tbody>
      </table>
      <p class="px-4 py-2 border-t border-gray-100 text-xs text-gray-500">Cada célula mostra a etapa da prova mais atrasada da área. Etapas: ${SITUACOES_MATRIZ.join(', ')}.</p>
    </section>`;
}

function renderFiltrosCoordenacao() {
  return `
    <div class="flex flex-wrap items-center gap-2 mb-3 text-sm">
      <select data-pv="filtro-area" aria-label="Área" class="px-2.5 py-1.5 w-[190px] ${estado.filtroArea ? '' : 'text-gray-500'}">${opcoes(Object.keys(CONFIG.AREAS), estado.filtroArea, 'Todas as áreas')}</select>
      <select data-pv="filtro-serie" aria-label="Série" class="px-2.5 py-1.5 w-[140px] ${estado.filtroSerie ? '' : 'text-gray-500'}">${opcoes(CONFIG.SERIES, estado.filtroSerie, 'Todas as séries')}</select>
      ${estado.filtroArea || estado.filtroSerie ? '<button class="text-gray-500 hover:text-gray-900 px-1" data-pv="limpar-filtros">Limpar</button>' : ''}
    </div>`;
}

// --- PCA: seleção para o Caderno da Área ---

function renderBarraSelecao() {
  const alvo = raiz.querySelector('#pv-selecao');
  if (!alvo) return;
  const sel = [...estado.selecao].map((id) => estado.provas.find((p) => p.id === id)).filter(Boolean);
  const mesmoBloco = sel.every((p) => p.serie === sel[0]?.serie && p.bimestre === sel[0]?.bimestre);
  alvo.innerHTML = `
    <div class="flex flex-wrap items-center gap-3 mb-3 text-sm text-gray-600">
      <span>${sel.length ? `${plural(sel.length, 'prova selecionada', 'provas selecionadas')}` : 'Marque duas ou mais provas da mesma série e bimestre para montar o Caderno da Área.'}</span>
      ${sel.length && !mesmoBloco ? '<span class="text-amber-700">As provas precisam ser da mesma série e bimestre.</span>' : ''}
      <button class="${classeBotao.secundario} !py-1.5 ml-auto" data-pv="consolidar" ${sel.length >= 2 && mesmoBloco ? '' : 'disabled'}>${icone('camadas')}Consolidar em Caderno da Área</button>
    </div>`;
}

// --- Eventos ---

function provaDoEvento(el) {
  const id = el.closest('[data-id]')?.dataset.id;
  return estado.provas.find((p) => p.id === id);
}

async function aoClicar(e) {
  const btn = e.target.closest('[data-pv]');
  if (!btn) return;
  const acao = btn.dataset.pv;
  const p = provaDoEvento(btn);
  switch (acao) {
    case 'recarregar': carregar(); break;
    case 'aba': estado.aba = btn.dataset.aba; estado.selecao.clear(); render(); break;
    case 'nova': abrirEditor(null); break;
    case 'editar': abrirEditor(p); break;
    case 'ver': verProva(p); break;
    case 'mover': await mover(p, btn.dataset.acao); break;
    case 'aprovar': await aprovarEGerar(p); break;
    case 'oficial': escolherOpcoesOficial(p); break;
    case 'excluir': await excluir(p); break;
    case 'desfazer': await desfazer(p); break;
    case 'consolidar': abrirConsolidacao(); break;
    case 'celula':
      estado.filtroArea = btn.dataset.area;
      estado.filtroSerie = btn.dataset.serie;
      estado.aba = 'todas';
      render();
      break;
    case 'limpar-filtros': estado.filtroArea = ''; estado.filtroSerie = ''; render(); break;
    default: if (estado.edicao) await aoClicarEditor(acao, btn);
  }
}

function aoAlterar(e) {
  const alvo = e.target;
  const acao = alvo.dataset.pv;
  if (acao === 'selecionar') {
    const id = provaDoEvento(alvo).id;
    if (alvo.checked) estado.selecao.add(id); else estado.selecao.delete(id);
    renderBarraSelecao();
  } else if (acao === 'bimestre') {
    estado.bimestre = alvo.value; render();
  } else if (acao === 'filtro-area') {
    estado.filtroArea = alvo.value; render();
  } else if (acao === 'filtro-serie') {
    estado.filtroSerie = alvo.value; render();
  } else if (estado.edicao) {
    aoEditarCampo(alvo, true);
  }
}

function aoDigitar(e) {
  if (estado.edicao) aoEditarCampo(e.target, false);
}

// --- Movimentações ---

async function recarregarProvas() {
  estado.provas = await api.listProvas();
  window.dispatchEvent(new CustomEvent('portal:provas-atualizadas', { detail: estado.provas }));
}

async function mover(p, acao, comentarioPronto = null) {
  const regra = ACOES_FLUXO[acao];
  let comentario = comentarioPronto || '';
  if (regra.comentario && !comentarioPronto) { pedirMotivo(p, acao); return false; }
  if (!regra.comentario) {
    const textos = {
      enviar_pca: `Enviar "${p.titulo}" para o PCA de ${p.area}? Depois do envio, a prova só volta para edição se for devolvida.`,
      enviar_coordenacao: `Enviar "${p.titulo}" para a Coordenação?`,
      aprovar: `Aprovar "${p.titulo}" para impressão?`,
      marcar_impressa: `Marcar "${p.titulo}" como impressa? Ela sai da fila de impressão.`,
    };
    if (!(await confirmar(textos[acao]))) return false;
  }
  carregando(true, 'Atualizando a prova...');
  try {
    await api.moverProva(p.id, acao, comentario);
    toast(`${p.titulo}: ${regra.rotulo.charAt(0).toLowerCase()}${regra.rotulo.slice(1)}.`, 'ok');
    await recarregarProvas();
    fecharModal();
    estado.edicao = null;
    render();
    return true;
  } catch (err) {
    toast(err.message, 'erro', 7000);
    return false;
  } finally {
    carregando(false);
  }
}

function pedirMotivo(p, acao) {
  const para = acao === 'devolver_pca' ? `ao PCA de ${p.area}` : `para ${p.autor_nome}`;
  const corpo = abrirModal({
    titulo: acao === 'devolver_pca' ? 'Devolver ao PCA' : 'Devolver ao professor',
    largura: 'max-w-lg',
    corpo: `
      <p class="text-sm text-gray-600 mb-3">"${esc(p.titulo)}" volta ${esc(para)} com o status <span class="text-gray-900">Ajustes solicitados</span>. O motivo fica no histórico da prova.</p>
      <label class="block text-sm"><span class="block text-gray-700 font-medium mb-1.5">O que precisa ser ajustado</span>
        <textarea id="motivo" rows="4" class="w-full px-3 py-2" placeholder="Ex.: a questão 3 está com o gabarito trocado; substitua a questão 5 por uma de leitura."></textarea></label>`,
    acoes: `<button class="${classeBotao.secundario}" data-fechar-modal>Cancelar</button>
            <button class="${classeBotao.primario}" id="btn-devolver">${icone('devolver')}Devolver</button>`,
  });
  const rodape = document.querySelector('#modal-root [data-acoes]');
  rodape.querySelector('[data-fechar-modal]').addEventListener('click', fecharModal);
  corpo.querySelector('#motivo').focus();
  rodape.querySelector('#btn-devolver').addEventListener('click', () => {
    const texto = corpo.querySelector('#motivo').value.trim();
    if (texto.length < 5) { toast('Escreva o motivo da devolução.', 'aviso'); return; }
    mover(p, acao, texto);
  });
}

async function excluir(p) {
  if (!(await confirmar(`Excluir o rascunho "${p.titulo}"? As questões continuam no banco.`))) return;
  carregando(true, 'Excluindo...');
  try {
    await api.deleteProva(p.id);
    toast('Rascunho excluído.', 'ok');
    await recarregarProvas();
    render();
  } catch (err) {
    toast(err.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
}

async function desfazer(p) {
  if (!(await confirmar(`Desfazer "${p.titulo}"? As provas das disciplinas voltam separadas para a sua fila.`))) return;
  carregando(true, 'Desfazendo o caderno...');
  try {
    await api.desfazerCaderno(p.id);
    toast('Caderno desfeito.', 'ok');
    await recarregarProvas();
    render();
  } catch (err) {
    toast(err.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
}

function abrirConsolidacao() {
  // Ordem do catálogo da área (ex.: Física, Química, Biologia)
  const ordem = (p) => (CONFIG.AREAS[p.area] || []).indexOf(p.disciplinas[0]);
  const sel = [...estado.selecao].map((id) => estado.provas.find((p) => p.id === id)).filter(Boolean).sort((a, b) => ordem(a) - ordem(b));
  if (sel.length < 2) return;
  const base = sel[0];
  const disciplinas = [...new Set(sel.flatMap((p) => p.disciplinas))];
  const total = sel.reduce((n, p) => n + p.questoes_ids.length, 0);
  const corpo = abrirModal({
    titulo: 'Consolidar em Caderno da Área',
    largura: 'max-w-lg',
    corpo: `
      <div class="space-y-4 text-sm">
        <p class="text-gray-600">${esc(disciplinas.join(', '))} · ${esc(base.serie)} · ${esc(base.bimestre)} · ${plural(total, 'questão', 'questões')} com numeração contínua.</p>
        <ul class="border border-gray-200 rounded-md divide-y divide-gray-100">${sel.map((p) => `
          <li class="px-3 py-2 flex justify-between gap-2"><span>${esc(p.disciplinas.join(', '))} · ${esc(p.autor_nome)}</span><span class="text-gray-500 tabular">${plural(p.questoes_ids.length, 'questão', 'questões')}</span></li>`).join('')}</ul>
        <label class="block"><span class="block text-gray-700 font-medium mb-1.5">Título do caderno</span>
          <input id="cad-titulo" class="w-full px-3 py-2" value="${esc(`Caderno de ${base.area} · ${base.serie}`)}"></label>
        <div class="grid grid-cols-2 gap-3">
          <label><span class="block text-gray-700 font-medium mb-1.5">Data de aplicação</span><input id="cad-data" type="date" class="w-full px-3 py-2 tabular" value="${esc(base.data_aplicacao)}"></label>
          <label><span class="block text-gray-700 font-medium mb-1.5">Valor</span><input id="cad-valor" class="w-full px-3 py-2 tabular" value="${esc(base.valor || '10,0')}"></label>
        </div>
        <p class="text-xs text-gray-500">As provas de origem ficam guardadas e podem ser separadas de novo com "Desfazer caderno" enquanto ele estiver com você.</p>
      </div>`,
    acoes: `<button class="${classeBotao.secundario}" data-fechar-modal>Cancelar</button>
            <button class="${classeBotao.primario}" id="btn-consolidar">${icone('camadas')}Montar caderno</button>`,
  });
  const rodape = document.querySelector('#modal-root [data-acoes]');
  rodape.querySelector('[data-fechar-modal]').addEventListener('click', fecharModal);
  rodape.querySelector('#btn-consolidar').addEventListener('click', async () => {
    carregando(true, 'Montando o caderno...');
    try {
      const caderno = await api.consolidarProvas(sel.map((p) => p.id), {
        titulo: corpo.querySelector('#cad-titulo').value, data_aplicacao: corpo.querySelector('#cad-data').value, valor: corpo.querySelector('#cad-valor').value,
      });
      fecharModal();
      toast(`${caderno.titulo} montado. Revise a ordem e envie para a Coordenação.`, 'ok', 6000);
      await recarregarProvas();
      estado.selecao.clear();
      render();
    } catch (err) {
      toast(err.message, 'erro', 7000);
    } finally {
      carregando(false);
    }
  });
}

// --- Visualizar e conferir ---

function questoesDaProva(p) {
  const mapa = mapaQuestoes();
  return p.questoes_ids.map((id) => mapa[id]).filter(Boolean);
}

function verProva(p) {
  if (!p) return;
  const caderno = cadernos()[p.id];
  const qs = questoesDaProva(p);
  const faltando = p.questoes_ids.length - qs.length;
  let disciplinaAnterior = '';
  const corpo = abrirModal({
    titulo: esc(p.titulo || 'Prova'),
    largura: 'max-w-4xl',
    corpo: `
      <div class="space-y-5 text-sm">
        <div class="flex flex-wrap items-center gap-2">
          ${etiqueta(p.status, TOM_STATUS[p.status])}
          <span class="text-gray-500">${esc(caderno ? `Reunida no ${caderno.titulo}` : rotuloComQuem(p))}</span>
        </div>
        <dl class="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-2 text-xs">
          ${[['Área', p.area], ['Disciplinas', p.disciplinas.join(', ')], ['Série', p.serie], ['Turmas', p.turmas.join(', ') || '—'],
            ['Bimestre', p.bimestre], ['Aplicação', dataCurta(p.data_aplicacao) || '—'], ['Valor', p.valor || '—'], ['Autor', p.autor_nome]]
            .map(([k, v]) => `<div><dt class="text-gray-500">${k}</dt><dd class="text-gray-900 tabular">${esc(v)}</dd></div>`).join('')}
        </dl>
        ${p.observacao_revisao ? aviso(`<span class="font-medium">Motivo da devolução:</span> ${esc(p.observacao_revisao)}`, 'aviso') : ''}
        ${faltando ? aviso(`${plural(faltando, 'questão foi excluída', 'questões foram excluídas')} do banco e não aparece${faltando > 1 ? 'm' : ''} aqui.`, 'erro') : ''}
        <section>
          <h3 class="font-medium text-gray-900 mb-2">Questões e gabarito</h3>
          <ol class="space-y-3">${qs.map((q, i) => {
            const separador = p.disciplinas.length > 1 && q.disciplina !== disciplinaAnterior;
            disciplinaAnterior = q.disciplina;
            return `${separador ? `<li class="text-xs font-medium text-gray-500 uppercase tracking-wide pt-2">${esc(q.disciplina)}</li>` : ''}
            <li class="border-l-2 border-gray-200 pl-3">
              <p class="text-xs text-gray-500 mb-1"><span class="text-gray-900 font-medium tabular">Questão ${String(i + 1).padStart(2, '0')}</span> · ${esc(q.disciplina)} · ${esc(q.descritor || 'sem descritor')} ${q.dificuldade ? etiqueta(q.dificuldade, tomDificuldade[q.dificuldade]) : ''}</p>
              <p class="enunciado text-gray-900">${esc(q.enunciado)}</p>
              ${imgQuestao(q, 'mt-2 max-h-72 max-w-full rounded border border-gray-200')}
              ${q.alternativas.length ? `<ol class="mt-1.5 text-gray-600 space-y-0.5">${q.alternativas.map((a) => `<li class="${a.letra === q.gabarito ? 'text-gray-900 font-medium' : ''}">${esc(a.letra)}) ${esc(a.texto)}${a.letra === q.gabarito ? `<span class="inline-block align-[-2px] ml-1 text-emerald-600" title="Gabarito">${icone('check', 'w-3.5 h-3.5')}</span>` : ''}</li>`).join('')}</ol>` : '<p class="mt-1 text-xs text-gray-500">Questão discursiva.</p>'}
              ${q.comentario ? `<p class="mt-1.5 text-xs text-gray-500">Comentário: ${esc(q.comentario)}</p>` : ''}
            </li>`;
          }).join('') || '<li class="text-gray-500">Nenhuma questão.</li>'}</ol>
        </section>
        ${STATUS_CORRECAO.includes(p.status) ? secaoCorrecao(p, qs) : ''}
        <section>
          <h3 class="font-medium text-gray-900 mb-2">Histórico de tramitação</h3>
          ${p.historico.length ? `<ol class="space-y-2">${[...p.historico].reverse().map((h) => `
            <li class="flex gap-3 text-xs">
              <span class="text-gray-500 tabular w-28 shrink-0">${esc(formatarDataHora(h.data))}</span>
              <span class="text-gray-700"><span class="text-gray-900">${esc(h.autor)}</span> (${esc(CONFIG.ROTULO_PERFIL[h.perfil] || h.perfil)}) · ${esc(ROTULO_ACAO[h.acao] || h.acao)}${h.de && h.de !== h.para ? ` · ${esc(h.de)} → ${esc(h.para)}` : ''}
                ${h.comentario ? `<span class="block text-gray-500 mt-0.5">"${esc(h.comentario)}"</span>` : ''}</span>
            </li>`).join('')}</ol>` : '<p class="text-xs text-gray-500">Ainda em rascunho, sem movimentações.</p>'}
        </section>
      </div>`,
    acoes: `<button class="${classeBotao.secundario}" id="btn-pdf-simples">${icone('baixar')}PDF simples no navegador</button>
            ${acoesDaProva(p, true).filter((h) => !h.includes('data-pv="ver"')).join('')}`,
  });
  const rodape = document.querySelector('#modal-root [data-acoes]');
  rodape.dataset.id = p.id;
  rodape.querySelector('#btn-pdf-simples').addEventListener('click', () => gerarPdfLocal(p));
  if (STATUS_CORRECAO.includes(p.status)) carregarNotasDaProva(p, qs);
  rodape.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-pv]');
    if (!b) return;
    ev.stopPropagation();
    const acao = b.dataset.pv;
    if (acao === 'editar') { fecharModal(); abrirEditor(p); } else if (acao === 'mover') mover(p, b.dataset.acao);
    else if (acao === 'aprovar') aprovarEGerar(p);
    else if (acao === 'oficial') escolherOpcoesOficial(p);
    else if (acao === 'excluir') { fecharModal(); excluir(p); } else if (acao === 'desfazer') { fecharModal(); desfazer(p); }
  });
  return corpo;
}

// --- Correção de cartões (página /correcao) ---

function secaoCorrecao(p, qs) {
  const pode = podeCorrigirProva(usuarioAtual(), p);
  const impresso = qs.map((q, i) => `${String(i + 1).padStart(2, '0')} ${q.tipo === 'Múltipla Escolha' ? (alternativasNaProva(p, q).gabarito || '?') : '—'}`);
  return `
    <section>
      <div class="flex flex-wrap items-center gap-2 mb-2">
        <h3 class="font-medium text-gray-900">Correção dos cartões</h3>
        ${pode ? `<a class="${classeBotao.secundario} ml-auto" href="correcao/#/avaliacoes/nova?portal=${encodeURIComponent(p.id)}" title="Abre a correção com o gabarito, as disciplinas e os alunos desta prova">${icone('documento')}Gerar cartões-resposta</a>` : ''}
      </div>
      <p class="text-xs text-gray-500 mb-2">Gabarito do caderno impresso${p.embaralhar_alternativas ? ' (alternativas embaralhadas: as letras abaixo são as do PDF)' : ''}:
        <span class="tabular text-gray-700">${esc(impresso.join(' · '))}</span></p>
      <div id="notas-prova" class="text-xs text-gray-500">Carregando as notas recebidas...</div>
    </section>`;
}

async function carregarNotasDaProva(p, qs) {
  const alvo = () => document.querySelector('#modal-root #notas-prova');
  let linhas;
  try {
    linhas = await api.listCorrecoes(p.id);
  } catch (e) {
    if (alvo()) alvo().textContent = `Não foi possível carregar as notas: ${e.message}`;
    return;
  }
  const el = alvo();
  if (!el) return;
  if (!linhas.length) {
    el.textContent = 'Nenhuma nota recebida ainda. Depois de corrigir, o professor usa "Enviar notas ao Portal" na tela Notas da correção.';
    return;
  }
  const media = (ls) => ls.reduce((s, l) => s + Number(l.nota || 0), 0) / ls.length;
  const fmt = (n) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const turmas = [...new Set(linhas.map((l) => l.turma))].sort();
  // acerto por questão (C = certa; anuladas e discursivas ficam de fora)
  const porQuestao = qs.map((q, i) => {
    const validas = linhas.map((l) => String(l.resultado_questoes || '')[i]).filter((c) => c && c !== 'A' && c !== 'P' && c !== '-');
    return validas.length ? { n: i + 1, q, pct: Math.round((100 * validas.filter((c) => c === 'C').length) / validas.length) } : null;
  }).filter(Boolean);
  el.innerHTML = `
    <div class="overflow-x-auto"><table class="w-full text-xs">
      <thead><tr class="text-left text-gray-500"><th class="py-1 pr-3 font-normal">Turma</th><th class="py-1 pr-3 font-normal text-right">Alunos com nota</th><th class="py-1 pr-3 font-normal text-right">Média</th><th class="py-1 font-normal">Enviado por</th></tr></thead>
      <tbody>${turmas.map((t) => {
        const ls = linhas.filter((l) => l.turma === t);
        const quem = [...new Set(ls.map((l) => l.corrigido_por_nome))].join(', ');
        return `<tr class="border-t border-gray-100 text-gray-800"><td class="py-1 pr-3">${esc(t)}</td><td class="py-1 pr-3 text-right tabular">${ls.length}</td><td class="py-1 pr-3 text-right tabular">${fmt(media(ls))}</td><td class="py-1 text-gray-500">${esc(quem)}</td></tr>`;
      }).join('')}</tbody>
    </table></div>
    ${porQuestao.length ? `<p class="mt-3 mb-1 text-gray-500">Acerto por questão (${linhas.length} alunos):</p>
    <div class="flex flex-wrap gap-1.5">${porQuestao.map((x) => `<span class="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 ${x.pct < 40 ? 'border-rose-200 bg-rose-50 text-rose-800' : x.pct < 70 ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}" title="${esc(x.q.descritor || 'sem descritor')}"><span class="tabular">${String(x.n).padStart(2, '0')}</span><span class="tabular font-medium">${x.pct}%</span></span>`).join('')}</div>
    <p class="mt-1 text-[11px] text-gray-400">Passe o mouse para ver o descritor. Vermelho: menos de 40% de acerto.</p>` : ''}`;
}

// --- PDF oficial (Coordenação) ---

async function aprovarEGerar(p) {
  const ok = await mover(p, 'aprovar');
  if (!ok) return;
  escolherOpcoesOficial(estado.provas.find((x) => x.id === p.id) || p);
}

function escolherOpcoesOficial(p) {
  const varias = p.disciplinas.length > 1;
  const corpo = abrirModal({
    titulo: 'PDF oficial no modelo da escola',
    largura: 'max-w-md',
    corpo: `
      <div class="space-y-3 text-sm">
        <p class="text-gray-600">${esc(p.titulo)}${p.titulo.includes(p.serie) ? '' : ` · ${esc(p.serie)}`} · ${esc(p.bimestre)}</p>
        <label class="flex items-center gap-2"><input type="checkbox" id="of-gabarito" checked> Gerar também o gabarito comentado</label>
        ${varias ? '<label class="flex items-center gap-2"><input type="checkbox" id="of-separar" checked> Subtítulo por disciplina dentro do caderno</label>' : ''}
        <label class="flex items-center gap-2"><input type="checkbox" id="of-copia" checked> Guardar cópia privada em Provas_Geradas</label>
        <p class="text-xs text-gray-500">Os PDFs chegam direto neste navegador; a pasta do Drive continua privada.</p>
      </div>`,
    acoes: `<button class="${classeBotao.secundario}" data-fechar-modal>Fechar</button>
            <button class="${classeBotao.primario}" id="btn-oficial">${icone('documento')}Gerar PDF oficial</button>`,
  });
  const rodape = document.querySelector('#modal-root [data-acoes]');
  rodape.querySelector('[data-fechar-modal]').addEventListener('click', fecharModal);
  rodape.querySelector('#btn-oficial').addEventListener('click', () => gerarOficial(p, {
    incluirGabarito: corpo.querySelector('#of-gabarito').checked,
    separarDisciplinas: corpo.querySelector('#of-separar')?.checked ?? false,
    salvarCopia: corpo.querySelector('#of-copia').checked,
  }));
}

async function gerarOficial(p, opcoesPdf) {
  carregando(true, 'Gerando a prova no modelo da escola. Pode levar até 1 minuto.');
  try {
    const res = await api.gerarProvaOficial(p.id, opcoesPdf);
    baixarBase64(res.caderno.base64, res.caderno.nome);
    if (res.gabarito?.base64) setTimeout(() => baixarBase64(res.gabarito.base64, res.gabarito.nome), 600);
    mostrarResultado(res);
  } catch (err) {
    if (err.codigo === 'TOKEN') return;
    abrirModal({
      titulo: 'Não foi possível usar o modelo da escola',
      largura: 'max-w-lg',
      corpo: `<div class="space-y-3 text-sm">${aviso(esc(err.message), 'aviso')}
              <p class="text-gray-600">Você pode gerar agora um PDF simples no navegador, sem o brasão e a formatação da escola. A situação da prova não muda.</p></div>`,
      acoes: `<button class="${classeBotao.secundario}" data-fechar-modal>Fechar</button><button class="${classeBotao.primario}" id="btn-fallback-pdf">Gerar PDF simples</button>`,
    });
    document.querySelector('#modal-root [data-fechar-modal]').addEventListener('click', fecharModal);
    document.getElementById('btn-fallback-pdf').addEventListener('click', () => { fecharModal(); gerarPdfLocal(p); });
  } finally {
    carregando(false);
  }
}

// Os PDFs chegam em Base64 na resposta autenticada: nenhum arquivo do Drive é tornado público.
function mostrarResultado(res) {
  abrirModal({
    titulo: 'PDF oficial gerado',
    largura: 'max-w-md',
    corpo: `<div class="space-y-3 text-sm">
      <p class="text-gray-700">O download começou. Se o navegador bloquear, baixe por aqui:</p>
      <div class="flex flex-col gap-2">
        <button class="${classeBotao.secundario} justify-center" id="dl-caderno">${icone('baixar')}Caderno de prova (PDF)</button>
        ${res.gabarito?.base64 ? `<button class="${classeBotao.secundario} justify-center" id="dl-gabarito">${icone('baixar')}Gabarito comentado (PDF)</button>` : ''}
      </div>
      <p class="text-xs text-gray-500">${res.copiaSalva ? 'Uma cópia privada ficou em Provas_Geradas e vai para a lixeira após o prazo de retenção.' : 'Nenhuma cópia foi guardada no Drive.'}</p>
    </div>`,
  });
  document.getElementById('dl-caderno').addEventListener('click', () => baixarBase64(res.caderno.base64, res.caderno.nome));
  document.getElementById('dl-gabarito')?.addEventListener('click', () => baixarBase64(res.gabarito.base64, res.gabarito.nome));
}

// --- Editor (montagem pelo professor, revisão pelo PCA) ---

function novaProva() {
  const u = eu();
  const area = u.perfil === 'Coordenacao' ? CONFIG.AREAS_PRINCIPAIS[0] : u.area;
  const disciplina = listaDisciplinas(u.disciplinas || u.disciplina).find((d) => (CONFIG.AREAS[area] || []).includes(d)) || (CONFIG.AREAS[area] || [])[0];
  return {
    id: '', titulo: `Avaliação Bimestral de ${disciplina}`, tipo_caderno: 'Disciplina', area, disciplinas: [disciplina],
    serie: '', turmas: [], bimestre: bimestreAtual(), ano_letivo: CONFIG.ESCOLA.anoLetivo,
    data_aplicacao: hojeIso(), valor: '10,0', autor_id: u.id, autor_nome: u.nome, status: 'Rascunho',
    questoes_ids: [], provas_origem_ids: [], embaralhar_alternativas: false, historico: [], observacao_revisao: '',
  };
}

function abrirEditor(p) {
  estado.edicao = p ? JSON.parse(JSON.stringify(p)) : novaProva();
  estado.alterado = false;
  const e = estado.edicao;
  estado.busca = { texto: '', disciplina: e.disciplinas.length === 1 ? e.disciplinas[0] : '', serie: e.serie, descritor: '', dificuldade: '' };
  renderEditor();
  window.scrollTo(0, 0);
}

function renderEditor() {
  const p = estado.edicao;
  const papel = p.id ? comQuemEsta(p) : 'Professor';
  const eCaderno = p.tipo_caderno === 'Area_Consolidada';
  const podeTrocarDisciplina = !eCaderno && papel === 'Professor';
  const novo = !p.id;
  raiz.innerHTML = `
    <div class="flex flex-wrap items-center gap-3 mb-4">
      <button class="${classeBotao.discreto}" data-pv="voltar">${icone('voltar')}Provas</button>
      <h1 class="text-lg font-semibold text-gray-900 mr-auto">${novo ? 'Nova prova' : esc(p.titulo)}</h1>
      ${etiqueta(p.status, TOM_STATUS[p.status])}
    </div>
    ${p.observacao_revisao ? `<div class="mb-4">${aviso(`<span class="font-medium">Ajuste pedido:</span> ${esc(p.observacao_revisao)}`, 'aviso')}</div>` : ''}
    <div class="grid lg:grid-cols-[1fr_400px] gap-6 items-start">
      <section class="min-w-0">
        <div class="flex items-baseline justify-between mb-2">
          <h2 class="font-medium text-gray-900">Banco de questões · ${esc(p.area)}</h2>
          <span class="text-xs text-gray-500 tabular" id="ed-contagem"></span>
        </div>
        <div id="ed-filtros" class="flex flex-wrap gap-2 mb-3 text-sm"></div>
        <div id="ed-banco" class="space-y-2"></div>
      </section>
      <aside class="lg:sticky lg:top-20 bg-white border border-gray-200 rounded-lg">
        <div class="p-4 space-y-3 border-b border-gray-100 text-sm">
          ${novo && eu().perfil === 'Coordenacao' ? `<label class="block"><span class="block text-xs text-gray-500 mb-1">Área do conhecimento</span>
            <select data-ed="area" class="w-full px-2.5 py-1.5">${opcoes(Object.keys(CONFIG.AREAS), p.area)}</select></label>` : ''}
          <label class="block"><span class="block text-xs text-gray-500 mb-1">Título</span>
            <input data-ed="titulo" value="${esc(p.titulo)}" class="w-full px-2.5 py-1.5"></label>
          <div class="grid grid-cols-2 gap-2.5">
            <label class="${eCaderno ? 'col-span-2' : ''}"><span class="block text-xs text-gray-500 mb-1">${eCaderno ? 'Disciplinas' : 'Disciplina'}</span>
              ${podeTrocarDisciplina ? `<select data-ed="disciplina" class="w-full px-2.5 py-1.5">${opcoes(CONFIG.AREAS[p.area] || [], p.disciplinas[0])}</select>`
                : `<span class="block py-1.5 text-gray-900">${esc(p.disciplinas.join(', '))}</span>`}</label>
            <label><span class="block text-xs text-gray-500 mb-1">Série</span>
              <select data-ed="serie" class="w-full px-2.5 py-1.5" ${eCaderno ? 'disabled' : ''}>${opcoes(CONFIG.SERIES, p.serie, 'Selecione')}</select></label>
            <label><span class="block text-xs text-gray-500 mb-1">Bimestre</span>
              <select data-ed="bimestre" class="w-full px-2.5 py-1.5" ${eCaderno ? 'disabled' : ''}>${opcoes(CONFIG.BIMESTRES, p.bimestre)}</select></label>
            <label><span class="block text-xs text-gray-500 mb-1">Aplicação</span>
              <input type="date" data-ed="data_aplicacao" value="${esc(p.data_aplicacao)}" class="w-full px-2.5 py-1.5 tabular"></label>
            <label><span class="block text-xs text-gray-500 mb-1">Valor</span>
              <input data-ed="valor" value="${esc(p.valor)}" class="w-full px-2.5 py-1.5 tabular"></label>
          </div>
          <div id="ed-turmas"></div>
          <label class="flex items-center gap-2 text-gray-700"><input type="checkbox" data-ed="embaralhar_alternativas" ${p.embaralhar_alternativas ? 'checked' : ''}> Embaralhar alternativas</label>
        </div>
        <div class="p-4">
          <div class="flex items-center justify-between mb-2">
            <h2 class="text-sm font-medium text-gray-900">Questões da prova <span class="text-gray-500 font-normal tabular" id="ed-total"></span></h2>
          </div>
          <ol id="ed-itens" class="space-y-1 max-h-80 overflow-y-auto"></ol>
          <p id="ed-resumo" class="text-xs text-gray-500 mt-2 tabular"></p>
        </div>
        <div class="p-4 border-t border-gray-100 space-y-2">
          ${botoesEditor(papel)}
          <button class="w-full text-center text-xs text-gray-500 hover:text-gray-900" data-pv="ed-pdf">Visualizar em PDF simples</button>
        </div>
      </aside>
    </div>`;
  renderTurmasEditor();
  renderFiltrosBanco();
  renderBanco();
  renderItens();
}

function botoesEditor(papel) {
  const p = estado.edicao;
  const salvar = `<button class="${classeBotao.secundario} w-full justify-center" data-pv="ed-salvar">${icone('salvar')}${p.status === 'Rascunho' && papel === 'Professor' ? 'Salvar rascunho' : 'Salvar alterações'}</button>`;
  if (papel === 'Professor') {
    return `<button class="${classeBotao.primario} w-full justify-center" data-pv="ed-enviar" data-acao="enviar_pca">${icone('enviar')}Enviar para o PCA de ${esc(p.area)}</button>${salvar}`;
  }
  if (papel === 'PCA') {
    return `<button class="${classeBotao.primario} w-full justify-center" data-pv="ed-enviar" data-acao="enviar_coordenacao">${icone('enviar')}Enviar para a Coordenação</button>${salvar}`;
  }
  return salvar;
}

function renderTurmasEditor() {
  const p = estado.edicao;
  const alvo = raiz.querySelector('#ed-turmas');
  const numero = (p.serie || '').charAt(0);
  const disponiveis = estado.turmas.filter((t) => (t.serie || '').charAt(0) === numero || t.nome_turma.charAt(0) === numero).map((t) => t.nome_turma);
  const todas = [...new Set([...disponiveis, ...p.turmas])].sort();
  alvo.innerHTML = `<span class="block text-xs text-gray-500 mb-1">Turmas</span>${p.serie
    ? `<div class="flex flex-wrap gap-x-3 gap-y-1">${todas.map((t) => `<label class="flex items-center gap-1.5 text-gray-700 tabular"><input type="checkbox" data-ed-turma="${esc(t)}" ${p.turmas.includes(t) ? 'checked' : ''}>${esc(t)}</label>`).join('') || '<span class="text-xs text-gray-500">Nenhuma turma ativa desta série.</span>'}</div>`
    : '<span class="text-xs text-gray-500">Escolha a série para ver as turmas.</span>'}`;
}

function renderFiltrosBanco() {
  const p = estado.edicao;
  const b = estado.busca;
  const daArea = estado.questoes.filter((q) => q.area === p.area);
  const descritores = [...new Set(daArea.map((q) => q.descritor).filter(Boolean))].sort();
  const sel = (campo, rotulo, lista, largura) => `<select data-busca="${campo}" aria-label="${rotulo}" class="px-2.5 py-1.5 ${largura} ${b[campo] ? '' : 'text-gray-500'}">${opcoes(lista, b[campo], rotulo)}</select>`;
  raiz.querySelector('#ed-filtros').innerHTML = `
    <label class="relative flex-1 min-w-[160px]">
      <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400">${icone('busca')}</span>
      <input type="search" data-busca="texto" value="${esc(b.texto)}" placeholder="Buscar no banco" aria-label="Buscar no banco" class="w-full pl-8 pr-3 py-1.5">
    </label>
    ${sel('disciplina', 'Disciplina', CONFIG.AREAS[p.area] || [], 'w-[150px]')}
    ${sel('serie', 'Série', CONFIG.SERIES, 'w-[110px]')}
    ${sel('descritor', 'Descritor', descritores, 'w-[130px]')}
    ${sel('dificuldade', 'Dificuldade', CONFIG.DIFICULDADES, 'w-[112px]')}`;
}

function renderBanco() {
  const p = estado.edicao;
  const b = estado.busca;
  const termo = b.texto.trim().toLowerCase();
  const lista = estado.questoes.filter((q) => q.area === p.area
    && (!b.disciplina || q.disciplina === b.disciplina) && (!b.serie || q.serie === b.serie)
    && (!b.descritor || q.descritor === b.descritor) && (!b.dificuldade || q.dificuldade === b.dificuldade)
    && (!termo || `${q.enunciado} ${q.tags} ${q.descritor}`.toLowerCase().includes(termo)));
  raiz.querySelector('#ed-contagem').textContent = plural(lista.length, 'questão', 'questões');
  raiz.querySelector('#ed-banco').innerHTML = lista.map((q) => {
    const naProva = p.questoes_ids.includes(q.id);
    return `
      <article class="bg-white border rounded-lg px-3.5 py-2.5 ${naProva ? 'border-marca-300' : 'border-gray-200'}" data-q="${esc(q.id)}">
        <div class="flex items-start gap-3">
          <div class="flex-1 min-w-0">
            <p class="text-xs text-gray-500 mb-0.5">${esc([q.disciplina, q.serie, q.descritor].filter(Boolean).join(' · '))} ${q.dificuldade ? etiqueta(q.dificuldade, tomDificuldade[q.dificuldade]) : ''}</p>
            <p class="text-sm text-gray-900 line-clamp-2">${esc(q.enunciado)}</p>
            ${imgQuestao(q, 'mt-1.5 max-h-28 max-w-full rounded border border-gray-200')}
            <p class="text-xs text-gray-400 mt-0.5">${esc(q.autor_nome || '')}${q.tipo === 'Discursiva' ? ' · discursiva' : ''}</p>
          </div>
          <button class="${naProva ? classeBotao.secundario : classeBotao.primario} !py-1 !px-2.5 !text-xs shrink-0" data-pv="ed-alternar">${naProva ? `${icone('check', 'w-3.5 h-3.5')}Na prova` : `${icone('mais', 'w-3.5 h-3.5')}Adicionar`}</button>
        </div>
      </article>`;
  }).join('') || `<div class="bg-white border border-gray-200 rounded-lg p-6 text-center text-sm text-gray-500">Nenhuma questão de ${esc(p.area)} com esses filtros. Cadastre na aba Questões.</div>`;
}

function renderItens() {
  const p = estado.edicao;
  const mapa = mapaQuestoes();
  const itens = p.questoes_ids.map((id) => mapa[id]).filter(Boolean);
  let anterior = '';
  raiz.querySelector('#ed-total').textContent = itens.length ? `· ${itens.length}` : '';
  raiz.querySelector('#ed-itens').innerHTML = itens.map((q, i) => {
    const separador = p.disciplinas.length > 1 && q.disciplina !== anterior;
    anterior = q.disciplina;
    return `${separador ? `<li class="text-[11px] font-medium text-gray-400 uppercase tracking-wide pt-1.5">${esc(q.disciplina)}</li>` : ''}
      <li class="group flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-gray-50 text-xs" data-q="${esc(q.id)}">
        <span class="font-medium text-gray-500 w-5 tabular">${String(i + 1).padStart(2, '0')}</span>
        <span class="flex-1 text-gray-700 line-clamp-2">${esc(q.enunciado.slice(0, 120))}${q.imagem_file_id || q.imagem_url ? ' <span class="text-gray-400">· com imagem</span>' : ''}</span>
        <span class="flex items-center text-gray-400 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
          <button data-pv="ed-subir" aria-label="Subir" title="Subir" class="p-0.5 hover:text-gray-900" ${i === 0 ? 'disabled' : ''}>${icone('cima', 'w-3.5 h-3.5')}</button>
          <button data-pv="ed-descer" aria-label="Descer" title="Descer" class="p-0.5 hover:text-gray-900" ${i === itens.length - 1 ? 'disabled' : ''}>${icone('baixo', 'w-3.5 h-3.5')}</button>
          <button data-pv="ed-alternar" aria-label="Tirar da prova" title="Tirar da prova" class="p-0.5 hover:text-rose-700">${icone('fechar', 'w-3.5 h-3.5')}</button>
        </span>
      </li>`;
  }).join('') || '<li class="text-sm text-gray-500 text-center py-6">Nenhuma questão ainda. Use "Adicionar" no banco ao lado.</li>';
  const porDif = CONFIG.DIFICULDADES.map((d) => [d, itens.filter((q) => q.dificuldade === d).length]).filter(([, n]) => n);
  raiz.querySelector('#ed-resumo').textContent = porDif.map(([d, n]) => `${n} ${d.toLowerCase()}${n > 1 ? 's' : ''}`).join(' · ');
}

function aoEditarCampo(alvo, mudou) {
  const p = estado.edicao;
  if (alvo.dataset.busca) {
    estado.busca[alvo.dataset.busca] = alvo.value;
    if (mudou) renderFiltrosBanco();
    renderBanco();
    return;
  }
  if (alvo.dataset.edTurma && mudou) {
    const t = alvo.dataset.edTurma;
    p.turmas = alvo.checked ? [...new Set([...p.turmas, t])] : p.turmas.filter((x) => x !== t);
    estado.alterado = true;
    return;
  }
  const campo = alvo.dataset.ed;
  if (!campo) return;
  estado.alterado = true;
  if (campo === 'embaralhar_alternativas') p.embaralhar_alternativas = alvo.checked;
  else if (campo === 'disciplina') {
    const antiga = p.disciplinas[0];
    p.disciplinas = [alvo.value];
    if (p.titulo === `Avaliação Bimestral de ${antiga}`) p.titulo = `Avaliação Bimestral de ${alvo.value}`;
    estado.busca.disciplina = alvo.value;
    renderEditor();
  } else if (campo === 'area') {
    p.area = alvo.value;
    p.disciplinas = [(CONFIG.AREAS[p.area] || [])[0]];
    p.questoes_ids = [];
    estado.busca.disciplina = p.disciplinas[0];
    renderEditor();
  } else if (campo === 'serie') {
    p.serie = alvo.value;
    p.turmas = [];
    estado.busca.serie = alvo.value;
    renderTurmasEditor(); renderFiltrosBanco(); renderBanco();
  } else {
    p[campo] = alvo.value;
  }
}

async function aoClicarEditor(acao, btn) {
  const p = estado.edicao;
  const id = btn.closest('[data-q]')?.dataset.q;
  const i = p.questoes_ids.indexOf(id);
  if (acao === 'voltar') {
    if (estado.alterado && !(await confirmar('Sair sem salvar as alterações desta prova?'))) return;
    estado.edicao = null;
    render();
  } else if (acao === 'ed-alternar') {
    p.questoes_ids = i >= 0 ? p.questoes_ids.filter((x) => x !== id) : [...p.questoes_ids, id];
    estado.alterado = true;
    renderBanco(); renderItens();
  } else if (acao === 'ed-subir' || acao === 'ed-descer') {
    const j = acao === 'ed-subir' ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= p.questoes_ids.length) return;
    [p.questoes_ids[i], p.questoes_ids[j]] = [p.questoes_ids[j], p.questoes_ids[i]];
    estado.alterado = true;
    renderItens();
  } else if (acao === 'ed-salvar') {
    await salvarEdicao(true);
  } else if (acao === 'ed-enviar') {
    const salva = await salvarEdicao(false);
    if (salva) await mover(salva, btn.dataset.acao);
  } else if (acao === 'ed-pdf') {
    gerarPdfLocal(p);
  }
}

async function salvarEdicao(avisar) {
  const p = estado.edicao;
  if (!String(p.titulo).trim()) { toast('Dê um título à prova.', 'aviso'); return null; }
  carregando(true, 'Salvando a prova...');
  try {
    const salva = await api.saveProva(p);
    estado.edicao = salva;
    estado.alterado = false;
    await recarregarProvas();
    if (avisar) {
      toast(salva.status === 'Rascunho' ? 'Rascunho salvo.' : 'Alterações salvas.', 'ok');
      renderEditor();
    }
    return salva;
  } catch (err) {
    toast(err.message, 'erro', 7000);
    return null;
  } finally {
    carregando(false);
  }
}

// --- PDF simples no navegador (pré-visualização e plano B) ---

// Mesma ordem de alternativas do PDF oficial e do gabarito da correção (sorteio fixo por prova e questão).
function prepararQuestoesPdf(p) {
  return questoesDaProva(p).map((q, i) => ({ numero: i + 1, ...q, ...alternativasNaProva(p, q) }));
}

async function gerarPdfLocal(p) {
  if (!p.questoes_ids.length) { toast('A prova ainda não tem questões.', 'aviso'); return; }
  carregando(true, 'Gerando PDF no navegador...');
  try {
    if (!window.jspdf) await carregarScript(CONFIG.BIBLIOTECAS.jspdf);
    const questoes = prepararQuestoesPdf(p);
    const imagens = await imagensDasQuestoes(questoes);
    questoes.forEach((q) => { if (imagens[q.id]) q.imagem_url = imagens[q.id]; });
    const base = `${p.titulo}_${p.serie}`.replace(/[^\p{L}\p{N}_-]+/gu, '_');
    criarPdfCaderno(questoes, p).save(`${base}_Caderno.pdf`);
    criarPdfGabarito(questoes, p).save(`${base}_Gabarito.pdf`);
    toast('PDF simples gerado no navegador.', 'ok');
  } catch (err) {
    toast(`Falha ao gerar o PDF: ${err.message}`, 'erro', 7000);
  } finally {
    carregando(false);
  }
}

// As fontes padrão do jsPDF só cobrem Latin-1: troca símbolos comuns e descarta o resto.
function paraLatin1(texto) {
  const mapa = {
    '−': '-', '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', '→': '->',
    '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '×': 'x', '÷': '/', '•': '-', 'π': 'pi', '√': 'raiz', 'Δ': 'Delta',
  };
  return String(texto ?? '').normalize('NFC').replace(/[^\u0000-ÿ]/g, (c) => mapa[c] ?? '?');
}

function novoDocPdf() {
  const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
  const ctx = { doc, y: 15, margem: 15, largura: 180, alturaPagina: 297 };
  ctx.escrever = (texto, { tamanho = 11, negrito = false, recuo = 0, espaco = 1.5, cor = 0 } = {}) => {
    doc.setFont('helvetica', negrito ? 'bold' : 'normal');
    doc.setFontSize(tamanho);
    doc.setTextColor(cor);
    const linhas = doc.splitTextToSize(paraLatin1(texto), ctx.largura - recuo);
    const alturaLinha = tamanho * 0.42;
    linhas.forEach((l) => {
      if (ctx.y + alturaLinha > ctx.alturaPagina - 15) { doc.addPage(); ctx.y = 15; }
      doc.text(l, ctx.margem + recuo, ctx.y);
      ctx.y += alturaLinha;
    });
    ctx.y += espaco;
  };
  return ctx;
}

function cabecalhoPdf(ctx, p, sufixo = '') {
  const { doc } = ctx;
  const professor = p.tipo_caderno === 'Area_Consolidada' ? `Área: ${p.area}` : `Professor(a): ${p.autor_nome || ''}`;
  ctx.escrever(CONFIG.ESCOLA.nome.toUpperCase(), { tamanho: 13, negrito: true, espaco: 0.5 });
  ctx.escrever(CONFIG.ESCOLA.nomeCompleto, { tamanho: 9, cor: 90 });
  ctx.escrever(`${p.titulo || 'Avaliação'}${sufixo}`, { tamanho: 12, negrito: true });
  ctx.escrever(`${p.disciplinas.length > 1 ? 'Disciplinas' : 'Disciplina'}: ${p.disciplinas.join(', ')}    ${professor}`, { tamanho: 10, espaco: 0.5 });
  ctx.escrever(`${p.serie}    Turma: ${p.turmas.join(', ') || '______'}    Data: ${dataCurta(p.data_aplicacao)}    ${p.bimestre}    Valor: ${p.valor}`, { tamanho: 10, espaco: 0.5 });
  if (!sufixo) ctx.escrever('Aluno(a): ____________________________________________________  Nº: ______', { tamanho: 10 });
  doc.setLineWidth(0.3);
  doc.line(ctx.margem, ctx.y, ctx.margem + ctx.largura, ctx.y);
  ctx.y += 6;
}

function criarPdfCaderno(questoes, p) {
  const ctx = novoDocPdf();
  cabecalhoPdf(ctx, p);
  let anterior = '';
  questoes.forEach((q) => {
    if (p.disciplinas.length > 1 && q.disciplina !== anterior) {
      ctx.escrever(q.disciplina.toUpperCase(), { tamanho: 9, negrito: true, cor: 90, espaco: 2 });
      anterior = q.disciplina;
    }
    ctx.escrever(`${q.numero}. ${q.enunciado}`, { espaco: 2 });
    if (q.imagem_url?.startsWith('data:image')) {
      try {
        const props = ctx.doc.getImageProperties(q.imagem_url);
        const w = Math.min(110, props.width * 0.26);
        const h = (props.height / props.width) * w;
        if (ctx.y + h > ctx.alturaPagina - 15) { ctx.doc.addPage(); ctx.y = 15; }
        ctx.doc.addImage(q.imagem_url, /^data:image\/png/i.test(q.imagem_url) ? 'PNG' : 'JPEG', ctx.margem + 5, ctx.y, w, h);
        ctx.y += h + 3;
      } catch { /* imagem ignorada */ }
    } else if (q.imagem_url) {
      ctx.escrever('[Imagem não carregada: confira a conexão ou gere o PDF oficial]', { tamanho: 8, recuo: 5 });
    }
    q.alternativas.forEach((a) => ctx.escrever(`(${a.letra}) ${a.texto}`, { recuo: 5, espaco: 0.8 }));
    if (q.tipo === 'Discursiva') {
      for (let i = 0; i < 5; i++) ctx.escrever('_'.repeat(95), { tamanho: 10, espaco: 2 });
    }
    ctx.y += 4;
  });
  return ctx.doc;
}

function criarPdfGabarito(questoes, p) {
  const ctx = novoDocPdf();
  cabecalhoPdf(ctx, p, ' - GABARITO COMENTADO');
  questoes.forEach((q) => {
    ctx.escrever(`Questão ${q.numero} (${q.disciplina}): ${q.gabarito ? 'alternativa ' + q.gabarito : 'discursiva'}`, { negrito: true, espaco: 0.8 });
    if (q.descritor) ctx.escrever(`Descritor: ${q.descritor}`, { recuo: 5, tamanho: 9, cor: 90, espaco: 0.5 });
    if (q.comentario) ctx.escrever(q.comentario, { recuo: 5, tamanho: 10 });
    ctx.y += 2;
  });
  return ctx.doc;
}
