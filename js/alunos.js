// Turmas: lista oficial de alunos, atributos pedagógicos, transferências,
// atualização pela lista da secretaria, virada de ano e histórico.
// Professores e PCAs consultam; só a Coordenação altera (o servidor confere o perfil).

import { api, usuarioAtual } from './api.js';
import { CONFIG } from './config.js';
import {
  esc, toast, carregando, confirmar, abrirModal, fecharModal, classeBotao, formatarDataHora, avisarAlunosAtualizados,
  etiqueta, aviso,
} from './ui.js';
import { icone } from './icones.js';
import { carregarScript } from './doc-importer.js';
import { parseTabela, mapearRegistros, sugerirDestino, normalizarNome, normalizarTurma } from './sync-engine.js';

const estado = {
  alunos: [],
  turmas: [],
  anoLetivo: CONFIG.ESCOLA.anoLetivo,
  filtros: { turma: '', status: 'Ativo', baixaVisao: false, busca: '' },
  importacao: null, // { registros, arquivo, opcoes, previa }
};

let raiz;

const TOM_STATUS = { Ativo: 'ok', Transferido: 'erro', Inativo: 'neutro', Egresso: 'neutro' };
const FILTROS_STATUS = [['Ativo', 'Ativos'], ['Transferido', 'Transferidos'], ['Egresso', 'Egressos'], ['', 'Todos']];
const ORIGENS = { site: 'Site', pasta_drive: 'Pasta do Drive', manual: 'Transferência', virada_ano: 'Virada de ano' };
const rotuloCampo = 'block text-xs text-gray-500 mb-1';
const campo = 'w-full px-3 py-2 text-sm';

const turmasAtivas = () => estado.turmas.filter((t) => t.ativa)
  .sort((a, b) => a.nome_turma.localeCompare(b.nome_turma, 'pt-BR', { numeric: true }));
const ehCoordenacao = () => usuarioAtual()?.perfil === 'Coordenacao';
const alunoPorMatricula = (m) => estado.alunos.find((a) => a.matricula === String(m));

// --- Inicialização e carga ---

export function iniciarAlunos() {
  raiz = document.getElementById('view-alunos');
  const coord = ehCoordenacao();
  raiz.innerHTML = `
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <h1 class="text-lg font-semibold text-gray-900 mr-auto">${coord ? 'Turmas e sincronização' : 'Turmas'} <span id="al-ano" class="ml-1 text-sm font-normal text-gray-500 tabular"></span>
        ${coord ? '' : '<span class="block text-sm font-normal text-gray-500">Consulta. Alterações na lista são feitas pela Coordenação.</span>'}</h1>
      ${coord ? `<button class="${classeBotao.discreto}" data-al="diretores">${icone('alunos')}Diretores de turma</button>
      <button class="${classeBotao.discreto}" data-al="logs">${icone('historico')}Histórico</button>
      <button class="${classeBotao.discreto}" data-al="virada">${icone('calendario')}Virada de ano</button>
      <button class="${classeBotao.discreto}" data-al="pasta">${icone('pasta')}Verificar pasta do Drive</button>
      <button class="${classeBotao.secundario}" data-al="novo-aluno">${icone('novoAluno')}Novo aluno</button>
      <button class="${classeBotao.primario}" data-al="importar">${icone('enviar')}Atualizar lista</button>` : ''}
    </div>
    <div class="grid lg:grid-cols-[220px_1fr] gap-6 items-start">
      <aside class="lg:sticky lg:top-20" id="al-turmas"></aside>
      <section class="min-w-0 space-y-3">
        <div class="flex flex-wrap items-center gap-2 text-sm" id="al-filtros"></div>
        <div class="bg-white border border-gray-200 rounded-lg overflow-x-auto" id="al-tabela"></div>
      </section>
    </div>`;

  raiz.addEventListener('click', aoClicar);
  raiz.addEventListener('change', aoAlterar);
  raiz.addEventListener('input', (e) => {
    if (e.target.id === 'al-busca') { estado.filtros.busca = e.target.value; renderTabela(); }
  });
  carregar();
  return { aoMostrar: () => {} };
}

