// Usuários (somente Coordenação): cadastro de professores, PCAs e coordenação, PIN e situação.

import { api, usuarioAtual } from './api.js';
import { CONFIG } from './config.js';
import { esc, toast, carregando, abrirModal, fecharModal, classeBotao, etiqueta, confirmar, baixarBlob } from './ui.js';
import { icone } from './icones.js';
import { interpretarLista, pendenciaDaLinha } from './importar-usuarios.js';
import { listaDisciplinas } from './fluxo-provas.js';

/** Disciplinas da área como etiquetas marcáveis: um professor pode lecionar mais de uma. */
function marcarDisciplinas(area, marcadas, nome = 'disciplinas', compacto = false) {
  const lista = CONFIG.AREAS[area] || [];
  const tam = compacto ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-sm';
  return `<div class="flex flex-wrap gap-1.5">${lista.map((d) => {
    const sel = marcadas.includes(d);
    return `<label class="inline-flex items-center border rounded-full cursor-pointer select-none ${tam} ${sel ? 'bg-marca-50 border-marca-600 text-marca-800' : 'border-gray-200 text-gray-600 hover:border-gray-300'}">
      <input type="checkbox" class="sr-only" ${compacto ? `data-campo="${nome}"` : `name="${nome}"`} value="${esc(d)}" ${sel ? 'checked' : ''}>${sel ? '✓ ' : ''}${esc(d)}</label>`;
  }).join('')}</div>`;
}

const estado = { usuarios: [], filtros: { busca: '', perfil: '', area: '' } };
let raiz;

