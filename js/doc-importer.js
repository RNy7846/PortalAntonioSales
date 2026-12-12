// Importação de documentos (.docx, .pdf, .txt) no navegador.
// - .docx: texto + imagens embutidas (mammoth.js)
// - .pdf: texto por página (pdf.js)
// - .txt: texto puro
// Também contém o parser de questões, a compressão de imagens e o modelo .docx.

import { CONFIG } from './config.js';
import { gerarId } from './ui.js';

const RE_QUESTAO_EXTENSA = /^quest[ãa]o\s*(\d{1,3})\s*[.):\-–]?\s*(.*)$/i;
const RE_QUESTAO_CURTA = /^(\d{1,3})\s*[.)\-–]\s*(.*)$/;
const RE_ALTERNATIVA = /^([a-eA-E])\s*[).]\s*(.*)$/;
const RE_GABARITO = /^(gabarito|resposta)\b(?:\s+da\s+quest[ãa]o)?\s*[:\-–]?\s*(.*)$/i;
const RE_COMENTARIO = /^(coment[áa]rio|resolu[çc][ãa]o|justificativa)\s*[:\-–]?\s*(.*)$/i;
const RE_MARCADOR_IMG = /\[\[IMG:(\d+)\]\]/g;

// ---------- Carregamento de bibliotecas sob demanda ----------

export function carregarScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-src="${src}"]`)) {
      resolve();
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.dataset.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Não foi possível carregar a biblioteca: ${src}`));
    document.head.appendChild(s);
  });
}

async function garantirMammoth() {
  if (!window.mammoth) await carregarScript(CONFIG.BIBLIOTECAS.mammoth);
  return window.mammoth;
}

async function garantirPdfjs() {
  if (!window.pdfjsLib) await carregarScript(CONFIG.BIBLIOTECAS.pdfjs);
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = CONFIG.BIBLIOTECAS.pdfWorker;
  return window.pdfjsLib;
}

async function garantirJSZip() {
  if (!window.JSZip) await carregarScript(CONFIG.BIBLIOTECAS.jszip);
  return window.JSZip;
}

// ---------- Imagens ----------

export function fileParaDataUrl(file) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(leitor.result);
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsDataURL(file);
  });
}

function carregarImagem(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Imagem inválida.'));
    img.src = src;
  });
}

// Redimensiona e converte para JPEG (fundo branco), reduzindo o tamanho antes do envio.
export async function comprimirImagem(src, maxLado = CONFIG.IMAGEM.maxLado, qualidade = CONFIG.IMAGEM.qualidade) {
  const img = await carregarImagem(src);
  const escala = Math.min(1, maxLado / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * escala);
  canvas.height = Math.round(img.height * escala);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', qualidade);
}

// ---------- Leitura de arquivos ----------

function htmlParaTexto(html) {
  const limpo = html
    .replace(/<img[^>]*src="IMG_MARK_(\d+)"[^>]*\/?>/gi, ' [[IMG:$1]] ')
    .replace(/<\/(p|li|h[1-6]|tr|div)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  const area = document.createElement('textarea'); // decodifica entidades sem executar HTML
  area.innerHTML = limpo;
  return area.value;
}

async function lerDocx(file) {
  const mammoth = await garantirMammoth();
  const arrayBuffer = await file.arrayBuffer();
  const imagens = [];
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer }, {
    convertImage: mammoth.images.imgElement(async (imagem) => {
      const idx = imagens.length;
      imagens.push(null); // reserva a posição de forma síncrona
      const base64 = await imagem.read('base64');
      const dataUrl = `data:${imagem.contentType};base64,${base64}`;
      imagens[idx] = await comprimirImagem(dataUrl);
      return { src: `IMG_MARK_${idx}` };
    }),
  });
  return { texto: htmlParaTexto(html), imagens: imagens.filter(Boolean) };
}

async function lerPdf(file) {
  const pdfjs = await garantirPdfjs();
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let texto = '';
  for (let n = 1; n <= pdf.numPages; n++) {
    const pagina = await pdf.getPage(n);
    const conteudo = await pagina.getTextContent();
    let linha = '';
    let yAnterior = null;
    for (const item of conteudo.items) {
      const y = Math.round(item.transform[5]);
      if (yAnterior !== null && Math.abs(y - yAnterior) > 2) {
        texto += linha.trimEnd() + '\n';
        linha = '';
      }
      linha += item.str + ' ';
      yAnterior = y;
    }
    texto += linha.trimEnd() + '\n';
  }
  return { texto, imagens: [] };
}

export async function lerArquivo(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'docx') return lerDocx(file);
  if (ext === 'pdf') return lerPdf(file);
  if (ext === 'txt') return { texto: await file.text(), imagens: [] };
  throw new Error(`Formato não suportado: .${ext}`);
}

// ---------- Parser de questões ----------