export async function carregar() {
  carregando(true, 'Carregando alunos e turmas...');
  try {
    const [alunos, turmas, config] = await Promise.all([api.listAlunos(), api.listTurmas(), api.getConfig()]);
    estado.alunos = alunos;
    estado.turmas = turmas;
    estado.anoLetivo = Number(config.ANO_LETIVO_ATUAL) || estado.anoLetivo;
  } catch (e) {
    toast(e.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
  renderTudo();
}

function renderTudo() {
  renderTurmas();
  renderFiltros();
  renderTabela();
}

// --- Renderização ---

function renderTurmas() {
  const contar = (turma) => estado.alunos.filter((a) => a.status === 'Ativo' && (!turma || a.turma_atual === turma)).length;
  const item = (valor, rotulo, detalhe, n) => {
    const ativo = estado.filtros.turma === valor;
    return `<button data-al="filtrar-turma" data-turma="${esc(valor)}" class="w-full flex justify-between items-center gap-2 px-2.5 py-1.5 rounded-md text-sm text-left ${ativo ? 'bg-marca-50 text-marca-800 font-medium' : 'text-gray-700 hover:bg-gray-100'}">
      <span class="truncate">${esc(rotulo)}${detalhe ? ` <span class="font-normal text-xs ${ativo ? 'text-marca-600' : 'text-gray-400'}">${esc(detalhe)}</span>` : ''}</span>
      <span class="text-xs tabular ${ativo ? 'text-marca-700' : 'text-gray-400'}">${n}</span>
    </button>`;
  };
  raiz.querySelector('#al-ano').textContent = String(estado.anoLetivo);
  raiz.querySelector('#al-turmas').innerHTML = `
    <div class="flex items-center justify-between px-2.5 mb-1">
      <p class="text-xs font-medium text-gray-500">Turmas</p>
      <button data-al="nova-turma" ${ehCoordenacao() ? '' : 'hidden'} class="text-gray-400 hover:text-gray-900 p-0.5 rounded" title="Nova turma" aria-label="Nova turma">${icone('mais', 'w-3.5 h-3.5')}</button>
    </div>
    <nav class="space-y-0.5">
      ${item('', 'Todas', '', contar(''))}
      ${turmasAtivas().map((t) => item(t.nome_turma, t.nome_turma, t.diretor_turma_nome ? `DT: ${t.diretor_turma_nome.split(' ')[0]}` : t.turno, contar(t.nome_turma))).join('')}
    </nav>
    ${!estado.turmas.length ? '<p class="text-xs text-gray-500 px-2.5 mt-2">Nenhuma turma ainda. Use Atualizar lista.</p>' : ''}`;
}

function renderFiltros() {
  const f = estado.filtros;
  raiz.querySelector('#al-filtros').innerHTML = `
    <label class="relative flex-1 min-w-[220px]">
      <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400">${icone('busca')}</span>
      <input id="al-busca" type="search" value="${esc(f.busca)}" placeholder="Buscar por nome ou matrícula" aria-label="Buscar aluno" class="w-full pl-8 pr-3 py-1.5">
    </label>
    <div class="inline-flex rounded-md border border-gray-200 bg-white p-0.5" role="group" aria-label="Situação">
      ${FILTROS_STATUS.map(([v, r]) => `<button data-al="filtrar-status" data-status="${v}" aria-pressed="${f.status === v}" class="px-2.5 py-1 rounded text-sm ${f.status === v ? 'bg-gray-100 text-gray-900 font-medium' : 'text-gray-500 hover:text-gray-900'}">${r}</button>`).join('')}
    </div>
    <label class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border bg-white cursor-pointer select-none ${f.baixaVisao ? 'border-marca-300 text-marca-800' : 'border-gray-200 text-gray-600'}">
      <input type="checkbox" data-filtro="baixaVisao" class="sr-only" ${f.baixaVisao ? 'checked' : ''}>${icone('olho', 'w-3.5 h-3.5')}Baixa visão
    </label>`;
}

function alunosFiltrados() {
  const f = estado.filtros;
  const termo = normalizarNome(f.busca);
  return estado.alunos
    .filter((a) => (!f.turma || a.turma_atual === f.turma)
      && (!f.status || a.status === f.status)
      && (!f.baixaVisao || a.baixa_visao)
      && (!termo || a.nome_normalizado.includes(termo) || a.matricula.includes(f.busca.trim())))
    .sort((a, b) => a.turma_atual.localeCompare(b.turma_atual, 'pt-BR', { numeric: true }) || a.nome.localeCompare(b.nome, 'pt-BR'));
}

function renderTabela() {
  const lista = alunosFiltrados();
  const opcoesTurma = turmasAtivas().map((t) => `<option value="${esc(t.nome_turma)}">${esc(t.nome_turma)}</option>`).join('');
  const th = 'px-3 py-2 font-medium';
  if (!ehCoordenacao()) { renderTabelaConsulta(lista, th); return; }
  raiz.querySelector('#al-tabela').innerHTML = `
    <table class="w-full text-sm">
      <thead class="text-left text-xs text-gray-500 border-b border-gray-200">
        <tr><th class="${th}">Matrícula</th><th class="${th}">Nome</th><th class="${th}">Turma</th><th class="${th}">Situação</th>
        <th class="${th} text-center" title="Baixa visão: prioridade nas fileiras da frente">Baixa visão</th><th class="${th}">Desempenho</th>
        <th class="${th}">Restrições</th><th class="${th}">Mover para</th><th class="${th}"><span class="sr-only">Editar</span></th></tr>
      </thead>
      <tbody class="divide-y divide-gray-100">
        ${lista.map((a) => `
        <tr class="hover:bg-gray-50" data-matricula="${esc(a.matricula)}">
          <td class="px-3 py-2 tabular text-xs ${a.matricula.startsWith('SEM-') ? 'text-amber-700' : 'text-gray-500'}" ${a.matricula.startsWith('SEM-') ? 'title="Matrícula provisória"' : ''}>${esc(a.matricula)}</td>
          <td class="px-3 py-2 text-gray-900">${esc(a.nome)}</td>
          <td class="px-3 py-2 text-gray-600 whitespace-nowrap">${esc(a.turma_atual)}</td>
          <td class="px-3 py-2">${etiqueta(a.status, TOM_STATUS[a.status])}</td>
          <td class="px-3 py-2 text-center"><input type="checkbox" data-campo="baixa_visao" ${a.baixa_visao ? 'checked' : ''} aria-label="Baixa visão"></td>
          <td class="px-3 py-2"><select data-campo="desempenho" aria-label="Desempenho" class="px-1.5 py-0.5 text-xs">
            ${CONFIG.NIVEIS.map((n) => `<option value="${n}" ${a.desempenho === n ? 'selected' : ''}>${CONFIG.ROTULO_NIVEL[n]}</option>`).join('')}</select></td>
          <td class="px-3 py-2"><button data-al="editar" class="text-xs ${a.restricoes.length ? 'text-gray-700 hover:underline' : 'text-gray-400 hover:text-gray-700'}">${a.restricoes.length ? `${a.restricoes.length} ${a.restricoes.length === 1 ? 'colega' : 'colegas'}` : 'Nenhuma'}</button></td>
          <td class="px-3 py-2"><select data-destino aria-label="Mover para outra turma" class="px-1.5 py-0.5 text-xs text-gray-500 max-w-[110px]"><option value="">Escolher</option>${opcoesTurma}</select></td>
          <td class="px-2 py-2 text-right"><button data-al="editar" class="p-1 rounded text-gray-400 hover:text-gray-900 hover:bg-gray-100" title="Editar aluno" aria-label="Editar ${esc(a.nome)}">${icone('editar', 'w-3.5 h-3.5')}</button></td>
        </tr>`).join('') || `<tr><td colspan="9" class="px-3 py-10 text-center text-sm text-gray-500">${estado.alunos.length ? 'Nenhum aluno com esses filtros.' : 'Nenhum aluno cadastrado. Use <b class="font-medium text-gray-700">Atualizar lista</b> para importar a lista da secretaria.'}</td></tr>`}
      </tbody>
    </table>
    <p class="px-3 py-2 border-t border-gray-100 text-xs text-gray-500 tabular">${lista.length} ${lista.length === 1 ? 'aluno' : 'alunos'}</p>`;
}

function renderTabelaConsulta(lista, th) {
  raiz.querySelector('#al-tabela').innerHTML = `
    <table class="w-full text-sm">
      <thead class="text-left text-xs text-gray-500 border-b border-gray-200">
        <tr><th class="${th}">Matrícula</th><th class="${th}">Nome</th><th class="${th}">Turma</th><th class="${th}">Situação</th>
        <th class="${th}">Baixa visão</th><th class="${th}">Desempenho</th></tr>
      </thead>
      <tbody class="divide-y divide-gray-100">
        ${lista.map((a) => `
        <tr>
          <td class="px-3 py-2 tabular text-xs text-gray-500">${esc(a.matricula)}</td>
          <td class="px-3 py-2 text-gray-900">${esc(a.nome)}</td>
          <td class="px-3 py-2 text-gray-600 whitespace-nowrap">${esc(a.turma_atual)}</td>
          <td class="px-3 py-2">${etiqueta(a.status, TOM_STATUS[a.status])}</td>
          <td class="px-3 py-2 text-gray-600">${a.baixa_visao ? 'Sim' : ''}</td>
          <td class="px-3 py-2 text-gray-600">${esc(CONFIG.ROTULO_NIVEL[a.desempenho] || '')}</td>
        </tr>`).join('') || '<tr><td colspan="6" class="px-3 py-10 text-center text-sm text-gray-500">Nenhum aluno com esses filtros.</td></tr>'}
      </tbody>
    </table>
    <p class="px-3 py-2 border-t border-gray-100 text-xs text-gray-500 tabular">${lista.length} ${lista.length === 1 ? 'aluno' : 'alunos'}</p>`;
}

// --- Eventos ---

async function aoAlterar(e) {
  const t = e.target;
  if (t.dataset.filtro) {
    estado.filtros[t.dataset.filtro] = t.type === 'checkbox' ? t.checked : t.value;
    renderFiltros();
    renderTabela();
    return;
  }
  const linha = t.closest('[data-matricula]');
  if (linha && t.hasAttribute('data-destino')) {
    const destino = t.value;
    t.value = '';
    if (destino) await transferir(alunoPorMatricula(linha.dataset.matricula), destino);
    return;
  }
  if (linha && t.dataset.campo) {
    const a = alunoPorMatricula(linha.dataset.matricula);
    const valor = t.type === 'checkbox' ? t.checked : t.value;
    await salvarAluno({ ...a, [t.dataset.campo]: valor }, 'Alteração salva.');
  }
}

async function aoClicar(e) {
  const btn = e.target.closest('[data-al]');
  if (!btn) return;
  const acao = btn.dataset.al;
  const linha = btn.closest('[data-matricula]');
  const aluno = linha ? alunoPorMatricula(linha.dataset.matricula) : null;

  switch (acao) {
    case 'filtrar-turma':
      estado.filtros.turma = btn.dataset.turma;
      renderTurmas();
      renderTabela();
      break;
    case 'filtrar-status':
      estado.filtros.status = btn.dataset.status;
      renderFiltros();
      renderTabela();
      break;
    case 'recarregar': await carregar(); break;
    case 'editar': abrirEdicao(aluno); break;
    case 'novo-aluno': abrirEdicao(null); break;
    case 'nova-turma': abrirNovaTurma(); break;
    case 'diretores': abrirDiretores(); break;
    case 'importar': abrirImportacao(); break;
    case 'pasta': await rodarPasta(); break;
    case 'virada': abrirVirada(); break;
    case 'logs': await abrirLogs(); break;
    default: break;
  }
}

async function salvarAluno(aluno, mensagem = 'Aluno salvo.') {
  carregando(true, 'Salvando...');
  try {
    const salvo = await api.saveAluno(aluno);
    const i = estado.alunos.findIndex((a) => a.matricula === salvo.matricula);
    if (i >= 0) estado.alunos[i] = salvo; else estado.alunos.push(salvo);
    toast(mensagem, 'ok', 2500);
    avisarAlunosAtualizados();
    renderTudo();
    return salvo;
  } catch (err) {
    toast(err.message, 'erro', 7000);
    renderTabela();
    return null;
  } finally {
    carregando(false);
  }
}

async function transferir(aluno, destino) {
  if (destino === aluno.turma_atual && aluno.status === 'Ativo') { toast('O aluno já está nessa turma.', 'aviso'); return; }
  if (!(await confirmar(`Mover ${aluno.nome} de ${aluno.turma_atual} para ${destino}?\n\nA carteira na turma antiga será liberada. Baixa visão, desempenho e restrições continuam como estão.`))) return;
  carregando(true, 'Transferindo...');
  try {
    const r = await api.transferirAluno(aluno.matricula, destino);
    toast(`${aluno.nome} agora está no ${destino}.${r.espelhosAtualizados ? ' Carteira antiga liberada.' : ''}`, 'ok');
    avisarAlunosAtualizados();
    await carregar();
  } catch (err) {
    toast(err.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
}

// --- Edição / cadastro individual ---

function abrirEdicao(aluno) {
  const novo = !aluno;
  const a = aluno || {
    matricula: '', nome: '', turma_atual: estado.filtros.turma || '', ano_letivo: estado.anoLetivo, status: 'Ativo',
    baixa_visao: false, desempenho: 'Medio', restricoes: [], observacoes: '', historico: [],
  };
  const colegas = estado.alunos.filter((x) => x.status === 'Ativo' && x.turma_atual === a.turma_atual && x.matricula !== a.matricula)
    .sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'));
  // conflito vale se qualquer um dos dois registrou o outro
  const emConflito = (x) => a.restricoes.includes(x.matricula) || x.restricoes.includes(a.matricula);

  const corpo = abrirModal({
    titulo: novo ? 'Novo aluno' : esc(a.nome),
    largura: 'max-w-2xl',
    corpo: `
      <form id="form-aluno" class="grid sm:grid-cols-2 gap-4 text-sm">
        <label class="sm:col-span-2"><span class="${rotuloCampo}">Nome completo</span><input name="nome" required value="${esc(a.nome)}" class="${campo}"></label>
        <label><span class="${rotuloCampo}">Matrícula${novo ? ' (opcional)' : ''}</span>
          <input name="matricula" value="${esc(a.matricula)}" ${novo ? 'placeholder="Sem matrícula, uma provisória é criada"' : 'readonly'} class="${campo} tabular ${novo ? '' : 'bg-gray-50 text-gray-500'}"></label>
        <label><span class="${rotuloCampo}">Turma</span>
          <select name="turma_atual" ${novo ? '' : 'disabled'} class="${campo} ${novo ? '' : 'bg-gray-50 text-gray-500'}">
            <option value="">Selecione</option>${turmasAtivas().map((t) => `<option ${t.nome_turma === a.turma_atual ? 'selected' : ''}>${esc(t.nome_turma)}</option>`).join('')}
            ${a.turma_atual && !turmasAtivas().some((t) => t.nome_turma === a.turma_atual) ? `<option selected>${esc(a.turma_atual)}</option>` : ''}
          </select>
          ${novo ? '' : '<span class="block text-xs text-gray-400 mt-1">Para trocar de turma, use a coluna Mover para.</span>'}</label>
        <label><span class="${rotuloCampo}">Situação</span><select name="status" class="${campo}">
          ${CONFIG.STATUS_ALUNO.map((s) => `<option ${s === a.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label><span class="${rotuloCampo}">Desempenho</span><select name="desempenho" class="${campo}">
          ${CONFIG.NIVEIS.map((n) => `<option value="${n}" ${n === a.desempenho ? 'selected' : ''}>${CONFIG.ROTULO_NIVEL[n]}</option>`).join('')}</select></label>
        <label class="sm:col-span-2 flex items-center gap-2 text-gray-700"><input type="checkbox" name="baixa_visao" ${a.baixa_visao ? 'checked' : ''}> Baixa visão (senta nas fileiras da frente)</label>
        <fieldset class="sm:col-span-2">
          <legend class="${rotuloCampo}">Não sentar perto de</legend>
          ${colegas.length ? `<div class="grid sm:grid-cols-2 gap-x-3 gap-y-1 max-h-48 overflow-y-auto border border-gray-200 rounded-md p-2.5">${colegas.map((x) => `
            <label class="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" name="restricao" value="${esc(x.matricula)}" ${emConflito(x) ? 'checked' : ''}> ${esc(x.nome)}</label>`).join('')}</div>`
            : '<p class="text-xs text-gray-500">Escolha a turma e salve para ver os colegas.</p>'}
        </fieldset>
        <label class="sm:col-span-2"><span class="${rotuloCampo}">Observações</span><textarea name="observacoes" rows="2" class="${campo}">${esc(a.observacoes)}</textarea></label>
        ${a.historico.length ? `<div class="sm:col-span-2 text-xs text-gray-600">
          <p class="${rotuloCampo}">Turmas anteriores</p>
          <ul class="space-y-0.5 tabular">${a.historico.map((h) => `<li>${esc(h.turma)} · ${esc(h.ano_letivo)} <span class="text-gray-400">até ${esc(formatarDataHora(h.ate))}</span></li>`).join('')}</ul></div>` : ''}
      </form>`,
    acoes: `<button class="${classeBotao.secundario}" id="al-cancelar">Cancelar</button><button class="${classeBotao.primario}" id="al-salvar">Salvar</button>`,
  });

  document.getElementById('al-cancelar').addEventListener('click', fecharModal);
  document.getElementById('al-salvar').addEventListener('click', async () => {
    const f = corpo.querySelector('#form-aluno');
    const nome = f.nome.value.replace(/\s+/g, ' ').trim();
    const turma = novo ? f.turma_atual.value : a.turma_atual;
    if (!nome || !turma) { toast('Informe nome e turma.', 'aviso'); return; }
    let matricula = f.matricula.value.trim();
    if (novo) {
      if (!matricula) matricula = `SEM-${normalizarNome(nome).replace(/ /g, '').slice(0, 12)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      if (alunoPorMatricula(matricula)) { toast('Já existe aluno com essa matrícula.', 'aviso'); return; }
    }
    const marcados = [...f.querySelectorAll('[name="restricao"]:checked')].map((x) => x.value);
    const desmarcados = [...f.querySelectorAll('[name="restricao"]:not(:checked)')].map((x) => x.value);
    const registro = {
      ...a, matricula, nome, turma_atual: turma, status: f.status.value, desempenho: f.desempenho.value,
      baixa_visao: f.baixa_visao.checked, observacoes: f.observacoes.value.trim(),
      restricoes: [...new Set([...a.restricoes.filter((m) => !desmarcados.includes(m)), ...marcados])],
      ano_letivo: a.ano_letivo || estado.anoLetivo,
    };
    // Desmarcar um par registrado no colega também remove o registro do outro lado
    const colegasAlterar = colegas.filter((x) => desmarcados.includes(x.matricula) && x.restricoes.includes(a.matricula));
    fecharModal();
    const salvo = await salvarAluno(registro);
    if (salvo) for (const x of colegasAlterar) await salvarAluno({ ...x, restricoes: x.restricoes.filter((m) => m !== a.matricula) }, 'Restrição removida.');
  });
}

// Diretor(a) de turma: vê e organiza o Espelho de Sala só das turmas que dirige.
async function abrirDiretores() {
  carregando(true, 'Carregando professores...');
  let pessoas = [];
  try {
    pessoas = (await api.listUsuarios()).filter((u) => u.ativo && ['Professor', 'PCA'].includes(u.perfil))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  } catch (e) {
    toast(e.message, 'erro', 7000);
    return;
  } finally {
    carregando(false);
  }
  const turmas = turmasAtivas();
  const opcoesPessoas = (sel) => `<option value="">Sem diretor(a)</option>${pessoas.map((u) => `<option value="${esc(u.id)}" ${u.id === sel ? 'selected' : ''}>${esc(u.nome)} · ${esc(u.disciplina || u.area)}</option>`).join('')}`;
  const corpo = abrirModal({
    titulo: 'Diretores de turma',
    largura: 'max-w-xl',
    corpo: `<div class="text-sm space-y-3">
      <p class="text-gray-600">O Espelho de Sala de cada turma aparece só para o(a) diretor(a) dela e para a Coordenação. Uma pessoa pode dirigir mais de uma turma.</p>
      ${turmas.length ? `<div class="border border-gray-200 rounded-lg divide-y divide-gray-100">${turmas.map((t) => `
        <label class="flex items-center gap-3 px-3 py-2">
          <span class="w-16 font-medium text-gray-900">${esc(t.nome_turma)}</span>
          <select data-turma="${esc(t.id_turma)}" class="flex-1 px-2.5 py-1.5">${opcoesPessoas(t.diretor_turma_id)}</select>
        </label>`).join('')}</div>` : '<p class="text-gray-500">Nenhuma turma ativa.</p>'}
      <p class="text-xs text-gray-500">Na virada do ano as turmas novas começam sem diretor(a): defina de novo no início do ano letivo.</p>
    </div>`,
    acoes: `<button class="${classeBotao.secundario}" data-fechar>Cancelar</button><button class="${classeBotao.primario}" id="dt-salvar">Salvar</button>`,
  });
  document.querySelector('#modal-root [data-acoes] [data-fechar]').addEventListener('click', fecharModal);
  document.getElementById('dt-salvar').addEventListener('click', async () => {
    const mapa = Object.fromEntries([...corpo.querySelectorAll('select[data-turma]')].map((s) => [s.dataset.turma, s.value]));
    carregando(true, 'Salvando diretores de turma...');
    try {
      const r = await api.definirDiretoresTurma(mapa);
      fecharModal();
      toast(r.alteradas ? `Diretores de turma salvos (${r.alteradas} ${r.alteradas === 1 ? 'turma alterada' : 'turmas alteradas'}).` : 'Nada mudou.', 'ok');
      avisarAlunosAtualizados();
      await carregar();
    } catch (err) {
      toast(err.message, 'erro', 7000);
    } finally {
      carregando(false);
    }
  });
}

function abrirNovaTurma() {
  const corpo = abrirModal({
    titulo: 'Nova turma',
    largura: 'max-w-md',
    corpo: `<form id="form-turma" class="grid grid-cols-2 gap-4 text-sm">
      <label class="col-span-2"><span class="${rotuloCampo}">Nome da turma</span><input name="nome" placeholder="Ex.: 1º B" class="${campo}"></label>
      <label><span class="${rotuloCampo}">Série</span><select name="serie" class="${campo}">${CONFIG.SERIES.map((s) => `<option>${s}</option>`).join('')}</select></label>
      <label><span class="${rotuloCampo}">Turno</span><select name="turno" class="${campo}">${CONFIG.TURNOS.map((t) => `<option>${t}</option>`).join('')}</select></label>
      <label><span class="${rotuloCampo}">Ano letivo</span><input name="ano" type="number" value="${estado.anoLetivo}" class="${campo} tabular"></label>
    </form>`,
    acoes: `<button class="${classeBotao.secundario}" data-fechar>Cancelar</button><button class="${classeBotao.primario}" id="turma-salvar">Criar turma</button>`,
  });
  document.querySelector('#modal-root [data-acoes] [data-fechar]').addEventListener('click', fecharModal);
  document.getElementById('turma-salvar').addEventListener('click', async () => {
    const f = corpo.querySelector('#form-turma');
    const nome = normalizarTurma(f.nome.value);
    if (!nome) { toast('Informe o nome da turma.', 'aviso'); return; }
    carregando(true, 'Criando turma...');
    try {
      await api.saveTurma({ nome_turma: nome, serie: f.serie.value, turno: f.turno.value, ano_letivo: Number(f.ano.value), ativa: true });
      fecharModal();
      toast(`Turma ${nome} criada.`, 'ok');
      avisarAlunosAtualizados();
      await carregar();
    } catch (err) {
      toast(err.message, 'erro');
    } finally {
      carregando(false);
    }
  });
}

// --- Importação da lista oficial com prévia de diff ---

function abrirImportacao() {
  estado.importacao = null;
  const corpo = abrirModal({
    titulo: 'Atualizar lista de alunos',
    largura: 'max-w-4xl',
    corpo: `
      <div class="grid md:grid-cols-2 gap-5 text-sm">
        <div class="space-y-3">
          <label class="dropzone flex flex-col items-center gap-1.5 border border-dashed border-gray-300 rounded-lg p-6 text-center cursor-pointer hover:border-gray-400" id="imp-drop">
            <input type="file" accept=".xlsx,.xls,.csv,.txt,.tsv" class="hidden" id="imp-arquivo">
            <span class="text-gray-400">${icone('enviar', 'w-5 h-5')}</span>
            <p class="text-gray-800">Arraste a planilha ou <span class="text-marca-700">escolha o arquivo</span></p>
            <p class="text-xs text-gray-500" id="imp-nome">.xlsx ou .csv exportado do SIGE ou do Professor Online</p>
          </label>
          <label class="block"><span class="${rotuloCampo}">Ou cole a lista copiada do Excel</span>
            <textarea id="imp-texto" rows="6" class="w-full px-3 py-2 font-mono text-xs" placeholder="Matrícula;Nome;Turma;Situação&#10;2026001;Maria Eduarda Lima;1º A;Matriculado"></textarea></label>
        </div>
        <div class="space-y-4">
          <label class="block"><span class="${rotuloCampo}">Turma, se a lista não tiver essa coluna</span>
            <select id="imp-turma" class="${campo}"><option value="">Nenhuma</option>
              ${turmasAtivas().map((t) => `<option>${esc(t.nome_turma)}</option>`).join('')}</select></label>
          <label class="flex items-start gap-2">
            <input type="checkbox" id="imp-completo" class="mt-0.5">
            <span><span class="text-gray-800">A lista está completa</span><br>
            <span class="text-xs text-gray-500">Quem estiver ativo e não aparecer nela será marcado como Transferido. Nenhum registro é apagado.</span></span></label>
          <label class="block"><span class="${rotuloCampo}">A lista completa corresponde a</span>
            <select id="imp-escopo" class="${campo}">
              <option value="turmas">Apenas as turmas que aparecem nela</option>
              <option value="escola">Escola inteira</option>
            </select></label>
          <button class="${classeBotao.secundario} w-full justify-center" id="imp-previa">Conferir alterações</button>
        </div>
      </div>
      <div id="imp-resultado" class="mt-5"></div>`,
  });

  const input = corpo.querySelector('#imp-arquivo');
  const drop = corpo.querySelector('#imp-drop');
  let arquivo = null;
  const escolher = (f) => { arquivo = f; corpo.querySelector('#imp-nome').textContent = f ? f.name : ''; };
  input.addEventListener('change', () => escolher(input.files[0]));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('ativo'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('ativo'); }));
  drop.addEventListener('drop', (e) => escolher(e.dataTransfer.files[0]));

  corpo.querySelector('#imp-previa').addEventListener('click', async () => {
    carregando(true, 'Comparando com a base de alunos...');
    try {
      const linhas = arquivo ? await lerPlanilha(arquivo) : parseTabela(corpo.querySelector('#imp-texto').value);
      if (!linhas.length) throw new Error('Selecione um arquivo ou cole a lista.');
      const { registros, colunas, avisos } = mapearRegistros(linhas, { turmaPadrao: corpo.querySelector('#imp-turma').value });
      if (!registros.length) throw new Error('Nenhum aluno encontrado na lista.');
      const opcoes = {
        modoCompleto: corpo.querySelector('#imp-completo').checked,
        escopo: corpo.querySelector('#imp-escopo').value,
        arquivo: arquivo ? arquivo.name : 'colagem',
      };
      const previa = await api.syncAlunosLote({ registros, ...opcoes, simular: true });
      estado.importacao = { registros, opcoes, previa, colunas, avisos };
      renderPrevia(corpo.querySelector('#imp-resultado'));
    } catch (err) {
      toast(err.message, 'erro', 7000);
    } finally {
      carregando(false);
    }
  });
}

async function lerPlanilha(arquivo) {
  const ext = arquivo.name.split('.').pop().toLowerCase();
  if (ext === 'xlsx' || ext === 'xls') {
    if (!window.XLSX) await carregarScript(CONFIG.BIBLIOTECAS.xlsx);
    const wb = window.XLSX.read(await arquivo.arrayBuffer(), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' })
      .map((l) => l.map((c) => String(c).trim()))
      .filter((l) => l.some(Boolean));
  }
  return parseTabela(await arquivo.text());
}

function renderPrevia(alvo) {
  const { previa, registros, colunas, avisos } = estado.importacao;
  const { itens, resumo } = previa;
  const bloco = (ponto, titulo, lista, linha) => `
    <div class="border border-gray-200 rounded-md">
      <p class="flex items-center gap-2 px-3 py-2 text-sm text-gray-800 ${lista.length ? 'border-b border-gray-100' : ''}">
        <span class="w-2 h-2 rounded-full ${ponto}"></span>${titulo}<span class="ml-auto text-gray-500 tabular">${lista.length}</span></p>
      ${lista.length ? `<ul class="px-3 py-2 text-xs text-gray-700 max-h-48 overflow-y-auto space-y-1">${lista.map(linha).join('')}</ul>` : ''}
    </div>`;
  const seta = `<span class="inline-block align-[-2px] text-gray-400 mx-0.5">${icone('seta', 'w-3 h-3')}</span>`;
  const nada = !itens.novos.length && !itens.mudancas.length && !itens.desativados.length && !itens.reativados.length;
  const todosAvisos = [...avisos, ...itens.avisos];
  alvo.innerHTML = `
    <div class="border-t border-gray-200 pt-4 space-y-3">
      <p class="text-sm text-gray-600"><span class="tabular">${registros.length}</span> linhas lidas. Colunas reconhecidas: ${esc(colunas.join(', '))}.
        ${resumo.turmas_criadas ? `Serão criadas <span class="tabular">${resumo.turmas_criadas}</span> turmas novas.` : ''}</p>
      ${todosAvisos.length ? aviso(todosAvisos.map(esc).join('<br>'), 'aviso') : ''}
      <div class="grid md:grid-cols-2 gap-3">
        ${bloco('bg-emerald-500', 'Novos alunos', itens.novos, (x) => `<li>${esc(x.nome)} ${seta} ${esc(x.turma)} <span class="text-gray-400 tabular">${esc(x.matricula)}</span></li>`)}
        ${bloco('bg-marca-500', 'Mudam de turma', itens.mudancas, (x) => `<li>${esc(x.nome)}: ${esc(x.de)} ${seta} ${esc(x.para)}</li>`)}
        ${bloco('bg-gray-400', 'Voltam a ficar ativos', itens.reativados, (x) => `<li>${esc(x.nome)} <span class="text-gray-400">(${esc(x.statusAnterior)})</span> ${seta} ${esc(x.turma)}</li>`)}
        ${bloco('bg-rose-500', 'Serão marcados como transferidos', itens.desativados, (x) => `<li>${esc(x.nome)} · ${esc(x.turma)} <span class="text-gray-400">${esc(x.motivo)}</span></li>`)}
      </div>
      <p class="text-xs text-gray-500">Baixa visão, desempenho, restrições e observações não mudam. Quem sai ou troca de turma tem a carteira liberada no espelho.</p>
      <div class="flex justify-end">
        <button class="${classeBotao.primario}" id="imp-aplicar" ${nada ? 'disabled' : ''}>${nada ? 'Nada a alterar' : 'Aplicar atualização'}</button>
      </div>
    </div>`;
  alvo.querySelector('#imp-aplicar').addEventListener('click', aplicarImportacao);
}

async function aplicarImportacao() {
  const { registros, opcoes } = estado.importacao;
  carregando(true, 'Aplicando a atualização...');
  try {
    const r = await api.syncAlunosLote({ registros, ...opcoes, simular: false });
    fecharModal();
    const s = r.resumo;
    toast(`Lista atualizada. Novos: ${s.inseridos}. Mudaram de turma: ${s.atualizados_turma}. Reativados: ${s.reativados}. Transferidos: ${s.desativados}.`, 'ok', 8000);
    avisarAlunosAtualizados();
    await carregar();
  } catch (err) {
    toast(err.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
}

async function rodarPasta() {
  carregando(true, 'Verificando a pasta do Drive...');
  try {
    const r = await api.processarPastaAgora();
    abrirModal({
      titulo: 'Pasta do Drive',
      largura: 'max-w-xl',
      corpo: r.arquivos.length
        ? `<ul class="divide-y divide-gray-100 text-sm">${r.arquivos.map((a) => `
            <li class="flex items-start gap-2 py-2"><span class="mt-0.5 ${a.erro ? 'text-rose-600' : 'text-emerald-600'}">${icone(a.erro ? 'alerta' : 'ok')}</span>
            <div><p class="text-gray-900">${esc(a.arquivo)}</p><p class="text-xs text-gray-500">${esc(a.erro || a.texto)}</p></div></li>`).join('')}</ul>`
        : '<p class="text-sm text-gray-600">Nenhum arquivo novo na pasta Atualizacao_Alunos.</p>',
    });
    if (r.arquivos.some((a) => !a.erro)) { avisarAlunosAtualizados(); await carregar(); }
  } catch (err) {
    toast(err.message, err.codigo === 'DEMO' ? 'aviso' : 'erro', 7000);
  } finally {
    carregando(false);
  }
}

// --- Virada de ano letivo ---

function abrirVirada() {
  const ativos = estado.alunos.filter((a) => a.status === 'Ativo');
  const turmas = [...new Set(ativos.map((a) => a.turma_atual))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  const novoAno = estado.anoLetivo + 1;
  const corpo = abrirModal({
    titulo: 'Virada de ano letivo',
    largura: 'max-w-2xl',
    corpo: `
      <div class="space-y-4 text-sm">
        <p class="rounded-md bg-marca-50 text-marca-800 px-3 py-2">${CONFIG.CALENDARIO.viradaAutomatica
          ? `A virada acontece sozinha em <b class="font-medium tabular">${esc(CONFIG.CALENDARIO.proximaVirada)}</b>, com estas mesmas sugestões. Use este botão só para antecipar ou para mudar algum destino. Quem ficou retido é corrigido pela próxima lista da secretaria.`
          : 'A virada automática está desligada em Configurações. Aplique-a aqui quando o novo ano começar.'}</p>
        <p class="text-gray-600">Indique para onde vai cada turma. Use Egresso para as turmas que concluem o curso e deixe em branco as que não mudam.
          As turmas de ${estado.anoLetivo} serão desativadas e os espelhos, arquivados.</p>
        <label class="flex items-center gap-2 text-gray-700">Novo ano letivo
          <input id="vir-ano" type="number" value="${novoAno}" class="px-2.5 py-1.5 w-24 tabular"></label>
        <table class="w-full">
          <thead class="text-xs text-left text-gray-500 border-b border-gray-200"><tr><th class="py-2 font-medium">Turma atual</th><th class="py-2 font-medium">Alunos ativos</th><th class="py-2 font-medium">Vai para</th></tr></thead>
          <tbody class="divide-y divide-gray-100">${turmas.map((t) => `
            <tr><td class="py-1.5 text-gray-900">${esc(t)}</td><td class="tabular text-gray-600">${ativos.filter((a) => a.turma_atual === t).length}</td>
            <td><input data-origem="${esc(t)}" value="${esc(sugerirDestino(t))}" list="vir-sugestoes" class="px-2 py-1 w-40"></td></tr>`).join('')}</tbody>
        </table>
        <datalist id="vir-sugestoes"><option value="Egresso">${turmasAtivas().map((t) => `<option value="${esc(t.nome_turma)}">`).join('')}</datalist>
      </div>`,
    acoes: `<button class="${classeBotao.secundario}" id="vir-cancelar">Cancelar</button><button class="${classeBotao.primario}" id="vir-aplicar">Aplicar virada de ano</button>`,
  });
  document.getElementById('vir-cancelar').addEventListener('click', fecharModal);
  document.getElementById('vir-aplicar').addEventListener('click', async () => {
    const ano = Number(corpo.querySelector('#vir-ano').value);
    const mapa = {};
    corpo.querySelectorAll('[data-origem]').forEach((i) => { if (i.value.trim()) mapa[i.dataset.origem] = i.value.trim(); });
    if (!ano || ano <= estado.anoLetivo) { toast('Informe um ano letivo maior que o atual.', 'aviso'); return; }
    if (!Object.keys(mapa).length) { toast('Defina ao menos um destino.', 'aviso'); return; }
    const resumo = Object.entries(mapa).map(([de, para]) => `${de} para ${para}`).join('\n');
    if (!(await confirmar(`Confirmar a virada para ${ano}?\n\n${resumo}\n\nTodos os alunos ativos dessas turmas serão alterados.`))) return;
    carregando(true, 'Aplicando a virada de ano...');
    try {
      const r = await api.promoverTurmasAnoLetivo(mapa, ano);
      fecharModal();
      toast(`Virada concluída. Promovidos: ${r.resumo.promovidos}. Egressos: ${r.resumo.egressos}. Espelhos arquivados: ${r.resumo.espelhos_arquivados}.`, 'ok', 8000);
      avisarAlunosAtualizados();
      estado.filtros.turma = '';
      await carregar();
    } catch (err) {
      toast(err.message, 'erro', 7000);
    } finally {
      carregando(false);
    }
  });
}

// --- Histórico ---

async function abrirLogs() {
  carregando(true, 'Carregando histórico...');
  try {
    const logs = await api.listLogs();
    abrirModal({
      titulo: 'Histórico de atualizações',
      largura: 'max-w-5xl',
      corpo: `<div class="overflow-x-auto -mx-5 -my-5"><table class="w-full text-xs">
        <thead class="text-left text-gray-500 border-b border-gray-200"><tr><th class="px-4 py-2 font-medium">Data</th><th class="px-2 py-2 font-medium">Origem</th><th class="px-2 py-2 font-medium">Arquivo</th>
          <th class="px-2 py-2 font-medium text-right">Novos</th><th class="px-2 py-2 font-medium text-right">Trocas</th><th class="px-2 py-2 font-medium text-right">Saídas</th><th class="px-2 py-2 font-medium text-right">Retornos</th><th class="px-4 py-2 font-medium">Resumo</th></tr></thead>
        <tbody class="divide-y divide-gray-100 tabular">${logs.map((l) => `<tr><td class="px-4 py-2 whitespace-nowrap text-gray-600">${esc(formatarDataHora(l.data_hora))}</td><td class="px-2 py-2 whitespace-nowrap">${esc(ORIGENS[l.origem] || l.origem)}</td>
          <td class="px-2 py-2 text-gray-600 max-w-[180px] truncate" title="${esc(l.arquivo)}">${esc(l.arquivo)}</td><td class="px-2 py-2 text-right">${esc(l.inseridos)}</td><td class="px-2 py-2 text-right">${esc(l.atualizados_turma)}</td>
          <td class="px-2 py-2 text-right">${esc(l.desativados)}</td><td class="px-2 py-2 text-right">${esc(l.reativados)}</td><td class="px-4 py-2 text-gray-600">${esc(l.resumo)}</td></tr>`).join('')
          || '<tr><td colspan="8" class="px-4 py-8 text-center text-gray-500">Nenhuma atualização registrada.</td></tr>'}</tbody></table></div>`,
    });
  } catch (err) {
    toast(err.message, 'erro');
  } finally {
    carregando(false);
  }
}