const opcoes = (lista, sel = '', vazio = null, rotulos = {}) => (vazio !== null ? `<option value="">${esc(vazio)}</option>` : '')
  + lista.map((v) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(rotulos[v] || v)}</option>`).join('');

export function iniciarUsuarios() {
  raiz = document.getElementById('view-usuarios');
  raiz.innerHTML = `
    <div class="flex flex-wrap items-end gap-3 mb-4">
      <div class="mr-auto">
        <h1 class="text-lg font-semibold text-gray-900">Usuários <span id="us-contagem" class="ml-1 text-sm font-normal text-gray-500 tabular"></span></h1>
        <p class="text-sm text-gray-500">Professores, PCAs e Coordenação. O PIN é mostrado só uma vez, ao criar ou redefinir.</p>
      </div>
      <button class="${classeBotao.secundario}" data-us="importar">${icone('alunos')}Importar lista</button>
      <button class="${classeBotao.primario}" data-us="novo">${icone('mais')}Novo usuário</button>
    </div>
    <div class="flex flex-wrap items-center gap-2 mb-3 text-sm" id="us-filtros"></div>
    <div id="us-tabela"></div>`;
  raiz.addEventListener('click', aoClicar);
  raiz.addEventListener('input', aoFiltrar);
  raiz.addEventListener('change', aoFiltrar);
  carregar();
  return { aoMostrar: carregar };
}

async function carregar() {
  carregando(true, 'Carregando usuários...');
  try {
    estado.usuarios = await api.listUsuarios();
  } catch (e) {
    toast(e.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
  renderFiltros();
  renderTabela();
}

function renderFiltros() {
  const f = estado.filtros;
  raiz.querySelector('#us-filtros').innerHTML = `
    <label class="relative flex-1 min-w-[180px] max-w-sm">
      <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400">${icone('busca')}</span>
      <input type="search" data-filtro="busca" value="${esc(f.busca)}" placeholder="Buscar por nome ou login" aria-label="Buscar" class="w-full pl-8 pr-3 py-1.5">
    </label>
    <select data-filtro="perfil" aria-label="Perfil" class="px-2.5 py-1.5 w-[150px] ${f.perfil ? '' : 'text-gray-500'}">${opcoes(CONFIG.PERFIS, f.perfil, 'Todos os perfis', CONFIG.ROTULO_PERFIL)}</select>
    <select data-filtro="area" aria-label="Área" class="px-2.5 py-1.5 w-[190px] ${f.area ? '' : 'text-gray-500'}">${opcoes(Object.keys(CONFIG.AREAS), f.area, 'Todas as áreas')}</select>`;
}

function renderTabela() {
  const f = estado.filtros;
  const termo = f.busca.trim().toLowerCase();
  const ordemPerfil = { Coordenacao: 0, PCA: 1, Professor: 2 };
  const lista = estado.usuarios
    .filter((u) => (!f.perfil || u.perfil === f.perfil) && (!f.area || u.area === f.area)
      && (!termo || `${u.nome} ${u.login}`.toLowerCase().includes(termo)))
    .sort((a, b) => ordemPerfil[a.perfil] - ordemPerfil[b.perfil] || a.area.localeCompare(b.area) || a.nome.localeCompare(b.nome, 'pt-BR'));
  raiz.querySelector('#us-contagem').textContent = String(estado.usuarios.length);
  raiz.querySelector('#us-tabela').innerHTML = lista.length ? `
    <div class="bg-white border border-gray-200 rounded-lg overflow-x-auto">
      <table class="w-full text-sm">
        <thead><tr class="text-left text-xs text-gray-500 border-b border-gray-200">
          <th class="font-normal px-4 py-2">Nome</th><th class="font-normal px-3 py-2">Login</th><th class="font-normal px-3 py-2">Perfil</th>
          <th class="font-normal px-3 py-2">Área</th><th class="font-normal px-3 py-2">Disciplinas</th><th class="font-normal px-3 py-2">Situação</th><th></th></tr></thead>
        <tbody class="divide-y divide-gray-100">${lista.map((u) => `
          <tr data-id="${esc(u.id)}" class="${u.ativo ? '' : 'text-gray-400'}">
            <td class="px-4 py-2 ${u.ativo ? 'text-gray-900' : ''}">${esc(u.nome)}${u.id === usuarioAtual().id ? ' <span class="text-xs text-gray-400">(você)</span>' : ''}</td>
            <td class="px-3 py-2 font-mono text-xs">${esc(u.login)}</td>
            <td class="px-3 py-2">${esc(CONFIG.ROTULO_PERFIL[u.perfil])}</td>
            <td class="px-3 py-2">${esc(u.perfil === 'Coordenacao' ? '—' : u.area)}</td>
            <td class="px-3 py-2">${esc(u.disciplina || '—')}</td>
            <td class="px-3 py-2">${u.ativo ? etiqueta('Ativo', 'ok') : etiqueta('Inativo', 'neutro')}</td>
            <td class="px-3 py-2 text-right whitespace-nowrap">
              <button class="${classeBotao.discreto} !text-xs" data-us="pin">${icone('chave', 'w-3.5 h-3.5')}Redefinir PIN</button>
              <button class="${classeBotao.discreto} !text-xs" data-us="editar">${icone('editar', 'w-3.5 h-3.5')}Editar</button>
            </td>
          </tr>`).join('')}</tbody>
      </table>
    </div>` : '<div class="bg-white border border-gray-200 rounded-lg p-8 text-center text-sm text-gray-500">Nenhum usuário com esses filtros.</div>';
}

function aoFiltrar(e) {
  const campo = e.target.dataset.filtro;
  if (!campo) return;
  estado.filtros[campo] = e.target.value;
  if (e.type === 'change') renderFiltros();
  renderTabela();
}

async function aoClicar(e) {
  const btn = e.target.closest('[data-us]');
  if (!btn) return;
  const u = estado.usuarios.find((x) => x.id === btn.closest('[data-id]')?.dataset.id);
  if (btn.dataset.us === 'novo') abrirForm();
  if (btn.dataset.us === 'importar') abrirImportacao();
  if (btn.dataset.us === 'editar') abrirForm(u);
  if (btn.dataset.us === 'pin' && u && await confirmar(`Gerar um novo PIN para ${u.nome}? O PIN atual deixa de funcionar.`)) {
    carregando(true, 'Gerando PIN...');
    try {
      const r = await api.redefinirPin(u.id);
      mostrarPin(u.nome, u.login, r.pin);
    } catch (err) {
      toast(err.message, 'erro', 7000);
    } finally {
      carregando(false);
    }
  }
}

function abrirForm(u = null) {
  const atual = u || { id: '', nome: '', login: '', perfil: 'Professor', area: CONFIG.AREAS_PRINCIPAIS[0], disciplina: '', ativo: true };
  const corpo = abrirModal({
    titulo: u ? 'Editar usuário' : 'Novo usuário',
    largura: 'max-w-lg',
    corpo: `
      <form id="form-usuario" class="grid grid-cols-2 gap-3 text-sm" autocomplete="off">
        <label class="col-span-2"><span class="block text-gray-700 mb-1">Nome completo</span><input name="nome" value="${esc(atual.nome)}" class="w-full px-3 py-2" required></label>
        <label><span class="block text-gray-700 mb-1">Login</span><input name="login" value="${esc(atual.login)}" class="w-full px-3 py-2 font-mono text-xs" placeholder="nome.sobrenome" required></label>
        <label><span class="block text-gray-700 mb-1">Perfil</span><select name="perfil" class="w-full px-3 py-2">${opcoes(CONFIG.PERFIS, atual.perfil, null, CONFIG.ROTULO_PERFIL_LONGO)}</select></label>
        <div class="col-span-2 grid grid-cols-2 gap-3" id="us-area"></div>
        <label class="col-span-2 flex items-center gap-2"><input type="checkbox" name="ativo" ${atual.ativo ? 'checked' : ''}> Acesso ativo</label>
        ${u ? '' : '<p class="col-span-2 text-xs text-gray-500">Ao salvar, o portal gera um PIN de 6 dígitos para você entregar à pessoa.</p>'}
      </form>`,
    acoes: `<button class="${classeBotao.secundario}" data-fechar-modal>Cancelar</button><button class="${classeBotao.primario}" id="btn-salvar-usuario">Salvar</button>`,
  });
  const form = corpo.querySelector('#form-usuario');
  const renderArea = () => {
    const perfil = form.perfil.value;
    const area = form.area?.value || atual.area;
    const areaOk = CONFIG.AREAS[area] ? area : CONFIG.AREAS_PRINCIPAIS[0];
    corpo.querySelector('#us-area').innerHTML = perfil === 'Coordenacao' ? '' : `
      <label class="col-span-2"><span class="block text-gray-700 mb-1">Área do conhecimento</span><select name="area" class="w-full px-3 py-2">${opcoes(Object.keys(CONFIG.AREAS), areaOk)}</select></label>
      <div class="col-span-2"><span class="block text-gray-700 mb-1.5">Disciplinas que leciona <span class="text-gray-400">(marque todas${perfil === 'PCA' ? '; pode ficar vazio' : ''})</span></span>
        <div id="us-disciplinas">${marcarDisciplinas(areaOk, marcadas)}</div></div>`;
  };
  let marcadas = listaDisciplinas(atual.disciplina);
  form.addEventListener('change', (e) => {
    if (e.target.name === 'disciplinas') {
      marcadas = [...form.querySelectorAll('input[name=disciplinas]:checked')].map((i) => i.value);
      corpo.querySelector('#us-disciplinas').innerHTML = marcarDisciplinas(form.area.value, marcadas);
    }
    if (e.target.name === 'area') marcadas = [];
    if (e.target.name === 'perfil' || e.target.name === 'area') renderArea();
  });
  renderArea();
  const rodape = document.querySelector('#modal-root [data-acoes]');
  rodape.querySelector('[data-fechar-modal]').addEventListener('click', fecharModal);
  rodape.querySelector('#btn-salvar-usuario').addEventListener('click', async () => {
    const d = Object.fromEntries(new FormData(form));
    carregando(true, 'Salvando...');
    try {
      const r = await api.saveUsuario({ id: atual.id, nome: d.nome, login: d.login, perfil: d.perfil, area: d.area || 'Geral', disciplinas: d.perfil === 'Coordenacao' ? [] : marcadas, ativo: form.ativo.checked });
      fecharModal();
      await carregar();
      if (r.pin) mostrarPin(r.usuario.nome, r.usuario.login, r.pin);
      else toast('Usuário atualizado.', 'ok');
    } catch (err) {
      toast(err.message, 'erro', 7000);
    } finally {
      carregando(false);
    }
  });
}

function mostrarPin(nome, login, pin) {
  abrirModal({
    titulo: 'PIN de acesso',
    largura: 'max-w-sm',
    corpo: `
      <div class="space-y-3 text-sm">
        <p class="text-gray-700">Entregue pessoalmente a ${esc(nome)}. Este PIN não aparece de novo.</p>
        <dl class="border border-gray-200 rounded-md divide-y divide-gray-100">
          <div class="flex justify-between px-3 py-2"><dt class="text-gray-500">Login</dt><dd class="font-mono">${esc(login)}</dd></div>
          <div class="flex justify-between px-3 py-2"><dt class="text-gray-500">PIN</dt><dd class="font-mono text-lg tracking-widest tabular">${esc(pin)}</dd></div>
        </dl>
      </div>`,
  });
}

// --- Importação em lote: colar a lista, revisar e entregar os PINs ---

const EXEMPLO_LISTA = `MARIA SOUZA; PCA; Linguagens; Língua Portuguesa
PAULA ROCHA; Português, Inglês
CARLOS MENDES; Matemática
BRUNO ALVES; Química
JOANA LIMA; coordenação`;

const imp = { linhas: [], texto: '' };

function abrirImportacao() {
  abrirModal({
    titulo: 'Importar lista de professores',
    largura: 'max-w-5xl',
    corpo: '<div id="imp-etapa"></div>',
    acoes: '<div id="imp-acoes" class="contents"></div>',
  });
  // Não fecha ao clicar fora: a lista e, depois, os PINs se perderiam.
  document.querySelector('#modal-root [data-fundo]')?.removeAttribute('data-fundo');
  etapaColar();
}

const elImp = (sel) => document.querySelector(`#modal-root ${sel}`);

