// Inicialização: entrada, abas conforme o perfil, contador de provas pendentes e seletor da demonstração.

import { CONFIG, aplicarCalendario } from './config.js';
import { api, getSessao, usuarioAtual, usuariosDemo, entrarDemoComo } from './api.js';
import { confirmar, esc } from './ui.js';
import { icone } from './icones.js';
import { contarPendencias, turmasDirigidas } from './fluxo-provas.js';
import './imagens.js';
import { estaAutenticado, mostrarEntrada, sair, restaurarDemo, descricaoSessao } from './auth.js';
import { iniciarQuestoes } from './questoes.js';
import { iniciarProvas } from './provas.js';
import { iniciarAlunos } from './alunos.js';
import { iniciarEspelho } from './espelho.js';
import { iniciarUsuarios } from './usuarios.js';
import { iniciarConfiguracoes } from './configuracoes.js';

const MODULOS = {
  questoes: { rotulo: 'Questões', iniciar: iniciarQuestoes },
  provas: { rotulo: 'Provas', iniciar: iniciarProvas },
  turmas: { rotulo: 'Turmas', iniciar: iniciarAlunos },
  espelho: { rotulo: 'Espelho de Sala', iniciar: iniciarEspelho },
  usuarios: { rotulo: 'Usuários', iniciar: iniciarUsuarios },
  config: { rotulo: 'Configurações', iniciar: iniciarConfiguracoes },
};

const ABAS_POR_PERFIL = {
  Professor: ['questoes', 'provas', 'turmas', 'espelho'],
  PCA: ['questoes', 'provas', 'turmas', 'espelho'],
  Coordenacao: ['questoes', 'provas', 'turmas', 'espelho', 'usuarios', 'config'],
};

const iniciados = {};
let dirige = []; // turmas que a pessoa dirige: o Espelho de Sala só aparece para o(a) diretor(a) de turma

const abasDoUsuario = () => {
  const u = usuarioAtual();
  const abas = ABAS_POR_PERFIL[u?.perfil] || ['questoes'];
  return u?.perfil === 'Coordenacao' || dirige.length ? abas : abas.filter((a) => a !== 'espelho');
};

function rotaAtual() {
  const r = location.hash.replace('#', '');
  const abas = abasDoUsuario();
  return abas.includes(r) ? r : 'provas';
}

function mostrarRota() {
  if (!estaAutenticado()) return;
  const nome = rotaAtual();
  document.querySelectorAll('[data-view]').forEach((v) => v.classList.toggle('hidden', v.dataset.view !== nome));
  document.querySelectorAll('[data-rota]').forEach((a) => a.setAttribute('aria-current', a.dataset.rota === nome ? 'page' : 'false'));
  if (!iniciados[nome]) iniciados[nome] = MODULOS[nome].iniciar() || {};
  else iniciados[nome].aoMostrar?.();
}

function renderNav() {
  // "Correção" abre a correção de cartões (página /correcao), com o mesmo login
  document.getElementById('nav-modulos').innerHTML = abasDoUsuario().map((r) => `
    <a href="#${r}" data-rota="${r}" class="nav-link">${MODULOS[r].rotulo}${r === 'provas'
      ? '<span id="contador-provas" class="contador hidden" title="Provas aguardando sua ação"></span>' : ''}</a>`).join('')
    + '<a href="correcao/" class="nav-link" title="Gerar cartões-resposta e corrigir pela câmera">Correção</a>';
  // A correção de cartões repete este cabeçalho: guarda as abas desta pessoa (só rótulos, nada sensível)
  try {
    localStorage.setItem('antonio-sales:abas', JSON.stringify({ uid: usuarioAtual()?.id, abas: abasDoUsuario().map((r) => [r, MODULOS[r].rotulo]) }));
  } catch { /* armazenamento cheio ou bloqueado: a correção usa as abas do perfil */ }
}

function renderUsuario() {
  const u = usuarioAtual();
  const perfil = CONFIG.ROTULO_PERFIL[u.perfil];
  const detalhe = (u.perfil === 'Coordenacao' ? perfil : `${perfil} · ${u.disciplina && u.perfil === 'Professor' ? u.disciplina : u.area}`)
    + (dirige.length ? ` · DT ${dirige.join(', ')}` : '');
  document.getElementById('usuario-topo').innerHTML = `
    <span class="block text-sm text-gray-900">${esc(u.nome)}</span>
    <span class="block text-xs text-gray-500">${esc(detalhe)}</span>`;
  const { texto, cor } = descricaoSessao();
  document.getElementById('status-ponto').className = `block w-1.5 h-1.5 rounded-full ${cor}`;
  document.getElementById('status-texto').textContent = texto;
  document.getElementById('status-ponto').parentElement.title = texto;
}

