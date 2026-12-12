// Configurações (somente Coordenação): calendário escolar automático, modelo oficial de prova
// e chaves opcionais por perfil e área.

import { api, getSessao } from './api.js';
import { CONFIG, aplicarCalendario } from './config.js';
import { validarCalendario, NOMES_BIMESTRES } from './calendario.js';
import { esc, toast, carregando, abrirModal, fecharModal, classeBotao, etiqueta, confirmar } from './ui.js';
import { icone } from './icones.js';

let raiz;
const estado = { template: null, chaves: [], config: {} };

export function iniciarConfiguracoes() {
  raiz = document.getElementById('view-config');
  raiz.addEventListener('click', aoClicar);
  carregar();
  return { aoMostrar: carregar };
}

async function carregar() {
  carregando(true, 'Carregando configurações...');
  try {
    const [template, chaves, config] = await Promise.all([api.validarTemplate(), api.listChavesPerfil(), api.getConfig()]);
    Object.assign(estado, { template, chaves, config });
    aplicarCalendario(config);
  } catch (e) {
    toast(e.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
  render();
}

function render() {
  const t = estado.template || { marcadores: {} };
  const marcadores = Object.entries(t.marcadores || {});
  const achados = marcadores.filter(([, ok]) => ok).length;
  const situacao = t.ok ? etiqueta('Pronto', 'ok') : etiqueta('Atenção', 'aviso');
  raiz.innerHTML = `
    <div class="mb-4">
      <h1 class="text-lg font-semibold text-gray-900">Configurações</h1>
      <p class="text-sm text-gray-500">${esc(estado.config.NOME_ESCOLA || CONFIG.ESCOLA.nome)} · PDFs guardados por <span class="tabular">${esc(estado.config.RETENCAO_DIAS_PDF || '30')}</span> dias e depois enviados à lixeira automaticamente</p>
    </div>
    ${secaoCalendario()}
    <div class="grid lg:grid-cols-2 gap-6 items-start">
      <section class="bg-white border border-gray-200 rounded-lg">
        <header class="flex items-center justify-between px-4 h-12 border-b border-gray-100">
          <h2 class="font-medium text-gray-900">Modelo oficial de prova</h2>${situacao}
        </header>
        <div class="p-4 space-y-3 text-sm">
          <p class="text-gray-600">${esc(t.mensagem || '')}</p>
          ${t.url ? `<a class="inline-flex items-center gap-1 text-marca-700 hover:underline" href="${esc(t.url)}" target="_blank" rel="noopener">${icone('link', 'w-3.5 h-3.5')}${esc(t.nome || 'Abrir documento')}</a>` : ''}
          ${t.modo === 'rotulos' ? `
            <div>
              <p class="text-xs text-gray-500 mb-1.5">Campos do cabeçalho preenchidos pelo portal</p>
              <ul class="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">${(t.rotulos || []).map((r) => `
                <li class="flex items-center gap-1 text-gray-600">${icone('check', 'w-3 h-3')}${esc(r)}</li>`).join('')}</ul>
            </div>` : marcadores.length ? `
            <div>
              <p class="text-xs text-gray-500 mb-1.5 tabular">Marcadores encontrados: ${achados} de ${marcadores.length}</p>
              <ul class="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono text-[11px]">${marcadores.map(([m, ok]) => `
                <li class="flex items-center gap-1 ${ok ? 'text-gray-600' : 'text-rose-700'}">${icone(ok ? 'check' : 'fechar', 'w-3 h-3')}${esc(m)}</li>`).join('')}</ul>
            </div>` : ''}
          <div class="border-t border-gray-100 pt-3">
            <label class="block"><span class="block text-gray-700 mb-1.5">Link ou ID do Google Docs oficial da escola</span>
              <input id="cfg-template" class="w-full px-3 py-2 text-xs" placeholder="https://docs.google.com/document/d/..."></label>
            <div class="flex gap-2 mt-2">
              <button class="${classeBotao.primario}" data-cfg="vincular">Vincular modelo</button>
              <button class="${classeBotao.secundario}" data-cfg="validar">${icone('atualizar')}Validar modelo</button>
            </div>
            <p class="text-xs text-gray-500 mt-2">O documento original nunca é alterado: cada prova é gerada numa cópia dentro de Provas_Geradas. Ele precisa estar no Drive da conta da escola ou compartilhado com ela.</p>
          </div>
        </div>
      </section>

      <section class="bg-white border border-gray-200 rounded-lg">
        <header class="px-4 h-12 flex items-center border-b border-gray-100"><h2 class="font-medium text-gray-900">Chaves por perfil e área <span class="text-sm font-normal text-gray-500">(opcional)</span></h2></header>
        <div class="p-4 text-sm">
          <p class="text-gray-600 mb-3">Para começar sem cadastrar cada professor, defina uma chave compartilhada por área. Quem entra com a chave aparece como "Professor(a) de [área]" no histórico. O ideal é migrar para login e PIN individuais.</p>
          <table class="w-full">
            <thead><tr class="text-left text-xs text-gray-500"><th class="font-normal py-1.5">Área</th><th class="font-normal py-1.5">Professor</th><th class="font-normal py-1.5">PCA</th></tr></thead>
            <tbody class="divide-y divide-gray-100">${Object.keys(CONFIG.AREAS).map((area) => `
              <tr><td class="py-2 pr-2 text-gray-800">${esc(area)}</td>
                ${['Professor', 'PCA'].map((perfil) => {
                  const c = estado.chaves.find((x) => x.perfil === perfil && x.area === area);
                  return `<td class="py-2 pr-2"><span class="inline-flex items-center gap-2">${c?.configurada ? etiqueta('Definida', 'ok') : '<span class="text-xs text-gray-400">Não usada</span>'}
                    <button class="text-xs text-marca-700 hover:underline" data-cfg="chave" data-perfil="${perfil}" data-area="${esc(area)}">${c?.configurada ? 'Trocar' : 'Definir'}</button>
                    ${c?.configurada ? `<button class="text-xs text-gray-500 hover:text-rose-700" data-cfg="remover-chave" data-perfil="${perfil}" data-area="${esc(area)}">Remover</button>` : ''}</span></td>`;
                }).join('')}</tr>`).join('')}</tbody>
          </table>
          <p class="text-xs text-gray-500 mt-3">A Coordenação sempre entra com login e PIN. As chaves ficam guardadas com hash no servidor.</p>
        </div>
      </section>
    </div>
    ${getSessao()?.demo ? '<p class="text-xs text-gray-500 mt-4">Na demonstração, o modelo da escola não é usado; as chaves funcionam neste navegador.</p>' : ''}`;
}

function secaoCalendario() {
  const c = CONFIG.CALENDARIO;
  const atrasado = c.anoLetivo > CONFIG.ESCOLA.anoLetivo;
  return `
    <section class="bg-white border border-gray-200 rounded-lg mb-6">
      <header class="flex items-center justify-between px-4 h-12 border-b border-gray-100">
        <h2 class="font-medium text-gray-900">Calendário escolar <span class="text-sm font-normal text-gray-500">(automático)</span></h2>
        ${c.viradaAutomatica ? etiqueta('Virada automática ligada', 'ok') : etiqueta('Virada automática desligada', 'aviso')}
      </header>
      <div class="p-4 grid md:grid-cols-[1fr_1.4fr] gap-6 text-sm">
        <dl class="grid grid-cols-2 gap-x-4 gap-y-3">
          <div><dt class="text-xs text-gray-500">Ano letivo</dt><dd class="text-gray-900 font-medium tabular">${esc(CONFIG.ESCOLA.anoLetivo)}</dd></div>
          <div><dt class="text-xs text-gray-500">Bimestre atual</dt><dd class="text-gray-900 font-medium">${esc(CONFIG.ESCOLA.bimestreAtual)}</dd></div>
          <div class="col-span-2"><dt class="text-xs text-gray-500">Próxima virada de ano</dt><dd class="text-gray-900 tabular">${esc(c.proximaVirada)}</dd></div>
          <dd class="col-span-2 text-xs text-gray-500">O ano letivo e o bimestre mudam sozinhos pela data. Na virada, as turmas são promovidas (1ª → 2ª → 3ª → Egresso); a lista seguinte da secretaria corrige quem ficou retido.</dd>
          ${atrasado ? `<dd class="col-span-2 rounded-md bg-amber-50 text-amber-800 px-3 py-2 text-xs">Pelo calendário já é ${esc(c.anoLetivo)}, mas a virada ainda não foi aplicada. ${c.viradaAutomatica ? 'Ela acontece na próxima madrugada.' : 'Aplique em Turmas > Virada de ano ou ligue a virada automática.'}</dd>` : ''}
        </dl>
        <form id="form-calendario" class="space-y-3">
          <div class="grid grid-cols-5 gap-2">
            <label class="col-span-1"><span class="block text-xs text-gray-500 mb-1">Virada</span>
              <input name="virada" value="${esc(c.virada)}" placeholder="dd/mm" class="w-full px-2 py-1.5 tabular"></label>
            ${NOMES_BIMESTRES.map((b, i) => `<label><span class="block text-xs text-gray-500 mb-1">Início ${esc(b.replace(' Bimestre', ''))} bim.</span>
              <input name="inicio" value="${esc(c.inicios[i])}" placeholder="dd/mm" class="w-full px-2 py-1.5 tabular"></label>`).join('')}
          </div>
          <label class="flex items-center gap-2 text-gray-700"><input type="checkbox" name="automatica" ${c.viradaAutomatica ? 'checked' : ''}> Fazer a virada do ano automaticamente</label>
          <div class="flex items-center gap-3">
            <button class="${classeBotao.secundario} shrink-0 whitespace-nowrap" data-cfg="salvar-calendario" type="button">Salvar datas</button>
            <span class="text-xs text-gray-500">Dia/mês; valem para todos os anos. Ajuste só se o calendário da SEDUC mudar.</span>
          </div>
        </form>
      </div>
    </section>`;
}

async function salvarCalendario() {
  const f = raiz.querySelector('#form-calendario');
  const inicios = [...f.querySelectorAll('[name="inicio"]')].map((i) => i.value.trim());
  try {
    validarCalendario(f.virada.value.trim(), inicios);
  } catch (err) {
    toast(err.message, 'aviso', 6000);
    return;
  }
  carregando(true, 'Salvando o calendário...');
  try {
    estado.config = await api.salvarCalendario({ virada: f.virada.value.trim(), inicios, automatica: f.automatica.checked });
    aplicarCalendario(estado.config);
    toast('Calendário atualizado.', 'ok');
    render();
  } catch (err) {
    toast(err.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
}

async function aoClicar(e) {
  const btn = e.target.closest('[data-cfg]');
  if (!btn) return;
  const acao = btn.dataset.cfg;
  if (acao === 'salvar-calendario') { await salvarCalendario(); return; }
  if (acao === 'validar') { await carregar(); toast('Modelo verificado.', 'info'); }
  if (acao === 'vincular') {
    const valor = raiz.querySelector('#cfg-template').value.trim();
    if (!valor) { toast('Cole o link do Google Docs.', 'aviso'); return; }
    carregando(true, 'Vinculando o modelo...');
    try {
      estado.template = await api.salvarTemplate(valor);
      toast(estado.template.ok ? (estado.template.modo === 'rotulos' ? 'Modelo da escola vinculado: o cabeçalho será preenchido pelos campos.' : 'Modelo vinculado com todos os marcadores.') : 'Modelo vinculado, mas faltam marcadores.', estado.template.ok ? 'ok' : 'aviso', 6000);
      render();
    } catch (err) {
      toast(err.message, 'erro', 7000);
    } finally {
      carregando(false);
    }
  }
  if (acao === 'chave') pedirChave(btn.dataset.perfil, btn.dataset.area);
  if (acao === 'remover-chave' && await confirmar(`Remover a chave de ${btn.dataset.perfil} em ${btn.dataset.area}? Quem usa essa chave não conseguirá mais entrar.`)) {
    await gravarChave(btn.dataset.perfil, btn.dataset.area, '');
  }
}

function pedirChave(perfil, area) {
  const corpo = abrirModal({
    titulo: `Chave de ${CONFIG.ROTULO_PERFIL[perfil]} · ${esc(area)}`,
    largura: 'max-w-sm',
    corpo: `<label class="block text-sm"><span class="block text-gray-700 mb-1.5">Nova chave (mínimo 6 caracteres)</span>
      <input id="nova-chave" type="text" autocomplete="off" class="w-full px-3 py-2 font-mono"></label>
      <p class="text-xs text-gray-500 mt-2">Anote antes de salvar: depois ela não pode ser consultada, só trocada.</p>`,
    acoes: `<button class="${classeBotao.secundario}" data-fechar-modal>Cancelar</button><button class="${classeBotao.primario}" id="btn-salvar-chave">Salvar chave</button>`,
  });
  const rodape = document.querySelector('#modal-root [data-acoes]');
  rodape.querySelector('[data-fechar-modal]').addEventListener('click', fecharModal);
  rodape.querySelector('#btn-salvar-chave').addEventListener('click', async () => {
    const chave = corpo.querySelector('#nova-chave').value.trim();
    if (chave.length < 6) { toast('Use pelo menos 6 caracteres.', 'aviso'); return; }
    fecharModal();
    await gravarChave(perfil, area, chave);
  });
}

async function gravarChave(perfil, area, chave) {
  carregando(true, 'Salvando...');
  try {
    await api.salvarChavePerfil(perfil, area, chave);
    estado.chaves = await api.listChavesPerfil();
    toast(chave ? 'Chave definida.' : 'Chave removida.', 'ok');
    render();
  } catch (err) {
    toast(err.message, 'erro', 7000);
  } finally {
    carregando(false);
  }
}