function etapaColar() {
  elImp('#imp-etapa').innerHTML = `
    <div class="grid md:grid-cols-[1fr_280px] gap-5 text-sm">
      <div>
        <label for="imp-texto" class="block text-gray-700 font-medium mb-1.5">Cole a lista, uma pessoa por linha</label>
        <textarea id="imp-texto" rows="14" class="w-full px-3 py-2 font-mono text-xs leading-5" placeholder="${esc(EXEMPLO_LISTA)}">${esc(imp.texto)}</textarea>
      </div>
      <div class="text-gray-600 space-y-2.5">
        <p class="text-gray-900 font-medium">Como escrever</p>
        <p>Só o <b>nome</b> é obrigatório. Depois dele, separados por <code>;</code>, você pode pôr perfil, área e disciplinas, em qualquer ordem.</p>
        <p>Quem leciona mais de uma: <code>Português, Inglês</code>.</p>
        <p>Pode colar direto de uma planilha: as colunas viram campos.</p>
        <p>A área sai da disciplina (Química → Ciências da Natureza). Sem perfil, a pessoa entra como Professor.</p>
        <p>Tudo pode ser ajustado na próxima tela, antes de criar.</p>
      </div>
    </div>`;
  elImp('#imp-acoes').innerHTML = `<button class="${classeBotao.secundario}" data-imp="cancelar">Cancelar</button>
    <button class="${classeBotao.primario}" data-imp="ler">Revisar lista</button>`;
  elImp('#imp-acoes').onclick = (e) => {
    const acao = e.target.closest('[data-imp]')?.dataset.imp;
    if (acao === 'cancelar') { imp.texto = ''; fecharModal(); }
    if (acao === 'ler') {
      imp.texto = elImp('#imp-texto').value;
      imp.linhas = interpretarLista(imp.texto, CONFIG.AREAS, estado.usuarios.map((u) => u.login));
      if (!imp.linhas.length) { toast('Cole pelo menos um nome.', 'erro'); return; }
      etapaRevisar();
    }
  };
  elImp('#imp-texto').focus();
}

