// Leitura da lista de professores colada pela Coordenação (regras puras, sem tela).
// Cada linha: NOME; perfil; área; disciplinas — em qualquer ordem depois do nome, separados por
// ponto e vírgula, tabulação (colado da planilha) ou barra vertical. Só o nome é obrigatório.
// Várias disciplinas: "Português, Inglês", "Português e Inglês" ou uma por campo.

const PARTICULAS = ['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du'];

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const chave = (s) => semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** "JOÃO DA SILVA" → "João da Silva". Siglas sem vogal (ex.: CT) ficam em maiúsculas. */
export function nomeApresentavel(nome) {
  const limpo = String(nome || '').trim().replace(/\s+/g, ' ');
  const misto = limpo !== limpo.toUpperCase() && limpo !== limpo.toLowerCase();
  if (misto) return limpo;
  return limpo.split(' ').map((p, i) => {
    const min = p.toLowerCase();
    if (i > 0 && PARTICULAS.includes(min)) return min;
    if (p.length <= 3 && !/[aeiouáéíóúâêôãõày]/i.test(p)) return p.toUpperCase();
    return min.charAt(0).toUpperCase() + min.slice(1);
  }).join(' ');
}

/** Login a partir do nome: "Ana Cristina" → ana.cristina; "Maria de Souza Lima" → maria.lima. */
export function sugerirLogin(nome, usados = new Set()) {
  const partes = chave(nome).split(' ').filter((p) => p && !PARTICULAS.includes(p));
  if (!partes.length) return '';
  const base = partes.length === 1 ? partes[0] : `${partes[0]}.${partes[partes.length - 1]}`;
  let login = base;
  for (let n = 2; usados.has(login); n += 1) login = `${base}${n}`;
  return login;
}

const PERFIS = {
  professor: 'Professor', professora: 'Professor', prof: 'Professor', profa: 'Professor', docente: 'Professor',
  pca: 'PCA', coordenacao: 'Coordenacao', coordenador: 'Coordenacao', coordenadora: 'Coordenacao', coord: 'Coordenacao',
  gestao: 'Coordenacao', diretor: 'Coordenacao', diretora: 'Coordenacao',
};

const APELIDOS_AREA = {
  linguagens: 'Linguagens', linguagem: 'Linguagens', lc: 'Linguagens', 'linguagens e codigos': 'Linguagens',
  matematica: 'Matemática', mat: 'Matemática',
  natureza: 'Ciências da Natureza', 'ciencias da natureza': 'Ciências da Natureza', cn: 'Ciências da Natureza', cnt: 'Ciências da Natureza',
  humanas: 'Ciências Humanas', 'ciencias humanas': 'Ciências Humanas', ch: 'Ciências Humanas', chs: 'Ciências Humanas',
  eletivas: 'Eletivas', eletiva: 'Eletivas', 'parte diversificada': 'Eletivas',
};

const APELIDOS_DISCIPLINA = {
  portugues: 'Língua Portuguesa', lp: 'Língua Portuguesa', 'lingua portuguesa': 'Língua Portuguesa', redacao: 'Língua Portuguesa',
  ingles: 'Inglês', 'lingua inglesa': 'Inglês', espanhol: 'Espanhol', 'lingua espanhola': 'Espanhol',
  arte: 'Artes', artes: 'Artes', 'ed fisica': 'Educação Física', 'educacao fisica': 'Educação Física', ef: 'Educação Física',
  bio: 'Biologia', fisica: 'Física', quimica: 'Química', hist: 'História', geo: 'Geografia', filo: 'Filosofia', socio: 'Sociologia',
  pv: 'Projeto de Vida', eo: 'Estudo Orientado', 'formacao cidada': 'Formação Cidadã',
};

/** Classifica um campo da linha como perfil, área ou disciplina, usando o catálogo { área: [disciplinas] }. */
function classificar(campo, catalogo) {
  const k = chave(campo);
  if (PERFIS[k]) return { perfil: PERFIS[k] };
  const disciplinas = Object.entries(catalogo).flatMap(([area, lista]) => lista.map((d) => [chave(d), d, area]));
  const porNome = disciplinas.find(([dk]) => dk === k);
  const apelido = APELIDOS_DISCIPLINA[k] && disciplinas.find(([, d]) => d === APELIDOS_DISCIPLINA[k]);
  const disc = porNome || apelido;
  const areaDireta = Object.keys(catalogo).find((a) => chave(a) === k) || (APELIDOS_AREA[k] && catalogo[APELIDOS_AREA[k]] ? APELIDOS_AREA[k] : '');
  if (disc) return { disciplina: disc[1], area: disc[2] };
  if (areaDireta) return { area: areaDireta };
  return null;
}

/**
 * Lê o texto colado e devolve as linhas prontas para revisão.
 * existentes: logins já cadastrados (para não repetir).
 */
export function interpretarLista(texto, catalogo, existentes = []) {
  const usados = new Set(existentes.map((l) => semAcento(l).toLowerCase()));
  const linhas = [];
  String(texto || '').split(/\r?\n/).forEach((bruta) => {
    const campos = bruta.split(/[;\t|]/).map((c) => c.trim()).filter(Boolean);
    if (!campos.length) return;
    if (!linhas.length && ['nome', 'nome completo'].includes(chave(campos[0]))) return; // cabeçalho da planilha
    const item = { nome: nomeApresentavel(campos[0]), login: '', perfil: 'Professor', area: '', disciplinas: [], avisos: [] };
    let areaInformada = '';
    const encontradas = []; // [disciplina, área]
    const aplicar = (c) => {
      if (c.perfil) item.perfil = c.perfil;
      else if (c.disciplina) { if (!encontradas.some(([d]) => d === c.disciplina)) encontradas.push([c.disciplina, c.area]); }
      else areaInformada = c.area;
    };
    campos.slice(1).forEach((campo) => {
      if (/^@/.test(campo)) { item.login = semAcento(campo).toLowerCase().replace(/[^a-z0-9._-]/g, ''); return; }
      const c = classificar(campo, catalogo);
      if (c) return aplicar(c);
      // "Português, Inglês" / "Português e Inglês" / "Português/Inglês"
      const partes = campo.split(/\s*(?:,|\/|\+|&|\se\s)\s*/i).filter(Boolean);
      const lidas = partes.map((p) => classificar(p, catalogo));
      if (partes.length > 1 && lidas.every(Boolean)) lidas.forEach(aplicar);
      else item.avisos.push(`Não reconheci "${campo}".`);
    });
    item.area = areaInformada || (encontradas[0] || [])[1] || '';
    encontradas.forEach(([d]) => {
      if ((catalogo[item.area] || []).includes(d)) item.disciplinas.push(d);
      else item.avisos.push(`${d} não é da área ${item.area}.`);
    });
    if (item.perfil === 'Coordenacao') { item.area = 'Geral'; item.disciplinas = []; }
    if (!item.login || usados.has(item.login)) item.login = sugerirLogin(item.nome, usados);
    usados.add(item.login);
    linhas.push(item);
  });
  return linhas;
}

/** O que ainda falta numa linha antes de criar o usuário. */
export function pendenciaDaLinha(item) {
  if (String(item.nome || '').trim().length < 3) return 'Nome muito curto.';
  if (String(item.login || '').length < 3) return 'Login muito curto.';
  if (item.perfil !== 'Coordenacao' && !item.area) return 'Escolha a área.';
  return '';
}
