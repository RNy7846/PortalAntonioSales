// Imagens das questões. A tela tenta primeiro o link do Drive (rápido); se o navegador não
// conseguir abrir, a imagem vem pelo servidor da escola, com o login (funciona sempre).

import { api } from './api.js';
import { esc } from './ui.js';

const cache = new Map(); // id da questão -> data URL (ou null, sem imagem)
const ehDataUrl = (u) => String(u || '').startsWith('data:image');
const temImagem = (q) => Boolean(q && (q.imagem_file_id || q.imagem_url));

async function buscar(ids) {
  const faltam = [...new Set(ids)].filter((id) => !cache.has(id));
  for (let i = 0; i < faltam.length; i += 10) {
    const lote = faltam.slice(i, i + 10);
    const r = await api.imagensQuestoes(lote);
    lote.forEach((id) => cache.set(id, r?.[id] || null));
  }
}

/** Mapa { id da questão: data URL } das questões com imagem (para o PDF no navegador). */
export async function imagensDasQuestoes(questoes) {
  const comImagem = questoes.filter(temImagem);
  await buscar(comImagem.filter((q) => !ehDataUrl(q.imagem_url)).map((q) => q.id));
  return Object.fromEntries(comImagem
    .map((q) => [q.id, ehDataUrl(q.imagem_url) ? q.imagem_url : cache.get(q.id)])
    .filter(([, url]) => url));
}

/** <img> da questão, com recuperação automática pelo servidor. */
export function imgQuestao(q, classe = 'mt-2 max-h-40 rounded border border-gray-200') {
  if (!temImagem(q)) return '';
  const src = cache.get(q.id) || q.imagem_url;
  return `<img src="${esc(src || '')}" data-qimg="${esc(q.id)}" alt="Imagem da questão" loading="lazy" class="${classe} bg-gray-50">`;
}

// Junta as falhas que acontecem juntas (uma prova inteira) num só pedido ao servidor.
let fila = [];
let agendado = null;
function recuperar(img) {
  fila.push(img);
  if (agendado) return;
  agendado = setTimeout(async () => {
    const imgs = fila;
    fila = [];
    agendado = null;
    try {
      await buscar(imgs.map((i) => i.dataset.qimg));
    } catch { /* sem conexão: fica o aviso abaixo */ }
    imgs.forEach((i) => {
      const url = cache.get(i.dataset.qimg);
      if (url) i.src = url;
      else i.replaceWith(Object.assign(document.createElement('p'), { className: 'mt-2 text-xs text-rose-700', textContent: 'Imagem da questão indisponível (arquivo removido do Drive?).' }));
    });
  }, 60);
}

document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.qimg || img.dataset.recuperando) return;
  img.dataset.recuperando = '1';
  recuperar(img);
}, true);