function linhaRevisao(item, i) {
  const coord = item.perfil === 'Coordenacao';
  const pend = pendenciaDaLinha(item);
  const area = CONFIG.AREAS[item.area] ? item.area : '';
  return `
    <tr data-i="${i}" class="align-top">
      <td class="pl-3 pr-1 py-1.5 text-xs text-gray-400 tabular pt-3">${i + 1}</td>
      <td class="px-1 py-1.5"><input data-campo="nome" value="${esc(item.nome)}" class="w-full min-w-[150px] px-2 py-1"></td>
      <td class="px-1 py-1.5"><input data-campo="login" value="${esc(item.login)}" class="w-full min-w-[110px] px-2 py-1 font-mono text-xs"></td>
      <td class="px-1 py-1.5"><select data-campo="perfil" class="w-full min-w-[115px] px-2 py-1">${opcoes(CONFIG.PERFIS, item.perfil, null, CONFIG.ROTULO_PERFIL)}</select></td>
      <td class="px-1 py-1.5">${coord ? '<span class="block py-1 text-gray-400">—</span>'
        : `<select data-campo="area" class="w-full min-w-[165px] px-2 py-1 ${area ? '' : 'border-amber-400 text-gray-500'}">${opcoes(Object.keys(CONFIG.AREAS), area, 'Escolha')}</select>`}</td>
      <td class="px-1 py-1.5 min-w-[220px]">${coord || !area ? '<span class="block py-1 text-gray-400">—</span>'
        : marcarDisciplinas(area, item.disciplinas, 'disciplinas', true)}</td>
      <td class="px-1 py-1.5 text-xs pt-2.5 min-w-[120px]">${pend ? `<span class="text-amber-700">${esc(pend)}</span>` : ''}${item.avisos.map((a) => `<span class="block text-gray-500">${esc(a)}</span>`).join('')}</td>
      <td class="pr-2 py-1.5 text-right"><button class="p-1.5 rounded text-gray-400 hover:text-red-600 hover:bg-gray-100" data-imp="remover" title="Tirar da lista" aria-label="Tirar da lista">${icone('lixeira', 'w-4 h-4')}</button></td>
    </tr>`;
}

