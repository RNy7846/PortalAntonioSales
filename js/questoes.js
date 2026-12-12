// Questões: banco colaborativo por área do conhecimento, cadastro, importação de documentos e revisão em lote.
// A montagem das provas fica em provas.js.

import { api, usuarioAtual } from './api.js';
import { CONFIG, areaDaDisciplina } from './config.js';
import {
  esc, gerarId, toast, carregando, confirmar, abrirModal, fecharModal, classeBotao, baixarBlob, etiqueta,
} from './ui.js';
import { icone } from './icones.js';
import { comprimirImagem, fileParaDataUrl, lerArquivo, parseQuestoes, gerarModeloDocx } from './doc-importer.js';
import { podeEditarQuestao, listaDisciplinas } from './fluxo-provas.js';
import { imgQuestao } from './imagens.js';

const estado = {
  questoes: [],
  filtros: { busca: '', area: '', disciplina: '', serie: '', descritor: '', dificuldade: '', autor_nome: '', minhas: false },
  revisao: [],
};

let raiz;

const opcoes = (lista, selecionado = '', vazio = '') => (vazio !== null ? `<option value="">${esc(vazio)}</option>` : '')
  + lista.map((v) => `<option value="${esc(v)}" ${v === selecionado ? 'selected' : ''}>${esc(v)}</option>`).join('');

