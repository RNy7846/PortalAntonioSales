// Configurações do portal da E.E.M.T.I. Antônio Sales.
// Este arquivo é público no GitHub Pages: nunca coloque logins ou PINs aqui.

import { anoLetivoPorData, bimestrePorData, resumoCalendario } from './calendario.js';

export const CONFIG = {
  // Administrador: cole o endereço do Web App (termina em /exec).
  // Com ele preenchido, os professores só informam perfil, login e PIN.
  WEB_APP_URL: 'https://script.google.com/macros/s/AKfycbxtB0JWKStDFo5Uiuz5-xHhI2kvjtQIKQpV1FQCHt3lghd_7pyzdStBHtnyNorFJ8wkHA/exec',

  TIMEOUT_MS: 45000,

  ESCOLA: {
    nome: 'E.E.M.T.I. Antônio Sales',
    nomeCompleto: 'Escola de Ensino Médio em Tempo Integral Antônio Sales',
    secretaria: 'Secretaria da Educação do Estado do Ceará',
    // Calculados pela data de hoje; ao entrar, o site usa os valores do servidor (aplicarCalendario).
    anoLetivo: anoLetivoPorData(new Date()),
    bimestreAtual: bimestrePorData(new Date()),
  },

  // Áreas do conhecimento do Ensino Médio e suas disciplinas.
  AREAS: {
    'Linguagens': ['Língua Portuguesa', 'Inglês', 'Espanhol', 'Artes', 'Educação Física'],
    'Matemática': ['Matemática'],
    'Ciências da Natureza': ['Biologia', 'Física', 'Química'],
    'Ciências Humanas': ['História', 'Geografia', 'Filosofia', 'Sociologia'],
    'Eletivas': ['Eletiva', 'Projeto de Vida', 'Estudo Orientado', 'Formação Cidadã'],
  },
  AREAS_PRINCIPAIS: ['Linguagens', 'Matemática', 'Ciências da Natureza', 'Ciências Humanas'],

  PERFIS: ['Professor', 'PCA', 'Coordenacao'],
  ROTULO_PERFIL: { Professor: 'Professor', PCA: 'PCA', Coordenacao: 'Coordenação' },
  ROTULO_PERFIL_LONGO: { Professor: 'Professor', PCA: 'PCA (Coordenador de Área)', Coordenacao: 'Coordenação' },

  SERIES: ['1ª Série', '2ª Série', '3ª Série'],
  DIFICULDADES: ['Fácil', 'Médio', 'Difícil'],
  TIPOS: ['Múltipla Escolha', 'Discursiva'],
  BIMESTRES: ['1º Bimestre', '2º Bimestre', '3º Bimestre', '4º Bimestre'],
  LETRAS: ['A', 'B', 'C', 'D', 'E'],
  NIVEIS: ['Alto', 'Medio', 'Baixo'],
  ROTULO_NIVEL: { Alto: 'Alto', Medio: 'Médio', Baixo: 'Baixo' },
  STATUS_ALUNO: ['Ativo', 'Transferido', 'Inativo', 'Egresso'],
  TURNOS: ['Integral', 'Manhã', 'Tarde', 'Noite'],

  IMAGEM: {
    maxLado: 1000,
    qualidade: 0.8,
    maxBase64: 4000000,
  },

  BIBLIOTECAS: {
    mammoth: 'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js',
    pdfjs: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
    pdfWorker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js',
    jszip: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
    jspdf: 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
    xlsx: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
  },
};

export const areaDaDisciplina = (disciplina) =>
  Object.keys(CONFIG.AREAS).find((a) => CONFIG.AREAS[a].includes(disciplina)) || '';

// Calendário vigente (ano letivo, bimestre atual, datas). Atualizado a partir do servidor ao entrar.
CONFIG.CALENDARIO = resumoCalendario({});

export function aplicarCalendario(cfg) {
  if (!cfg) return;
  if (cfg.CALENDARIO) CONFIG.CALENDARIO = cfg.CALENDARIO;
  CONFIG.ESCOLA.anoLetivo = Number(cfg.ANO_LETIVO_ATUAL) || CONFIG.CALENDARIO.anoLetivo;
  CONFIG.ESCOLA.bimestreAtual = cfg.BIMESTRE_ATUAL || CONFIG.CALENDARIO.bimestre;
}