function etapaRevisar() {
  const pendentes = imp.linhas.filter((l) => pendenciaDaLinha(l)).length;
  const loginsRepetidos = imp.linhas.map((l) => l.login).filter((l, i, a) => l && a.indexOf(l) !== i);
  const jaExistem = imp.linhas.filter((l) => estado.usuarios.some((u) => u.login === l.login)).map((l) => l.login);
  const problemas = [...new Set([...loginsRepetidos, ...jaExistem])];
  elImp('#imp-etapa').innerHTML = `
    <div class="text-sm">
      <div class="flex flex-wrap items-center gap-3 mb-3">
        <p class="text-gray-700 mr-auto">${imp.linhas.length === 1 ? '1 pessoa' : `${imp.linhas.length} pessoas`} na lista.
          ${pendentes ? `<span class="text-amber-700">${pendentes === 1 ? 'Falta escolher a área de 1 pessoa.' : `Faltam dados em ${pendentes} linhas.`}</span>` : '<span class="text-gray-500">Tudo pronto para criar.</span>'}</p>
        <label class="flex items-center gap-2 text-gray-600">Área para quem está sem:
          <select data-imp="area-todos" class="px-2 py-1"><option value="">Escolha a área</option>${opcoes(Object.keys(CONFIG.AREAS))}</select></label>
      </div>
      ${problemas.length ? `<p class="mb-3 text-amber-700">Login repetido ou já cadastrado: ${problemas.map(esc).join(', ')}. Troque antes de criar.</p>` : ''}
      <div class="border border-gray-200 rounded-lg overflow-x-auto">
        <table class="w-full text-sm">
          <thead><tr class="text-left text-xs text-gray-500 border-b border-gray-200">
            <th class="font-normal pl-3 pr-1 py-2">#</th><th class="font-normal px-1 py-2">Nome</th><th class="font-normal px-1 py-2">Login</th>
            <th class="font-normal px-1 py-2">Perfil</th><th class="font-normal px-1 py-2">Área</th><th class="font-normal px-1 py-2">Disciplinas</th><th></th><th></th></tr></thead>
          <tbody class="divide-y divide-gray-100">${imp.linhas.map(linhaRevisao).join('')}</tbody>
        </table>
      </div>
      <p class="mt-3 text-xs text-gray-500">Cada pessoa recebe um PIN de 6 dígitos. Na próxima tela você imprime a folha de entrega; os PINs não aparecem de novo depois de fechar.</p>
    </div>`;
  const pode = !pendentes && !problemas.length;
  elImp('#imp-acoes').innerHTML = `<button class="${classeBotao.secundario}" data-imp="voltar">${icone('voltar')}Voltar</button>
    <button class="${classeBotao.primario}" data-imp="criar" ${pode ? '' : 'disabled'}>${icone('check')}Criar ${imp.linhas.length === 1 ? '1 usuário' : `${imp.linhas.length} usuários`}</button>`;

  const etapa = elImp('#imp-etapa');
  etapa.onchange = (e) => {
    if (e.target.dataset.imp === 'area-todos') {
      imp.linhas.forEach((l) => { if (l.perfil !== 'Coordenacao' && !l.area) { l.area = e.target.value; l.disciplinas = []; } });
      return etapaRevisar();
    }
    const tr = e.target.closest('[data-i]');
    const campo = e.target.dataset.campo;
    if (!tr || !campo) return;
    const l = imp.linhas[Number(tr.dataset.i)];
    if (campo === 'disciplinas') {
      const marcadas = e.target.checked ? [...l.disciplinas, e.target.value] : l.disciplinas.filter((d) => d !== e.target.value);
      l.disciplinas = (CONFIG.AREAS[l.area] || []).filter((d) => marcadas.includes(d));
      return etapaRevisar();
    }
    l[campo] = campo === 'login' ? e.target.value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9._-]/g, '') : e.target.value;
    if (campo === 'perfil') { l.area = l.perfil === 'Coordenacao' ? 'Geral' : (l.area === 'Geral' ? '' : l.area); if (l.perfil === 'Coordenacao') l.disciplinas = []; }
    if (campo === 'area') l.disciplinas = [];
    l.avisos = [];
    etapaRevisar();
  };
  etapa.onclick = (e) => {
    if (e.target.closest('[data-imp]')?.dataset.imp !== 'remover') return;
    imp.linhas.splice(Number(e.target.closest('[data-i]').dataset.i), 1);
    if (!imp.linhas.length) return etapaColar();
    etapaRevisar();
  };
  elImp('#imp-acoes').onclick = async (e) => {
    const acao = e.target.closest('[data-imp]')?.dataset.imp;
    if (acao === 'voltar') return etapaColar();
    if (acao !== 'criar') return;
    carregando(true, `Criando ${imp.linhas.length} usuários...`);
    try {
      const r = await api.importarUsuarios(imp.linhas.map((l) => ({
        nome: l.nome, login: l.login, perfil: l.perfil, area: l.perfil === 'Coordenacao' ? 'Geral' : l.area, disciplinas: l.disciplinas, ativo: true,
      })));
      imp.texto = '';
      imp.linhas = [];
      etapaPins(r.criados);
      carregar();
    } catch (err) {
      toast(err.message, 'erro', 12000);
    } finally {
      carregando(false);
    }
  };
}

