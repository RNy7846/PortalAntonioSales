// Tela de entrada: perfil, área, login + PIN (ou chave do perfil), demonstração e saída.

import { CONFIG } from './config.js';
import { getSessao, entrar, encerrarSessao, reiniciarDemo, usuariosDemo, entrarDemoComo } from './api.js';
import { esc, toast, classeBotao } from './ui.js';
import { icone } from './icones.js';

export function estaAutenticado() {
  const s = getSessao();
  return Boolean(s && s.usuario && (s.demo || (s.url && s.token)));
}

const PERFIS = [
  ['Professor', 'Professor', 'Monta provas e envia ao PCA'],
  ['PCA', 'PCA', 'Coordenador de Área'],
  ['Coordenacao', 'Coordenação', 'Aprova e imprime'],
];

const opcoes = (lista, sel = '') => lista.map((v) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');

/** Mostra a tela de entrada. Chama aoEntrar() quando a sessão for aberta. */
export function mostrarEntrada(aoEntrar, mensagem = '') {
  const raiz = document.getElementById('auth-root');
  const urlFixa = Boolean(CONFIG.WEB_APP_URL);
  const ultimo = JSON.parse(localStorage.getItem('antonio-sales:ultima-entrada') || '{}');
  // A área lembrada só vale se existir na lista (a Coordenação grava "Geral").
  const estado = { perfil: ultimo.perfil || 'Professor', area: CONFIG.AREAS[ultimo.area] ? ultimo.area : CONFIG.AREAS_PRINCIPAIS[0], chave: Boolean(ultimo.chave) };

  raiz.innerHTML = `
    <div class="fixed inset-0 z-50 bg-[#F8F9FA] flex items-start sm:items-center justify-center p-4 overflow-y-auto">
      <div class="w-full max-w-md py-6">
        <div class="flex items-center gap-2.5 mb-6">
          <span class="text-marca-600">${icone('livro', 'w-6 h-6')}</span>
          <div>
            <h1 class="font-semibold text-gray-900 leading-tight">${esc(CONFIG.ESCOLA.nome)}</h1>
            <p class="text-xs text-gray-500">Portal Pedagógico · Questões, provas, turmas e espelho de sala</p>
          </div>
        </div>
        <form id="form-entrada" class="bg-white border border-gray-200 rounded-lg p-6 space-y-4" autocomplete="off">
          ${mensagem ? `<p class="text-sm bg-amber-50 border border-amber-200 text-amber-800 rounded-md px-3 py-2">${esc(mensagem)}</p>` : ''}
          <fieldset>
            <legend class="text-sm font-medium text-gray-700 mb-1.5">Entrar como</legend>
            <div class="grid grid-cols-3 gap-1.5" role="radiogroup">
              ${PERFIS.map(([v, rotulo, dica]) => `
                <label class="perfil-opcao block border rounded-md px-2.5 py-2 cursor-pointer text-center">
                  <input type="radio" name="perfil" value="${v}" class="sr-only" ${v === estado.perfil ? 'checked' : ''}>
                  <span class="block text-sm font-medium">${rotulo}</span>
                  <span class="block text-[11px] text-gray-500 leading-tight mt-0.5">${dica}</span>
                </label>`).join('')}
            </div>
          </fieldset>
          <div id="entrada-area" class="grid grid-cols-2 gap-3"></div>
          <div id="entrada-credenciais" class="space-y-3"></div>
          <details class="text-sm" ${urlFixa ? '' : 'open'}>
            <summary class="cursor-pointer text-gray-500 select-none">Endereço do servidor</summary>
            <input name="url" type="url" value="${esc(CONFIG.WEB_APP_URL || ultimo.url || '')}" placeholder="https://script.google.com/macros/s/.../exec" class="mt-2 w-full px-3 py-2 text-xs">
            ${urlFixa ? '' : '<p class="text-xs text-gray-500 mt-1.5">Para ninguém precisar preencher este campo, fixe o endereço em <code>js/config.js</code>.</p>'}
          </details>
          <label class="flex items-start gap-2 text-sm">
            <input name="compartilhado" type="checkbox" class="mt-0.5" checked>
            <span><span class="text-gray-800">Computador compartilhado</span><br><span class="text-xs text-gray-500">Encerrar a sessão ao fechar o navegador.</span></span>
          </label>
          <p id="entrada-erro" class="text-sm text-rose-700 empty:hidden"></p>
          <button type="submit" class="${classeBotao.primario} w-full justify-center">Entrar</button>
        </form>
        <div class="mt-4 text-center text-sm text-gray-500">
          Só quer conhecer? <button type="button" id="btn-demo" class="text-marca-700 hover:underline">Abrir demonstração</button>
          <p class="text-xs text-gray-400 mt-1">Dados fictícios, guardados apenas neste navegador. Lá dentro, troque de perfil pelo seletor do topo.</p>
        </div>
      </div>
    </div>`;

  const form = raiz.querySelector('#form-entrada');
  const erro = raiz.querySelector('#entrada-erro');

  function renderCampos() {
    raiz.querySelectorAll('.perfil-opcao').forEach((l) => {
      const marcado = l.querySelector('input').checked;
      l.classList.toggle('border-marca-600', marcado);
      l.classList.toggle('bg-marca-50', marcado);
      l.classList.toggle('text-marca-800', marcado);
      l.classList.toggle('border-gray-200', !marcado);
    });
    const podeChave = estado.perfil !== 'Coordenacao';
    // Com login e PIN, área e disciplinas vêm do cadastro: só a chave do perfil precisa dizer a área.
    const comArea = podeChave && estado.chave;
    const disciplinas = CONFIG.AREAS[estado.area] || [];
    raiz.querySelector('#entrada-area').innerHTML = comArea ? `
      <label class="text-sm ${estado.perfil === 'PCA' ? 'col-span-2' : ''}"><span class="block text-gray-700 font-medium mb-1.5">Área do conhecimento</span>
        <select name="area" class="w-full px-3 py-2">${opcoes(Object.keys(CONFIG.AREAS), estado.area)}</select></label>
      ${estado.perfil === 'Professor' ? `<label class="text-sm"><span class="block text-gray-700 font-medium mb-1.5">Disciplina <span class="font-normal text-gray-400">(opcional)</span></span>
        <select name="disciplina" class="w-full px-3 py-2"><option value="">Todas da área</option>${opcoes(disciplinas, ultimo.disciplina)}</select></label>` : ''}` : '';
    raiz.querySelector('#entrada-credenciais').innerHTML = `
      ${estado.chave && podeChave ? '' : `<label class="block text-sm"><span class="block text-gray-700 font-medium mb-1.5">Login</span>
        <input name="login" required autocomplete="username" value="${esc(ultimo.login || '')}" class="w-full px-3 py-2" placeholder="ex.: maria.souza"></label>`}
      <label class="block text-sm"><span class="block text-gray-700 font-medium mb-1.5">${estado.chave && podeChave ? 'Chave do perfil' : 'PIN'}</span>
        <input name="pin" type="password" required inputmode="${estado.chave ? 'text' : 'numeric'}" autocomplete="current-password" class="w-full px-3 py-2 tabular"></label>
      ${podeChave ? `<button type="button" id="alternar-chave" class="text-xs text-gray-500 hover:text-gray-900">${estado.chave ? 'Entrar com login e PIN' : 'A escola usa chave por perfil e área? Entrar com a chave'}</button>` : ''}`;
    raiz.querySelector('#alternar-chave')?.addEventListener('click', () => { estado.chave = !estado.chave; renderCampos(); });
  }

  form.addEventListener('change', (e) => {
    if (e.target.name === 'perfil') { estado.perfil = e.target.value; renderCampos(); }
    if (e.target.name === 'area') { estado.area = e.target.value; renderCampos(); }
  });
  renderCampos();

  const dadosForm = () => ({
    url: form.url.value.trim(), perfil: estado.perfil, chave: estado.chave && estado.perfil !== 'Coordenacao',
    area: estado.perfil === 'Coordenacao' ? 'Geral' : (form.area?.value || estado.area),
    disciplina: form.disciplina?.value || '', login: estado.chave && estado.perfil !== 'Coordenacao' ? '' : (form.login?.value || ''),
    pin: form.pin.value, compartilhado: form.compartilhado.checked,
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const dados = dadosForm();
    if (!dados.url) { erro.textContent = 'Informe o endereço do servidor (peça à coordenação).'; return; }
    const botao = form.querySelector('button[type="submit"]');
    botao.disabled = true;
    botao.textContent = 'Verificando...';
    erro.textContent = '';
    try {
      const u = await entrar(dados);
      // Em computador compartilhado o login não fica guardado; o endereço do servidor não é segredo
      localStorage.setItem('antonio-sales:ultima-entrada', JSON.stringify({ perfil: dados.perfil, area: dados.area, disciplina: dados.disciplina, chave: dados.chave, login: dados.compartilhado ? '' : dados.login, url: dados.url }));
      raiz.innerHTML = '';
      toast(`Sessão aberta: ${u.nome}.`, 'ok');
      aoEntrar();
    } catch (err) {
      erro.textContent = err.message;
    } finally {
      botao.disabled = false;
      botao.textContent = 'Entrar';
    }
  });

  // Demonstração: abre com uma pessoa fictícia do perfil e da área escolhidos
  raiz.querySelector('#btn-demo').addEventListener('click', () => {
    const lista = usuariosDemo();
    const alvo = lista.find((u) => u.perfil === estado.perfil && (estado.perfil === 'Coordenacao' || u.area === estado.area))
      || lista.find((u) => u.perfil === estado.perfil) || lista[0];
    entrarDemoComo(alvo.id, form.compartilhado.checked);
    raiz.innerHTML = '';
    toast('Demonstração: dados fictícios, guardados neste navegador.', 'info', 5000);
    aoEntrar();
  });
}

export function sair() {
  encerrarSessao();
  location.hash = '';
  location.reload();
}

export function restaurarDemo() {
  const atual = getSessao()?.usuario?.id;
  reiniciarDemo();
  try { if (atual) entrarDemoComo(atual); } catch { /* volta à entrada */ }
  location.reload();
}

export function descricaoSessao() {
  const s = getSessao();
  if (!s) return { texto: 'Sem sessão', cor: 'bg-rose-400' };
  if (s.demo) return { texto: 'Demonstração', cor: 'bg-amber-400' };
  return { texto: s.compartilhado ? 'Conectado · sessão temporária' : 'Conectado', cor: 'bg-emerald-500' };
}