const unicos = (campo, lista = estado.questoes) => [...new Set(lista.map((q) => q[campo]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

// Só a dificuldade tem cor (estado real); o resto é texto neutro.
export const tomDificuldade = { 'Fácil': 'ok', 'Médio': 'aviso', 'Difícil': 'erro' };

// Professor e PCA cadastram na própria área (e em Eletivas); a Coordenação, em qualquer uma.
function areasPermitidas(incluir = '') {
  const u = usuarioAtual();
  const lista = u.perfil === 'Coordenacao' ? Object.keys(CONFIG.AREAS) : [u.area, 'Eletivas'];
  return [...new Set([...lista, incluir].filter(Boolean))];
}
const disciplinasPermitidas = () => areasPermitidas().flatMap((a) => CONFIG.AREAS[a] || []);
const areaPadrao = () => areasPermitidas()[0];
function disciplinaPadrao() {
  const u = usuarioAtual();
  return listaDisciplinas(u.disciplinas || u.disciplina).find((d) => (CONFIG.AREAS[areaPadrao()] || []).includes(d)) || '';
}

// --- Inicialização ---

export function iniciarQuestoes() {
  raiz = document.getElementById('view-questoes');
  const u = usuarioAtual();
  if (u.perfil !== 'Coordenacao') estado.filtros.area = u.area;
  raiz.innerHTML = `
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <h1 class="text-lg font-semibold text-gray-900 mr-auto">Questões <span id="bq-contagem" class="ml-1 text-sm font-normal text-gray-500 tabular"></span></h1>
      <button class="${classeBotao.discreto}" data-acao="recarregar" title="Recarregar">${icone('atualizar')}</button>
      <button class="${classeBotao.secundario}" data-acao="importar">${icone('enviar')}Importar</button>
      <button class="${classeBotao.primario}" data-acao="nova">${icone('mais')}Nova questão</button>
    </div>
    <div class="mb-4" id="bq-filtros"></div>
    <div id="bq-lista" class="grid gap-2"></div>`;

  raiz.addEventListener('click', aoClicar);
  raiz.addEventListener('input', aoFiltrar);
  raiz.addEventListener('change', aoFiltrar);
  carregarQuestoes();
  return { aoMostrar: carregarQuestoes };
}

async function carregarQuestoes() {
  carregando(true, 'Carregando questões...');
  try {
    estado.questoes = await api.listQuestoes();
  } catch (e) {
    estado.questoes = [];
    toast(e.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
  renderFiltros();
  renderLista();
}

// --- Filtros e lista ---

function renderFiltros() {
  const f = estado.filtros;
  const u = usuarioAtual();
  const disciplinas = f.area ? CONFIG.AREAS[f.area] || [] : Object.values(CONFIG.AREAS).flat();
  const areaInicial = u.perfil === 'Coordenacao' ? '' : u.area;
  const algum = ['busca', 'disciplina', 'serie', 'descritor', 'dificuldade', 'autor_nome'].some((k) => f[k]) || f.minhas || f.area !== areaInicial;
  raiz.querySelector('#bq-filtros').innerHTML = `
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <label class="relative flex-1 min-w-[170px]">
        <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400">${icone('busca')}</span>
        <input type="search" data-filtro="busca" value="${esc(f.busca)}" placeholder="Buscar questões" aria-label="Buscar" class="w-full pl-8 pr-3 py-1.5">
      </label>
      ${filtroSelect('area', 'Área', Object.keys(CONFIG.AREAS), 'w-[150px]')}
      ${filtroSelect('disciplina', 'Disciplina', disciplinas)}
      ${filtroSelect('serie', 'Série', CONFIG.SERIES, 'w-[104px]')}
      ${filtroSelect('descritor', 'Descritor', unicos('descritor'))}
      ${filtroSelect('dificuldade', 'Dificuldade', CONFIG.DIFICULDADES, 'w-[112px]')}
      ${filtroSelect('autor_nome', 'Autor', unicos('autor_nome'))}
      <label class="flex items-center gap-1.5 text-gray-600 px-1"><input type="checkbox" data-filtro="minhas" ${f.minhas ? 'checked' : ''}> Minhas</label>
      ${algum ? `<button class="text-sm text-gray-500 hover:text-gray-900 px-1" data-acao="limpar-filtros">Limpar</button>` : ''}
    </div>`;
}

// O rótulo vira a primeira opção do select, para os filtros caberem numa linha.
function filtroSelect(campo, rotulo, lista, extra = 'w-[124px]') {
  const valor = estado.filtros[campo];
  return `<select data-filtro="${campo}" aria-label="${rotulo}" class="px-2.5 py-1.5 ${valor ? 'text-gray-900' : 'text-gray-500'} ${extra}">${opcoes(lista, valor, rotulo)}</select>`;
}

function questoesFiltradas() {
  const f = estado.filtros;
  const termo = f.busca.trim().toLowerCase();
  const eu = usuarioAtual().id;
  return estado.questoes.filter((q) => ['area', 'disciplina', 'serie', 'descritor', 'dificuldade', 'autor_nome']
    .every((c) => !f[c] || q[c] === f[c])
    && (!f.minhas || q.autor_id === eu)
    && (!termo || `${q.enunciado} ${q.tags} ${q.comentario} ${q.descritor}`.toLowerCase().includes(termo)));
}

function renderLista() {
  const lista = questoesFiltradas();
  raiz.querySelector('#bq-contagem').textContent = lista.length === estado.questoes.length ? String(lista.length) : `${lista.length} de ${estado.questoes.length}`;
  const alvo = raiz.querySelector('#bq-lista');
  if (!lista.length) {
    alvo.innerHTML = estado.questoes.length
      ? `<div class="bg-white border border-gray-200 rounded-lg p-8 text-center text-sm text-gray-500">Nenhuma questão com esses filtros. <button class="text-marca-700 hover:underline" data-acao="limpar-filtros">Limpar filtros</button></div>`
      : `<div class="bg-white border border-gray-200 rounded-lg p-8 text-center text-sm text-gray-500">O banco ainda está vazio. <button class="text-marca-700 hover:underline" data-acao="nova">Cadastrar a primeira questão</button></div>`;
    return;
  }
  alvo.innerHTML = lista.map(cardQuestao).join('');
}

function cardQuestao(q) {
  const tags = (q.tags || '').split(',').map((t) => t.trim()).filter(Boolean);
  const meta = [q.disciplina, q.serie, q.tipo].filter(Boolean).map(esc).join(' · ');
  const editavel = podeEditarQuestao(usuarioAtual(), q);
  return `
  <article class="bg-white border border-gray-200 rounded-lg px-4 py-3">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1.5 text-xs text-gray-500">
      <span>${meta}</span>
      ${q.dificuldade ? etiqueta(q.dificuldade, tomDificuldade[q.dificuldade]) : ''}
      ${q.descritor ? `<span class="text-gray-400 truncate max-w-full" title="${esc(q.descritor)}">${esc(q.descritor)}</span>` : ''}
    </div>
    <p class="enunciado text-gray-900 text-sm leading-relaxed">${esc(q.enunciado.length > 400 ? q.enunciado.slice(0, 400) + '...' : q.enunciado)}</p>
    ${imgQuestao(q)}
    ${q.alternativas.length ? `<ol class="mt-2 text-sm text-gray-600 space-y-0.5">${q.alternativas.map((a) => `
      <li class="${a.letra === q.gabarito ? 'text-gray-900 font-medium' : ''}">${esc(a.letra)}) ${esc(a.texto)}${a.letra === q.gabarito ? `<span class="inline-block align-[-2px] ml-1 text-emerald-600" title="Gabarito">${icone('check', 'w-3.5 h-3.5')}</span>` : ''}</li>`).join('')}</ol>` : ''}
    <div class="mt-3 flex flex-wrap items-center gap-2 justify-between">
      <p class="text-xs text-gray-500">${esc(q.autor_nome || 'Sem autor')} · ${esc(q.area || '')}${tags.length ? ` · ${tags.map(esc).join(', ')}` : ''}</p>
      ${editavel ? `<div class="flex items-center gap-1">
        <button class="${classeBotao.discreto} !text-xs" data-acao="editar" data-id="${esc(q.id)}">${icone('editar', 'w-3.5 h-3.5')}Editar</button>
        <button class="${classeBotao.discreto} !text-xs hover:!text-rose-700" data-acao="excluir" data-id="${esc(q.id)}">${icone('lixeira', 'w-3.5 h-3.5')}Excluir</button>
      </div>` : ''}
    </div>
  </article>`;
}

// --- Eventos ---

function aoFiltrar(e) {
  const filtro = e.target.dataset.filtro;
  if (!filtro) return;
  estado.filtros[filtro] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  if (filtro === 'area') estado.filtros.disciplina = '';
  if (e.type === 'change') renderFiltros();
  renderLista();
}

async function aoClicar(e) {
  const btn = e.target.closest('[data-acao]');
  if (!btn) return;
  const { acao, id } = btn.dataset;
  switch (acao) {
    case 'nova': abrirFormQuestao(); break;
    case 'editar': abrirFormQuestao(estado.questoes.find((q) => q.id === id)); break;
    case 'excluir': await excluirQuestao(id); break;
    case 'importar': abrirImportacao(); break;
    case 'recarregar': carregarQuestoes(); break;
    case 'limpar-filtros':
      Object.keys(estado.filtros).forEach((k) => { estado.filtros[k] = k === 'minhas' ? false : ''; });
      if (usuarioAtual().perfil !== 'Coordenacao') estado.filtros.area = usuarioAtual().area;
      renderFiltros(); renderLista();
      break;
    default: break;
  }
}

async function excluirQuestao(id) {
  const q = estado.questoes.find((x) => x.id === id);
  if (!q) return;
  if (!(await confirmar(`Excluir definitivamente esta questão?\n\n"${q.enunciado.slice(0, 120)}"`))) return;
  carregando(true, 'Excluindo...');
  try {
    await api.deleteQuestao(id);
    estado.questoes = estado.questoes.filter((x) => x.id !== id);
    toast('Questão excluída.', 'ok');
    renderLista();
  } catch (err) {
    toast(err.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
}

// --- Cadastro / edição manual ---

function abrirFormQuestao(q = null) {
  const atual = q || {
    id: '', area: areaPadrao(), disciplina: disciplinaPadrao(), serie: '', descritor: '', dificuldade: 'Médio',
    tipo: 'Múltipla Escolha', tags: '', enunciado: '',
    imagem_file_id: '', imagem_url: '', alternativas: [], gabarito: '', comentario: '',
  };
  let imagemNova = null; // { dataUrl } | 'remover' | null
  const textoAlt = (letra) => atual.alternativas.find((a) => a.letra === letra)?.texto || '';

  const corpo = abrirModal({
    titulo: q ? 'Editar questão' : 'Nova questão',
    largura: 'max-w-3xl',
    corpo: `
      <form id="form-questao" class="grid sm:grid-cols-2 gap-3 text-sm">
        <label><span class="block text-gray-600 mb-1">Área do conhecimento *</span>
          <select name="area" required class="w-full px-3 py-2">${opcoes(areasPermitidas(atual.area), atual.area, null)}</select></label>
        <label><span class="block text-gray-600 mb-1">Disciplina *</span>
          <select name="disciplina" required class="w-full px-3 py-2">${opcoes(CONFIG.AREAS[atual.area] || [], atual.disciplina, 'Selecione')}</select></label>
        <label><span class="block text-gray-600 mb-1">Série *</span>
          <select name="serie" required class="w-full px-3 py-2">${opcoes(CONFIG.SERIES, atual.serie, 'Selecione')}</select></label>
        <label><span class="block text-gray-600 mb-1">Descritor (SPAECE / ENEM)</span>
          <input name="descritor" list="lista-descritores" value="${esc(atual.descritor)}" placeholder="Ex.: SPAECE: inferir informação implícita" class="w-full border rounded-lg px-3 py-2">
          <datalist id="lista-descritores">${unicos('descritor').map((d) => `<option value="${esc(d)}">`).join('')}</datalist></label>
        <label><span class="block text-gray-600 mb-1">Dificuldade</span>
          <select name="dificuldade" class="w-full border rounded-lg px-3 py-2 bg-white">${opcoes(CONFIG.DIFICULDADES, atual.dificuldade, null)}</select></label>
        <label><span class="block text-gray-600 mb-1">Tipo</span>
          <select name="tipo" class="w-full border rounded-lg px-3 py-2 bg-white">${opcoes(CONFIG.TIPOS, atual.tipo, null)}</select></label>
        <label class="sm:col-span-2"><span class="block text-gray-600 mb-1">Palavras-chave (separadas por vírgula)</span>
          <input name="tags" value="${esc(atual.tags)}" class="w-full border rounded-lg px-3 py-2"></label>
        <label class="sm:col-span-2"><span class="block text-gray-600 mb-1">Enunciado *</span>
          <textarea name="enunciado" rows="5" required class="w-full border rounded-lg px-3 py-2">${esc(atual.enunciado)}</textarea></label>

        <div class="sm:col-span-2 border rounded-lg p-3">
          <p class="text-gray-600 mb-2">Imagem (opcional). Escolha um arquivo ou cole com Ctrl+V; ela é reduzida no navegador antes do envio.</p>
          <div class="flex flex-wrap items-center gap-3">
            <input type="file" accept="image/*" name="imagem" class="text-xs">
            <button type="button" class="${classeBotao.pequeno}" id="btn-remover-img">Remover imagem</button>
          </div>
          <img id="prev-img" class="mt-2 max-h-48 rounded border ${atual.imagem_url ? '' : 'hidden'}" src="${esc(atual.imagem_url)}" alt="Pré-visualização">
        </div>

        <fieldset class="sm:col-span-2 border rounded-lg p-3 space-y-2" id="bloco-alts">
          <legend class="px-1 text-gray-600">Alternativas (deixe em branco as que não usar)</legend>
          ${CONFIG.LETRAS.map((l) => `
            <label class="flex items-center gap-2"><span class="w-5 font-semibold">${l})</span>
              <input name="alt_${l}" value="${esc(textoAlt(l))}" class="flex-1 border rounded-lg px-3 py-1.5"></label>`).join('')}
          <label class="flex items-center gap-2 pt-1"><span class="text-gray-600">Gabarito</span>
            <select name="gabarito" class="border rounded-lg px-3 py-1.5 bg-white">${opcoes(CONFIG.LETRAS, atual.gabarito, '—')}</select></label>
        </fieldset>

        <label class="sm:col-span-2"><span class="block text-gray-600 mb-1">Comentário para o gabarito</span>
          <textarea name="comentario" rows="3" class="w-full border rounded-lg px-3 py-2">${esc(atual.comentario)}</textarea></label>
      </form>`,
    acoes: `<button class="${classeBotao.secundario}" data-fechar-modal>Cancelar</button>
            <button class="${classeBotao.primario}" id="btn-salvar-questao">Salvar questão</button>`,
  });

  const form = corpo.querySelector('#form-questao');
  const prev = corpo.querySelector('#prev-img');
  const rodape = document.querySelector('#modal-root [data-acoes]');

  const aplicarImagem = async (file) => {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const dataUrl = await comprimirImagem(await fileParaDataUrl(file));
      imagemNova = { dataUrl };
      prev.src = dataUrl;
      prev.classList.remove('hidden');
    } catch (err) {
      toast(err.message, 'erro');
    }
  };
  form.imagem.addEventListener('change', () => aplicarImagem(form.imagem.files[0]));
  form.addEventListener('paste', (ev) => {
    const item = [...(ev.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (item) { ev.preventDefault(); aplicarImagem(item.getAsFile()); }
  });
  corpo.querySelector('#btn-remover-img').addEventListener('click', () => {
    imagemNova = 'remover';
    prev.classList.add('hidden');
    prev.removeAttribute('src');
    form.imagem.value = '';
  });
  form.area.addEventListener('change', () => {
    form.disciplina.innerHTML = opcoes(CONFIG.AREAS[form.area.value] || [], '', 'Selecione');
  });
  const ajustarTipo = () => corpo.querySelector('#bloco-alts').classList.toggle('opacity-50', form.tipo.value === 'Discursiva');
  form.tipo.addEventListener('change', ajustarTipo);
  ajustarTipo();

  rodape.querySelector('[data-fechar-modal]').addEventListener('click', fecharModal);
  rodape.querySelector('#btn-salvar-questao').addEventListener('click', async () => {
    const d = Object.fromEntries(new FormData(form));
    const alternativas = CONFIG.LETRAS.map((l) => ({ letra: l, texto: String(d[`alt_${l}`] || '').trim() })).filter((a) => a.texto);
    if (!d.area || !d.disciplina || !d.serie || !String(d.enunciado).trim()) {
      toast('Preencha área, disciplina, série e enunciado.', 'aviso');
      return;
    }
    if (d.tipo === 'Múltipla Escolha') {
      if (alternativas.length < 2) { toast('Informe pelo menos duas alternativas.', 'aviso'); return; }
      if (!d.gabarito || !alternativas.some((a) => a.letra === d.gabarito)) { toast('Escolha um gabarito entre as alternativas preenchidas.', 'aviso'); return; }
    }
    const registro = {
      ...atual,
      id: atual.id || gerarId('q'),
      area: d.area, disciplina: d.disciplina, serie: d.serie, descritor: d.descritor.trim(), dificuldade: d.dificuldade,
      tipo: d.tipo, tags: d.tags.trim(), enunciado: d.enunciado.trim(),
      alternativas: d.tipo === 'Discursiva' ? [] : alternativas,
      gabarito: d.tipo === 'Discursiva' ? '' : d.gabarito,
      comentario: d.comentario.trim(),
    };
    carregando(true, 'Salvando questão...');
    try {
      if (imagemNova === 'remover') {
        registro.imagem_file_id = '';
        registro.imagem_url = '';
      } else if (imagemNova?.dataUrl) {
        const enviada = await enviarImagem(imagemNova.dataUrl, `${registro.id}.jpg`);
        registro.imagem_file_id = enviada.fileId;
        registro.imagem_url = enviada.url;
      }
      const salvo = await api.saveQuestao(registro);
      const i = estado.questoes.findIndex((x) => x.id === salvo.id);
      if (i >= 0) estado.questoes[i] = salvo; else estado.questoes.unshift(salvo);
      fecharModal();
      toast('Questão salva no banco.', 'ok');
      renderFiltros(); renderLista();
    } catch (err) {
      toast(err.message, 'erro', 7000);
    } finally {
      carregando(false);
    }
  });
}

async function enviarImagem(dataUrl, nome) {
  const [cabecalho, base64] = dataUrl.split(',');
  if (base64.length > CONFIG.IMAGEM.maxBase64) throw new Error('Imagem muito grande mesmo após compressão.');
  const mimeType = cabecalho.match(/data:(.*?);/)[1];
  return api.uploadImagemQuestao(base64, mimeType, nome);
}

// --- Importação em lote + Tela de Revisão ---

function abrirImportacao() {
  estado.revisao = [];
  const corpo = abrirModal({
    titulo: 'Importar questões de documentos',
    largura: 'max-w-5xl',
    corpo: `
      <div id="imp-etapa1" class="space-y-4">
        <label class="dropzone flex flex-col items-center gap-2 border border-dashed border-gray-300 rounded-lg p-10 text-center cursor-pointer hover:border-gray-400" id="imp-drop">
          <input type="file" multiple accept=".docx,.pdf,.txt" class="hidden" id="imp-arquivos">
          <span class="text-gray-400">${icone('enviar', 'w-6 h-6')}</span>
          <p class="text-gray-800 text-sm">Arraste arquivos .docx, .pdf ou .txt, ou <span class="text-marca-700">escolha no computador</span></p>
          <p class="text-xs text-gray-500">As imagens dos arquivos .docx são extraídas e reduzidas automaticamente.</p>
        </label>
        <div class="text-sm text-gray-600 border-t border-gray-100 pt-4">
          <p class="font-medium text-gray-800 mb-1">Formato reconhecido</p>
          <p>Questões numeradas (<code>1.</code>, <code>01)</code>, <code>Questão 1</code>), alternativas <code>a)</code> a <code>e)</code>,
          e <code>Gabarito: B</code> ou <code>Resposta: B</code>. Também aceita um bloco final como <code>Gabarito: 1-A 2-C 3-B</code>.</p>
          <button type="button" class="${classeBotao.pequeno} mt-2" id="imp-modelo">${icone('baixar', 'w-3.5 h-3.5')}Baixar modelo de importação (.docx)</button>
        </div>
      </div>
      <div id="imp-etapa2" class="hidden"></div>`,
  });

  const drop = corpo.querySelector('#imp-drop');
  const input = corpo.querySelector('#imp-arquivos');
  input.addEventListener('change', () => processarArquivos([...input.files]));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('ativo'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('ativo'); }));
  drop.addEventListener('drop', (e) => processarArquivos([...e.dataTransfer.files]));
  corpo.querySelector('#imp-modelo').addEventListener('click', async () => {
    try {
      const blob = await gerarModeloDocx();
      baixarBlob(blob, 'Modelo_Importacao_Questoes.docx');
    } catch (err) {
      toast(err.message, 'erro');
    }
  });
}

async function processarArquivos(arquivos) {
  if (!arquivos.length) return;
  carregando(true, 'Lendo documentos...');
  const padrao = { disciplina: disciplinaPadrao(), serie: '', descritor: '', dificuldade: 'Médio', tags: '' };
  for (const arq of arquivos) {
    try {
      const { texto, imagens } = await lerArquivo(arq);
      const achadas = parseQuestoes(texto, imagens);
      if (!achadas.length) toast(`Nenhuma questão reconhecida em "${arq.name}".`, 'aviso', 6000);
      achadas.forEach((r) => {
        r.origem = arq.name;
        Object.assign(r.dados, padrao);
        estado.revisao.push(r);
      });
    } catch (err) {
      toast(`${arq.name}: ${err.message}`, 'erro', 7000);
    }
  }
  carregando(false);
  if (estado.revisao.length) renderRevisao();
}

function renderRevisao() {
  const etapa1 = document.querySelector('#imp-etapa1');
  const etapa2 = document.querySelector('#imp-etapa2');
  if (!etapa2) return;
  etapa1.classList.add('hidden');
  etapa2.classList.remove('hidden');
  const sel = estado.revisao.filter((r) => r.selecionada).length;

  etapa2.innerHTML = `
    <div class="sticky -top-5 -mt-5 pt-5 bg-white z-10 pb-3 border-b border-gray-200 mb-3 space-y-3">
      <p class="text-sm text-gray-600"><span class="tabular">${estado.revisao.length}</span> questões encontradas. Corrija o que for preciso, una trechos quebrados e descarte o que não for questão.</p>
      <div class="grid sm:grid-cols-3 lg:grid-cols-5 gap-2 text-xs text-gray-500 items-end border-y border-gray-100 py-3">
        <label>Disciplina<select data-lote="disciplina" class="w-full border rounded px-2 py-1 bg-white">${opcoes(disciplinasPermitidas(), '', '—')}</select></label>
        <label>Série<select data-lote="serie" class="w-full border rounded px-2 py-1 bg-white">${opcoes(CONFIG.SERIES, '', '—')}</select></label>
        <label>Descritor<input data-lote="descritor" class="w-full border rounded px-2 py-1"></label>
        <label>Dificuldade<select data-lote="dificuldade" class="w-full border rounded px-2 py-1 bg-white">${opcoes(CONFIG.DIFICULDADES, '', '—')}</select></label>
        <button class="${classeBotao.pequeno} justify-center" data-rev="aplicar-lote">Aplicar às selecionadas</button>
      </div>
      <div class="flex flex-wrap gap-2 justify-between items-center">
        <div class="flex gap-2">
          <button class="${classeBotao.pequeno}" data-rev="marcar-todas">Selecionar todas</button>
          <button class="${classeBotao.pequeno}" data-rev="desmarcar-todas">Desmarcar todas</button>
        </div>
        <button class="${classeBotao.primario}" data-rev="salvar" ${sel ? '' : 'disabled'}>Salvar ${sel} selecionada${sel === 1 ? '' : 's'}</button>
      </div>
    </div>
    <div class="space-y-3">${estado.revisao.map(cardRevisao).join('')}</div>`;

  etapa2.onclick = aoClicarRevisao;
  etapa2.oninput = aoEditarRevisao;
  etapa2.onchange = aoEditarRevisao;
}

function cardRevisao(r, i) {
  const d = r.dados;
  const alt = (l) => d.alternativas.find((a) => a.letra === l)?.texto || '';
  return `
  <div class="border border-gray-200 rounded-lg p-3 ${r.selecionada ? 'bg-white' : 'bg-gray-50 opacity-60'}" data-uid="${r.uid}">
    <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
      <label class="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" data-campo="selecionada" ${r.selecionada ? 'checked' : ''}>
        Questão ${r.numero} <span class="text-xs text-gray-400 font-normal">(${esc(r.origem || '')})</span>
      </label>
      <div class="flex flex-wrap gap-1.5">
        ${r.avisos.map((a) => etiqueta(a, 'aviso')).join('')}
        ${i > 0 ? `<button class="${classeBotao.pequeno}" data-rev="unir">Unir à anterior</button>` : ''}
        <button class="${classeBotao.pequeno}" data-rev="dividir" title="Separa o enunciado na posição do cursor">Dividir no cursor</button>
        <button class="${classeBotao.pequeno} !text-rose-700" data-rev="descartar">Descartar</button>
      </div>
    </div>
    <div class="grid md:grid-cols-2 gap-3 text-sm">
      <div class="space-y-2">
        <textarea data-campo="enunciado" rows="5" class="w-full border rounded-lg px-2 py-1.5">${esc(d.enunciado)}</textarea>
        ${d.imagemDataUrl ? `<div class="flex items-start gap-2"><img src="${d.imagemDataUrl}" class="max-h-32 border rounded" alt="Imagem extraída"><button class="${classeBotao.pequeno}" data-rev="remover-img">Remover imagem</button></div>` : ''}
        <textarea data-campo="comentario" rows="2" placeholder="Comentário para o gabarito" class="w-full border rounded-lg px-2 py-1.5">${esc(d.comentario)}</textarea>
      </div>
      <div class="space-y-1.5">
        ${CONFIG.LETRAS.map((l) => `<label class="flex items-center gap-2"><span class="w-4 font-semibold">${l}</span>
          <input data-alt="${l}" value="${esc(alt(l))}" class="flex-1 border rounded px-2 py-1"></label>`).join('')}
        <div class="grid grid-cols-2 gap-2 pt-1 text-xs">
          <label>Gabarito<select data-campo="gabarito" class="w-full border rounded px-2 py-1 bg-white">${opcoes(CONFIG.LETRAS, d.gabarito, '—')}</select></label>
          <label>Tipo<select data-campo="tipo" class="w-full border rounded px-2 py-1 bg-white">${opcoes(CONFIG.TIPOS, d.tipo, null)}</select></label>
          <label>Disciplina<select data-campo="disciplina" class="w-full border rounded px-2 py-1 bg-white">${opcoes(disciplinasPermitidas(), d.disciplina, '—')}</select></label>
          <label>Série<select data-campo="serie" class="w-full border rounded px-2 py-1 bg-white">${opcoes(CONFIG.SERIES, d.serie, '—')}</select></label>
          <label>Descritor<input data-campo="descritor" value="${esc(d.descritor)}" class="w-full border rounded px-2 py-1"></label>
          <label>Dificuldade<select data-campo="dificuldade" class="w-full border rounded px-2 py-1 bg-white">${opcoes(CONFIG.DIFICULDADES, d.dificuldade, null)}</select></label>
        </div>
      </div>
    </div>
  </div>`;
}

function itemRevisao(el) {
  const card = el.closest('[data-uid]');
  if (!card) return [null, -1];
  const i = estado.revisao.findIndex((r) => r.uid === card.dataset.uid);
  return [estado.revisao[i], i, card];
}

function aoEditarRevisao(e) {
  const [r] = itemRevisao(e.target);
  if (!r) return;
  const { campo, alt } = e.target.dataset;
  if (campo === 'selecionada') {
    r.selecionada = e.target.checked;
    renderRevisao();
  } else if (campo) {
    r.dados[campo] = e.target.value;
  } else if (alt) {
    const lista = r.dados.alternativas.filter((a) => a.letra !== alt);
    if (e.target.value.trim()) lista.push({ letra: alt, texto: e.target.value });
    r.dados.alternativas = lista.sort((a, b) => a.letra.localeCompare(b.letra));
  }
}

async function aoClicarRevisao(e) {
  const btn = e.target.closest('[data-rev]');
  if (!btn) return;
  const acao = btn.dataset.rev;
  const [r, i, card] = itemRevisao(btn);

  if (acao === 'aplicar-lote') {
    const lote = {};
    document.querySelectorAll('[data-lote]').forEach((el) => { if (el.value.trim()) lote[el.dataset.lote] = el.value.trim(); });
    estado.revisao.filter((x) => x.selecionada).forEach((x) => Object.assign(x.dados, lote));
    renderRevisao();
    toast('Valores aplicados às questões selecionadas.', 'ok');
  } else if (acao === 'marcar-todas' || acao === 'desmarcar-todas') {
    estado.revisao.forEach((x) => { x.selecionada = acao === 'marcar-todas'; });
    renderRevisao();
  } else if (acao === 'descartar' && r) {
    estado.revisao.splice(i, 1);
    renderRevisao();
  } else if (acao === 'remover-img' && r) {
    r.dados.imagemDataUrl = '';
    renderRevisao();
  } else if (acao === 'unir' && r && i > 0) {
    const ant = estado.revisao[i - 1].dados;
    ant.enunciado = `${ant.enunciado}\n${r.dados.enunciado}`.trim();
    if (!ant.alternativas.length) ant.alternativas = r.dados.alternativas;
    ant.gabarito ||= r.dados.gabarito;
    ant.comentario = [ant.comentario, r.dados.comentario].filter(Boolean).join('\n');
    ant.imagemDataUrl ||= r.dados.imagemDataUrl;
    ant.tipo = ant.alternativas.length >= 2 ? 'Múltipla Escolha' : ant.tipo;
    estado.revisao.splice(i, 1);
    renderRevisao();
  } else if (acao === 'dividir' && r) {
    const area = card.querySelector('[data-campo="enunciado"]');
    const pos = area.selectionStart;
    if (!pos || pos >= area.value.length) {
      toast('Clique dentro do enunciado no ponto onde deseja dividir.', 'aviso');
      return;
    }
    r.dados.enunciado = area.value.slice(0, pos).trim();
    const nova = {
      uid: gerarId('rev'), numero: `${r.numero}b`, origem: r.origem, selecionada: true, avisos: [],
      dados: { ...r.dados, enunciado: area.value.slice(pos).trim(), alternativas: [], gabarito: '', comentario: '', imagemDataUrl: '', tipo: 'Discursiva' },
    };
    estado.revisao.splice(i + 1, 0, nova);
    renderRevisao();
  } else if (acao === 'salvar') {
    await salvarRevisao();
  }
}

async function salvarRevisao() {
  const selecionadas = estado.revisao.filter((r) => r.selecionada);
  const invalidas = selecionadas.filter((r) => !r.dados.enunciado.trim() || !r.dados.disciplina || !r.dados.serie);
  if (invalidas.length) {
    toast(`${invalidas.length} questão(ões) sem enunciado, disciplina ou série. Use "Aplicar às selecionadas" ou corrija os cards.`, 'aviso', 7000);
    return;
  }
  carregando(true, 'Enviando questões e imagens...');
  try {
    const registros = [];
    for (const r of selecionadas) {
      const d = r.dados;
      const alternativas = d.alternativas.filter((a) => a.texto.trim()).map((a) => ({ letra: a.letra, texto: a.texto.trim() }));
      const tipo = d.tipo === 'Múltipla Escolha' && alternativas.length >= 2 ? 'Múltipla Escolha' : 'Discursiva';
      const reg = {
        id: gerarId('q'), area: areaDaDisciplina(d.disciplina), disciplina: d.disciplina, serie: d.serie, descritor: d.descritor || '',
        dificuldade: d.dificuldade || 'Médio', tipo, tags: d.tags || '',
        enunciado: d.enunciado.trim(), imagem_file_id: '', imagem_url: '',
        alternativas: tipo === 'Discursiva' ? [] : alternativas,
        gabarito: tipo === 'Discursiva' ? '' : d.gabarito || '', comentario: (d.comentario || '').trim(),
      };
      if (d.imagemDataUrl) {
        try {
          const img = await enviarImagem(d.imagemDataUrl, `${reg.id}.jpg`);
          reg.imagem_file_id = img.fileId;
          reg.imagem_url = img.url;
        } catch (err) {
          toast(`Imagem da questão ${r.numero} não enviada: ${err.message}`, 'aviso', 6000);
        }
      }
      registros.push(reg);
    }
    await api.bulkSaveQuestoes(registros);
    toast(`${registros.length} questão(ões) salvas no banco.`, 'ok');
    fecharModal();
    await carregarQuestoes();
  } catch (err) {
    toast(err.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
}