function etapaPins(criados) {
  const modal = document.querySelector('#modal-root [role=dialog]');
  modal.querySelector('h2').textContent = 'Folha de entrega dos PINs';
  modal.querySelector('[data-fechar]').classList.add('hidden');
  elImp('#imp-etapa').innerHTML = `
    <div class="text-sm">
      <p class="mb-3 text-gray-700">${criados.length === 1 ? '1 usuário criado.' : `${criados.length} usuários criados.`}
        <b>Imprima ou baixe agora:</b> por segurança, os PINs não ficam guardados e não aparecem de novo. Se alguém perder, use Redefinir PIN.</p>
      <div class="border border-gray-200 rounded-lg overflow-x-auto max-h-[50vh]">
        <table class="w-full text-sm">
          <thead class="sticky top-0 bg-white"><tr class="text-left text-xs text-gray-500 border-b border-gray-200">
            <th class="font-normal px-4 py-2">Nome</th><th class="font-normal px-3 py-2">Perfil</th><th class="font-normal px-3 py-2">Área / disciplina</th>
            <th class="font-normal px-3 py-2">Login</th><th class="font-normal px-3 py-2">PIN</th></tr></thead>
          <tbody class="divide-y divide-gray-100">${criados.map(({ usuario: u, pin }) => `
            <tr><td class="px-4 py-2 text-gray-900">${esc(u.nome)}</td><td class="px-3 py-2">${esc(CONFIG.ROTULO_PERFIL[u.perfil])}</td>
              <td class="px-3 py-2 text-gray-600">${esc(u.perfil === 'Coordenacao' ? '—' : [u.area, u.disciplina].filter(Boolean).join(' · '))}</td>
              <td class="px-3 py-2 font-mono text-xs">${esc(u.login)}</td><td class="px-3 py-2 font-mono tracking-widest tabular">${esc(pin)}</td></tr>`).join('')}</tbody>
        </table>
      </div>
    </div>`;
  elImp('#imp-acoes').innerHTML = `
    <button class="${classeBotao.secundario}" data-imp="csv">${icone('baixar')}Baixar planilha</button>
    <button class="${classeBotao.secundario}" data-imp="imprimir">${icone('impressora')}Imprimir cartões</button>
    <button class="${classeBotao.primario}" data-imp="concluir">Concluir</button>`;
  let salvou = false;
  elImp('#imp-etapa').onchange = null;
  elImp('#imp-etapa').onclick = null;
  elImp('#imp-acoes').onclick = async (e) => {
    const acao = e.target.closest('[data-imp]')?.dataset.imp;
    if (acao === 'imprimir') { imprimirCartoes(criados); salvou = true; }
    if (acao === 'csv') { baixarPlanilhaPins(criados); salvou = true; }
    if (acao === 'concluir' && (salvou || await confirmar('Fechar sem imprimir nem baixar? Os PINs não aparecem de novo.'))) fecharModal();
  };
}

