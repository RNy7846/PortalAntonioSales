// Utilitários de interface: escape de HTML, avisos, carregamento, modal e botões.

import { icone } from './icones.js';

export function esc(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function gerarId(prefixo = 'id') {
  return `${prefixo}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function hojeIso() {
  const d = new Date();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

export function toast(mensagem, tipo = 'info', duracao = 4500) {
  const area = document.getElementById('toasts');
  if (!area) return;
  // Aviso discreto: fundo grafite, só um ponto colorido indica o tipo
  const pontos = { info: 'bg-gray-400', ok: 'bg-emerald-400', erro: 'bg-rose-400', aviso: 'bg-amber-400' };
  const el = document.createElement('div');
  el.className = 'flex items-start gap-2.5 bg-gray-900 text-gray-100 text-sm px-3.5 py-2.5 rounded-md max-w-sm transition-opacity duration-150 opacity-0';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${pontos[tipo] || pontos.info}"></span><span></span>`;
  el.lastElementChild.textContent = mensagem;
  area.appendChild(el);
  requestAnimationFrame(() => el.classList.remove('opacity-0'));
  setTimeout(() => {
    el.classList.add('opacity-0');
    setTimeout(() => el.remove(), 150);
  }, duracao);
}

let contadorLoading = 0;
export function carregando(ativo, texto = 'Processando...') {
  const overlay = document.getElementById('loading');
  if (!overlay) return;
  contadorLoading = Math.max(0, contadorLoading + (ativo ? 1 : -1));
  overlay.querySelector('[data-texto]').textContent = texto;
  overlay.classList.toggle('hidden', contadorLoading === 0);
}

export function confirmar(mensagem) {
  return Promise.resolve(window.confirm(mensagem));
}

// Abre um modal simples. Retorna o elemento do corpo para ligar eventos.
export function abrirModal({ titulo, corpo, largura = 'max-w-2xl', acoes = '' }) {
  const raiz = document.getElementById('modal-root');
  raiz.innerHTML = `
    <div class="fixed inset-0 bg-gray-900/30 flex items-start md:items-center justify-center p-4 z-40 overflow-y-auto" data-fundo>
      <div class="bg-white border border-gray-200 rounded-lg shadow-[0_8px_30px_rgb(17_24_39/0.08)] w-full ${largura} flex flex-col max-h-[92vh]" role="dialog" aria-modal="true">
        <header class="flex items-center justify-between px-5 h-12 border-b border-gray-200 shrink-0">
          <h2 class="font-semibold text-gray-900 text-[15px]">${titulo}</h2>
          <button type="button" class="p-1 -mr-1 rounded text-gray-400 hover:text-gray-900 hover:bg-gray-100" data-fechar aria-label="Fechar">${icone('fechar')}</button>
        </header>
        <div class="p-5 overflow-y-auto" data-corpo>${corpo}</div>
        ${acoes ? `<footer class="px-5 py-3 border-t border-gray-200 flex flex-wrap justify-end gap-2" data-acoes>${acoes}</footer>` : ''}
      </div>
    </div>`;
  raiz.querySelector('[data-fechar]').addEventListener('click', fecharModal);
  raiz.querySelector('[data-fundo]').addEventListener('click', (e) => {
    if (e.target.hasAttribute('data-fundo')) fecharModal();
  });
  return raiz.querySelector('[data-corpo]');
}

export function fecharModal() {
  const raiz = document.getElementById('modal-root');
  if (raiz) raiz.innerHTML = '';
}

export function baixarBlob(blob, nome) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function baixarBase64(base64, nome, mime = 'application/pdf') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  baixarBlob(new Blob([bytes], { type: mime }), nome);
}

export function formatarDataHora(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

// Avisa os módulos que a base de alunos/turmas mudou (sincronização, edição, virada de ano).
export function avisarAlunosAtualizados() {
  window.dispatchEvent(new CustomEvent('portal:alunos-atualizados'));
}

const baseBotao = 'inline-flex items-center gap-1.5 rounded-md font-medium disabled:opacity-50 disabled:pointer-events-none';
export const classeBotao = {
  primario: `${baseBotao} px-3.5 py-2 bg-marca-600 text-white text-sm hover:bg-marca-700`,
  secundario: `${baseBotao} px-3.5 py-2 bg-white border border-gray-200 text-gray-700 text-sm hover:bg-gray-50 hover:border-gray-300`,
  perigo: `${baseBotao} px-3 py-1.5 bg-white border border-rose-200 text-rose-700 text-xs hover:bg-rose-50`,
  pequeno: `${baseBotao} px-2.5 py-1 border border-gray-200 text-gray-600 text-xs hover:bg-gray-50`,
  discreto: `${baseBotao} px-2 py-1 text-gray-600 text-sm hover:bg-gray-100 hover:text-gray-900`,
};

/** Etiqueta de status em tom pastel; neutra quando não há significado de estado. */
export function etiqueta(texto, tom = 'neutro') {
  const tons = {
    neutro: 'bg-gray-100 text-gray-700',
    ok: 'bg-emerald-50 text-emerald-700',
    aviso: 'bg-amber-50 text-amber-800',
    erro: 'bg-rose-50 text-rose-700',
    marca: 'bg-marca-50 text-marca-700',
    azul: 'bg-sky-50 text-sky-800',
    contorno: 'bg-white border border-gray-200 text-gray-600',
  };
  return `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-xs ${tons[tom] || tons.neutro}">${esc(texto)}</span>`;
}

/** Aviso em linha (substitui emojis de alerta). tom: info | ok | aviso | erro */
export function aviso(html, tom = 'info') {
  const t = {
    info: ['info', 'bg-gray-50 border-gray-200 text-gray-700', 'text-gray-400'],
    ok: ['ok', 'bg-emerald-50 border-emerald-200 text-emerald-800', 'text-emerald-600'],
    aviso: ['alerta', 'bg-amber-50 border-amber-200 text-amber-900', 'text-amber-600'],
    erro: ['alerta', 'bg-rose-50 border-rose-200 text-rose-800', 'text-rose-600'],
  }[tom] || [];
  return `<div class="flex gap-2 items-start border rounded-md px-3 py-2 text-sm ${t[1]}"><span class="mt-0.5 ${t[2]}">${icone(t[0])}</span><div class="min-w-0">${html}</div></div>`;
}