// Na demonstração, troca de pessoa sem sair: testa o envio e o recebimento entre os perfis.
function renderBarraDemo() {
  const barra = document.getElementById('barra-demo');
  const sessao = getSessao();
  barra.classList.toggle('hidden', !sessao?.demo);
  if (!sessao?.demo) return;
  const u = sessao.usuario;
  const pessoas = usuariosDemo();
  const doPerfil = pessoas.filter((p) => p.perfil === u.perfil);
  const descricao = (p) => (p.perfil === 'Coordenacao' ? p.nome : `${p.nome} · ${p.perfil === 'PCA' ? p.area : p.disciplina}`);
  barra.innerHTML = `
    <div class="max-w-7xl mx-auto px-4 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span class="text-amber-900">Demonstração</span>
      <span class="text-gray-500">Visualizar como</span>
      <div class="inline-flex border border-gray-200 rounded-md bg-white overflow-hidden" role="group" aria-label="Perfil">
        ${CONFIG.PERFIS.map((p) => `<button type="button" data-demo-perfil="${p}" class="px-2.5 py-1 text-xs ${p === u.perfil ? 'bg-marca-600 text-white' : 'text-gray-700 hover:bg-gray-50'}">${CONFIG.ROTULO_PERFIL[p]}</button>`).join('')}
      </div>
      <select id="demo-pessoa" aria-label="Pessoa" class="px-2 py-1 text-xs max-w-[260px]">
        ${doPerfil.map((p) => `<option value="${p.id}" ${p.id === u.id ? 'selected' : ''}>${esc(descricao(p))}</option>`).join('')}
      </select>
      <button type="button" id="btn-reset-demo" class="ml-auto text-xs text-gray-500 hover:text-gray-900">Restaurar exemplos</button>
    </div>`;
  const trocar = (id) => { entrarDemoComo(id); location.reload(); };
  barra.querySelectorAll('[data-demo-perfil]').forEach((b) => b.addEventListener('click', () => {
    const alvo = pessoas.find((p) => p.perfil === b.dataset.demoPerfil && (p.area === u.area || p.perfil === 'Coordenacao'))
      || pessoas.find((p) => p.perfil === b.dataset.demoPerfil);
    if (alvo && alvo.id !== u.id) trocar(alvo.id);
  }));
  barra.querySelector('#demo-pessoa').addEventListener('change', (e) => trocar(e.target.value));
  barra.querySelector('#btn-reset-demo').addEventListener('click', async () => {
    if (await confirmar('Restaurar os dados de exemplo? As alterações feitas na demonstração serão perdidas.')) restaurarDemo();
  });
}

function atualizarContador(provas) {
  const el = document.getElementById('contador-provas');
  if (!el) return;
  const n = contarPendencias(usuarioAtual(), provas || []);
  el.textContent = String(n);
  el.classList.toggle('hidden', n === 0);
}

async function carregarContador() {
  try { atualizarContador(await api.listProvas()); } catch { /* o módulo Provas mostra o erro */ }
}

async function aposEntrar() {
  // Veio da correção de cartões sem login: depois de entrar, volta para lá
  if (new URLSearchParams(location.search).get('voltar') === 'correcao') { location.replace('correcao/'); return; }
  // Ano letivo e bimestre vêm do servidor (o cache cobre a falta de internet); sem resposta, vale a data de hoje.
  try { aplicarCalendario(await api.getConfig()); } catch { /* segue com o calendário calculado no navegador */ }
  if (usuarioAtual()?.perfil !== 'Coordenacao') {
    try { dirige = turmasDirigidas(usuarioAtual(), await api.listTurmas()); } catch { dirige = []; }
  }
  document.getElementById('app').classList.remove('hidden');
  document.title = `${CONFIG.ESCOLA.nome} · Portal Pedagógico`;
  renderNav();
  renderUsuario();
  renderBarraDemo();
  mostrarRota();
  carregarContador();
}

function iniciar() {
  document.getElementById('logo').innerHTML = icone('livro', 'w-5 h-5');
  const btnSair = document.getElementById('btn-sair');
  btnSair.innerHTML = `${icone('sair')}<span>Sair</span>`;
  btnSair.title = 'Encerrar a sessão neste computador';
  btnSair.addEventListener('click', async () => {
    if (await confirmar('Encerrar a sessão neste computador?')) sair();
  });
  window.addEventListener('hashchange', mostrarRota);
  window.addEventListener('portal:provas-atualizadas', (e) => atualizarContador(e.detail));
  window.addEventListener('portal:acesso-negado', () => {
    document.getElementById('app').classList.add('hidden');
    mostrarEntrada(() => location.reload(), 'Sua sessão expirou ou o acesso foi alterado. Entre novamente.');
  });

  if (estaAutenticado()) aposEntrar();
  else mostrarEntrada(aposEntrar);
}

iniciar();