function enderecoDoSite() {
  return `${location.origin}${location.pathname.replace(/index\.html$/, '')}`;
}

function imprimirCartoes(criados) {
  const escola = CONFIG.ESCOLA.nome;
  const site = enderecoDoSite();
  const cartoes = criados.map(({ usuario: u, pin }) => `
    <div class="cartao">
      <div class="escola">${esc(escola)} · Portal Pedagógico</div>
      <div class="nome">${esc(u.nome)}</div>
      <div class="perfil">${esc(CONFIG.ROTULO_PERFIL_LONGO[u.perfil])}${u.perfil === 'Coordenacao' ? '' : ` · ${esc(u.area)}`}</div>
      <table><tr><td>Login</td><td class="v">${esc(u.login)}</td></tr><tr><td>PIN</td><td class="v pin">${esc(pin)}</td></tr></table>
      <div class="site">Entre em ${esc(site)} · escolha o perfil, digite o login e o PIN. Não compartilhe o PIN.</div>
    </div>`).join('');
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>PINs de acesso · ${esc(escola)}</title><style>
    @page { size: A4; margin: 10mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #111827; margin: 0; }
    .grade { display: grid; grid-template-columns: 1fr 1fr; }
    .cartao { border: 1px dashed #9CA3AF; padding: 5mm 6mm; height: 44mm; box-sizing: border-box; break-inside: avoid; }
    .escola { font-size: 8pt; color: #6B7280; text-transform: uppercase; letter-spacing: .04em; }
    .nome { font-size: 13pt; font-weight: bold; margin-top: 2mm; }
    .perfil { font-size: 9pt; color: #374151; margin-bottom: 2mm; }
    table { border-collapse: collapse; font-size: 10pt; }
    td { padding: .6mm 4mm .6mm 0; color: #6B7280; }
    td.v { color: #111827; font-family: 'Courier New', monospace; font-weight: bold; }
    td.pin { font-size: 14pt; letter-spacing: .2em; }
    .site { font-size: 7.5pt; color: #6B7280; margin-top: 2mm; }
  </style></head><body><div class="grade">${cartoes}</div></body></html>`;
  const quadro = document.createElement('iframe');
  quadro.setAttribute('aria-hidden', 'true');
  quadro.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(quadro);
  quadro.contentDocument.open();
  quadro.contentDocument.write(html);
  quadro.contentDocument.close();
  setTimeout(() => {
    quadro.contentWindow.focus();
    quadro.contentWindow.print();
    setTimeout(() => quadro.remove(), 60000);
  }, 250);
}

function baixarPlanilhaPins(criados) {
  const cel = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const linhas = [['Nome', 'Perfil', 'Área', 'Disciplinas', 'Login', 'PIN']]
    .concat(criados.map(({ usuario: u, pin }) => [u.nome, CONFIG.ROTULO_PERFIL[u.perfil], u.perfil === 'Coordenacao' ? '' : u.area, u.disciplina, u.login, pin]));
  const csv = '\uFEFF' + linhas.map((l) => l.map(cel).join(';')).join('\r\n');
  baixarBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'PINs_de_acesso.csv');
}