// Converte texto bruto em questões. Detecta:
// "1." / "01)" / "Questão 1", alternativas "a)" até "e)" em sequência,
// "Gabarito: X" (inline ou em bloco "1-A 2-C ..."), "Comentário/Resolução:" e marcadores de imagem.
export function parseQuestoes(textoBruto, imagens = []) {
  const linhas = textoBruto.split('\n').map((l) => l.trim()).filter(Boolean);
  const questoes = [];
  const gabaritoGlobal = {};
  let atual = null;
  let modo = 'enunciado';
  let proximaLetra = 0;
  const letras = 'abcde';

  const iniciar = (numero, texto) => {
    atual = { numero, enunciado: texto, alternativas: [], gabarito: '', comentario: '', imagemDataUrl: '' };
    questoes.push(atual);
    modo = 'enunciado';
    proximaLetra = 0;
  };

  for (let linha of linhas) {
    const indices = [...linha.matchAll(RE_MARCADOR_IMG)].map((m) => Number(m[1]));
    linha = linha.replace(RE_MARCADOR_IMG, '').trim();
    const anexarImagens = () => indices.forEach((i) => {
      if (atual && imagens[i] && !atual.imagemDataUrl) atual.imagemDataUrl = imagens[i];
    });

    const gab = linha.match(RE_GABARITO);
    if (gab) {
      const corpo = gab[2];
      const pares = [...corpo.matchAll(/(\d{1,3})\s*[-–.):]?\s*([a-eA-E])\b/g)];
      if (pares.length > 1) {
        pares.forEach((p) => { gabaritoGlobal[Number(p[1])] = p[2].toUpperCase(); });
        continue;
      }
      if (atual) {
        const letra = corpo.match(/^([a-eA-E])\b/);
        if (letra) atual.gabarito = letra[1].toUpperCase();
        const resto = corpo.replace(/^([a-eA-E])\b[.)]?\s*/, '').trim();
        modo = 'comentario';
        if (resto) atual.comentario = resto;
      }
      continue;
    }

    const com = linha.match(RE_COMENTARIO);
    if (com && atual) {
      modo = 'comentario';
      atual.comentario = com[2] || '';
      anexarImagens();
      continue;
    }

    const m = linha.match(RE_QUESTAO_EXTENSA) || linha.match(RE_QUESTAO_CURTA);
    const proximo = questoes.length ? questoes[questoes.length - 1].numero + 1 : 1;
    if (m && Number(m[1]) === proximo) {
      iniciar(Number(m[1]), m[2] || '');
      anexarImagens();
      continue;
    }

    const alt = linha.match(RE_ALTERNATIVA);
    if (atual && alt && alt[1].toLowerCase() === letras[proximaLetra]) {
      atual.alternativas.push({ letra: alt[1].toUpperCase(), texto: alt[2].trim() });
      proximaLetra++;
      modo = 'alternativa';
      anexarImagens();
      continue;
    }

    if (atual) {
      if (modo === 'enunciado') atual.enunciado += '\n' + linha;
      else if (modo === 'alternativa') {
        const ultima = atual.alternativas[atual.alternativas.length - 1];
        ultima.texto += ' ' + linha;
      } else atual.comentario += '\n' + linha;
      anexarImagens();
    }
  }

  // Aplica gabarito em bloco
  questoes.forEach((q) => {
    if (!q.gabarito && gabaritoGlobal[q.numero]) q.gabarito = gabaritoGlobal[q.numero];
  });

  return questoes.map((q) => {
    const tipo = q.alternativas.length >= 2 ? 'Múltipla Escolha' : 'Discursiva';
    const avisos = [];
    if (!q.enunciado.trim()) avisos.push('Enunciado vazio');
    if (tipo === 'Múltipla Escolha' && !q.gabarito) avisos.push('Gabarito não encontrado');
    if (tipo === 'Discursiva' && q.alternativas.length === 1) avisos.push('Apenas uma alternativa detectada');
    return {
      uid: gerarId('rev'),
      numero: q.numero,
      selecionada: avisos.every((a) => a !== 'Enunciado vazio'),
      avisos,
      dados: {
        enunciado: q.enunciado.trim(),
        alternativas: q.alternativas,
        gabarito: q.gabarito,
        comentario: q.comentario.trim(),
        imagemDataUrl: q.imagemDataUrl,
        tipo,
      },
    };
  });
}

// ---------- Modelo .docx para importação padronizada ----------

function xmlEscape(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

export async function gerarModeloDocx() {
  const JSZip = await garantirJSZip();
  const linhas = [
    'E.E.M.T.I. ANTÔNIO SALES - MODELO DE IMPORTAÇÃO - BANCO DE QUESTÕES',
    'Área, disciplina, série (1ª, 2ª ou 3ª Série) e descritor são escolhidos no site, na revisão do lote.',
    'Instruções: cada questão começa com "1." (número sequencial).',
    'Alternativas em sequência: a) b) c) d) e).',
    'Informe o gabarito com "Gabarito: X" logo após as alternativas.',
    'Use "Comentário: ..." para a resolução (opcional).',
    '',
    '1. Uma loja aplicou desconto de 20% sobre um produto de R$ 250,00. Qual o valor pago?',
    'a) R$ 180,00',
    'b) R$ 200,00',
    'c) R$ 210,00',
    'd) R$ 230,00',
    'Gabarito: B',
    'Comentário: 20% de 250 = 50; 250 - 50 = 200.',
    '',
    '2. Explique duas medidas do governo Vargas voltadas aos trabalhadores urbanos.',
    'Comentário: CLT (1943) e salário mínimo (1940), entre outras.',
  ];
  const paragrafos = linhas.map((t) => `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(t)}</w:t></w:r></w:p>`).join('');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragrafos}</w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
