// Calendário escolar automático: ano letivo e bimestre saem da data de hoje.
// Funções puras, sem DOM. O mesmo código é copiado para apps-script/Code.gs por
// apps-script/embutir-motor.js: site, demonstração e servidor calculam igual.

// Padrão aproximado da rede estadual do Ceará. A Coordenação ajusta em Configurações.
const CALENDARIO_PADRAO = {
  VIRADA_ANO: '20/01', // a partir deste dia o ano letivo passa a ser o novo (antes dele, ainda vale o anterior)
  INICIO_BIMESTRES: '02/02, 20/04, 27/07, 05/10',
  VIRADA_AUTOMATICA: 'true',
};

const NOMES_BIMESTRES = ['1º Bimestre', '2º Bimestre', '3º Bimestre', '4º Bimestre'];
const DIAS_NO_MES = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** 'DD/MM' -> número MMDD (ex.: '20/01' -> 120). Devolve 0 se inválido. */
function lerDiaMes(texto) {
  const m = String(texto || '').trim().match(/^(\d{1,2})\/(\d{1,2})$/);
  if (!m) return 0;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > DIAS_NO_MES[mes - 1]) return 0;
  return mes * 100 + dia;
}

function formatarDiaMes(mmdd) {
  const dia = mmdd % 100;
  const mes = Math.floor(mmdd / 100);
  return (dia < 10 ? '0' : '') + dia + '/' + (mes < 10 ? '0' : '') + mes;
}

/** Lê e confere o calendário. Lança erro com mensagem clara se algo não fizer sentido. */
function validarCalendario(virada, inicios) {
  const v = lerDiaMes(virada);
  if (!v) throw new Error('Data da virada inválida. Use dia/mês, por exemplo 20/01.');
  const lista = (Array.isArray(inicios) ? inicios : String(inicios || '').split(','))
    .map((s) => String(s).trim()).filter(Boolean);
  if (lista.length !== 4) throw new Error('Informe o início dos 4 bimestres (dia/mês).');
  const nums = lista.map(lerDiaMes);
  nums.forEach((n, i) => { if (!n) throw new Error('Início do ' + NOMES_BIMESTRES[i] + ' inválido. Use dia/mês.'); });
  for (let i = 1; i < 4; i++) {
    if (nums[i] <= nums[i - 1]) throw new Error('Os bimestres precisam estar em ordem: o ' + NOMES_BIMESTRES[i] + ' começa depois do anterior.');
  }
  if (v >= nums[0]) throw new Error('A virada do ano precisa ser antes do início do 1º Bimestre.');
  return { virada: formatarDiaMes(v), inicios: nums.map(formatarDiaMes) };
}

/** Calendário a partir das configurações da escola; valores ausentes ou inválidos usam o padrão. */
function lerCalendario(cfg) {
  const c = cfg || {};
  let cal;
  try {
    cal = validarCalendario(c.VIRADA_ANO || CALENDARIO_PADRAO.VIRADA_ANO, c.INICIO_BIMESTRES || CALENDARIO_PADRAO.INICIO_BIMESTRES);
  } catch (e) {
    cal = validarCalendario(CALENDARIO_PADRAO.VIRADA_ANO, CALENDARIO_PADRAO.INICIO_BIMESTRES);
  }
  cal.automatica = String(c.VIRADA_AUTOMATICA === undefined ? CALENDARIO_PADRAO.VIRADA_AUTOMATICA : c.VIRADA_AUTOMATICA).toLowerCase() !== 'false';
  return cal;
}

const mesDiaDe = (data) => (data.getMonth() + 1) * 100 + data.getDate();

/** Ano letivo de uma data: antes da virada (início de janeiro) ainda vale o ano anterior. */
function anoLetivoPorData(data, cfg) {
  const d = data || new Date();
  const cal = lerCalendario(cfg);
  return mesDiaDe(d) < lerDiaMes(cal.virada) ? d.getFullYear() - 1 : d.getFullYear();
}

/** Bimestre de uma data. Nas férias de janeiro vale o 4º do ano anterior; depois da virada, o 1º. */
function bimestrePorData(data, cfg) {
  const d = data || new Date();
  const cal = lerCalendario(cfg);
  const md = mesDiaDe(d);
  if (md < lerDiaMes(cal.virada)) return NOMES_BIMESTRES[3];
  let indice = 0;
  cal.inicios.forEach((ini, i) => { if (md >= lerDiaMes(ini)) indice = i; });
  return NOMES_BIMESTRES[indice];
}

/** Tudo o que o site precisa mostrar sobre o calendário. */
function resumoCalendario(cfg, data) {
  const d = data || new Date();
  const cal = lerCalendario(cfg);
  const ano = anoLetivoPorData(d, cfg);
  return {
    anoLetivo: ano,
    bimestre: bimestrePorData(d, cfg),
    virada: cal.virada,
    inicios: cal.inicios,
    viradaAutomatica: cal.automatica,
    proximaVirada: cal.virada + '/' + (ano + 1),
  };
}

export {
  CALENDARIO_PADRAO, NOMES_BIMESTRES, lerDiaMes, validarCalendario, lerCalendario,
  anoLetivoPorData, bimestrePorData, resumoCalendario,
};
