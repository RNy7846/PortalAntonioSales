// Dados da demonstração da E.E.M.T.I. Antônio Sales (Ensino Médio). Pessoas fictícias.
// Os descritores são exemplos: confira a matriz vigente do SPAECE e do ENEM antes de usar em avaliação real.

import { anoLetivoPorData, bimestrePorData } from './calendario.js';

// As datas de exemplo foram escritas como se hoje fosse 06/12/2026. Elas são deslocadas para
// acompanhar a data real: a demonstração sempre mostra o ano letivo e o bimestre correntes.
const HOJE = new Date();
const ANO = anoLetivoPorData(HOJE);
const BIMESTRE = bimestrePorData(HOJE);
const DESLOCAMENTO = HOJE.getTime() - Date.parse('2026-12-06T12:00:00.000Z');
const quando = (iso) => new Date(Date.parse(iso) + DESLOCAMENTO).toISOString();
const dia = (data) => quando(`${data}T12:00:00.000Z`).slice(0, 10);
const PIN_DEMO = '1234';

// --- Usuários ---

const USUARIOS = [
  ['u_helena', 'Helena Teixeira', 'helena.teixeira', 'Coordenacao', 'Geral', ''],
  ['u_claudia', 'Cláudia Brito', 'claudia.brito', 'PCA', 'Linguagens', 'Língua Portuguesa'],
  ['u_rogerio', 'Rogério Tavares', 'rogerio.tavares', 'PCA', 'Matemática', 'Matemática'],
  ['u_patricia', 'Patrícia Lemos', 'patricia.lemos', 'PCA', 'Ciências da Natureza', 'Biologia'],
  ['u_sergio', 'Sérgio Pontes', 'sergio.pontes', 'PCA', 'Ciências Humanas', 'Filosofia'],
  ['u_fernanda', 'Fernanda Albuquerque', 'fernanda.albuquerque', 'Professor', 'Linguagens', 'Língua Portuguesa'],
  ['u_daniel', 'Daniel Freitas', 'daniel.freitas', 'Professor', 'Linguagens', 'Inglês'],
  ['u_marcos', 'Marcos Vieira', 'marcos.vieira', 'Professor', 'Matemática', 'Matemática'],
  ['u_ricardo', 'Ricardo Mendes', 'ricardo.mendes', 'Professor', 'Ciências da Natureza', 'Física'],
  ['u_juliana', 'Juliana Castro', 'juliana.castro', 'Professor', 'Ciências da Natureza', 'Química'],
  ['u_tiago', 'Tiago Siqueira', 'tiago.siqueira', 'Professor', 'Ciências da Natureza', 'Biologia'],
  ['u_livia', 'Lívia Barros', 'livia.barros', 'Professor', 'Ciências Humanas', 'História'],
  ['u_paulo', 'Paulo Gurgel', 'paulo.gurgel', 'Professor', 'Ciências Humanas', 'Geografia'],
].map(([id, nome, login, perfil, area, disciplina]) => ({
  id, nome, login, pin_demo: PIN_DEMO, perfil, area, disciplina, ativo: true, atualizado_em: `${ANO}-02-02T11:00:00.000Z`,
}));

const pessoa = (id) => USUARIOS.find((u) => u.id === id);

// --- Questões ---

const alt = (...textos) => textos.map((texto, i) => ({ letra: 'ABCDE'[i], texto }));

const Q = (id, autorId, disciplina, area, serie, descritor, dificuldade, tags, enunciado, alternativas, gabarito, comentario) => ({
  id, area, disciplina, serie, descritor, dificuldade,
  tipo: alternativas.length ? 'Múltipla Escolha' : 'Discursiva',
  autor_id: autorId, autor_nome: pessoa(autorId).nome, tags, enunciado,
  imagem_file_id: '', imagem_url: '', alternativas, gabarito, comentario,
});

const QUESTOES = [
  Q('q01', 'u_marcos', 'Matemática', 'Matemática', '1ª Série', 'ENEM: resolver problema com função afim', 'Médio', 'função afim, tarifa',
    'Em Fortaleza, uma corrida de táxi custa R$ 5,50 de bandeirada mais R$ 2,80 por quilômetro rodado. Quanto paga um passageiro que percorre 12 km?',
    alt('R$ 33,60', 'R$ 39,10', 'R$ 41,30', 'R$ 44,90'), 'B', 'f(x) = 5,50 + 2,80x. Para x = 12: 5,50 + 33,60 = 39,10.'),
  Q('q02', 'u_marcos', 'Matemática', 'Matemática', '3ª Série', 'SPAECE: resolver problema envolvendo porcentagem', 'Fácil', 'porcentagem, desconto',
    'Uma loja do Centro oferece 15% de desconto no pagamento à vista de um celular que custa R$ 1.200,00. Qual é o valor à vista?',
    alt('R$ 1.020,00', 'R$ 1.050,00', 'R$ 1.080,00', 'R$ 1.185,00'), 'A', '15% de 1.200 = 180. 1.200 − 180 = 1.020.'),
  Q('q03', 'u_marcos', 'Matemática', 'Matemática', '3ª Série', 'ENEM: calcular probabilidade de evento simples', 'Médio', 'probabilidade',
    'Numa urna há 6 bolas azuis, 4 vermelhas e 2 brancas. Retirando uma bola ao acaso, qual a probabilidade de ela não ser azul?',
    alt('1/6', '1/3', '1/2', '2/3'), 'C', 'Não azuis: 4 + 2 = 6 de 12 bolas, ou seja, 6/12 = 1/2.'),
  Q('q04', 'u_marcos', 'Matemática', 'Matemática', '2ª Série', 'ENEM: reconhecer progressão aritmética em situação-problema', 'Médio', 'progressão aritmética',
    'Um aluno decidiu ler 10 páginas no primeiro dia e, a cada dia seguinte, 4 páginas a mais que no anterior. Quantas páginas ele lerá no 15º dia?',
    alt('56', '60', '66', '70'), 'C', 'a15 = a1 + 14r = 10 + 14 · 4 = 66.'),
  Q('q05', 'u_ricardo', 'Física', 'Ciências da Natureza', '1ª Série', 'ENEM: calcular velocidade média', 'Fácil', 'cinemática',
    'Um ônibus sai de Fortaleza às 8h e chega a Sobral, a 234 km, às 11h. Qual foi a velocidade média da viagem?',
    alt('58 km/h', '68 km/h', '78 km/h', '88 km/h'), 'C', 'v = Δs / Δt = 234 km / 3 h = 78 km/h.'),
  Q('q06', 'u_ricardo', 'Física', 'Ciências da Natureza', '1ª Série', 'ENEM: aplicar a segunda lei de Newton', 'Médio', 'dinâmica, Newton',
    'Uma força resultante de 30 N age sobre um carrinho de 6 kg, inicialmente em repouso. Qual é a aceleração adquirida?',
    alt('0,2 m/s²', '5 m/s²', '24 m/s²', '180 m/s²'), 'B', 'F = m · a, logo a = 30 / 6 = 5 m/s².'),
  Q('q07', 'u_ricardo', 'Física', 'Ciências da Natureza', '2ª Série', 'ENEM: relacionar escalas termométricas', 'Médio', 'termologia',
    'Em um dia de calor no sertão, um termômetro marcou 40 °C. Qual é essa temperatura na escala Fahrenheit?',
    alt('72 °F', '86 °F', '104 °F', '112 °F'), 'C', 'F = 1,8 · C + 32 = 72 + 32 = 104 °F.'),
  Q('q08', 'u_juliana', 'Química', 'Ciências da Natureza', '1ª Série', 'ENEM: identificar processos de separação de misturas', 'Fácil', 'misturas',
    'Nas salinas de Aracati, o sal é obtido deixando a água do mar em tanques rasos expostos ao sol. Esse processo de separação é a:',
    alt('filtração', 'decantação', 'evaporação', 'destilação fracionada'), 'C', 'A água evapora com o calor do sol e o sal permanece nos tanques.'),
  Q('q09', 'u_juliana', 'Química', 'Ciências da Natureza', '1ª Série', 'ENEM: interpretar informações da tabela periódica', 'Médio', 'tabela periódica',
    'Um átomo neutro tem 17 prótons e 18 nêutrons. Quantos elétrons ele possui e qual é seu número de massa?',
    alt('17 elétrons e massa 35', '18 elétrons e massa 35', '17 elétrons e massa 17', '35 elétrons e massa 18'), 'A', 'Átomo neutro: elétrons = prótons = 17. A = Z + N = 17 + 18 = 35.'),
  Q('q10', 'u_juliana', 'Química', 'Ciências da Natureza', '2ª Série', 'ENEM: calcular concentração comum de soluções', 'Médio', 'soluções',
    'Um soro caseiro foi preparado com 20 g de açúcar em 500 mL de água. Qual é a concentração de açúcar em g/L?',
    alt('4 g/L', '10 g/L', '25 g/L', '40 g/L'), 'D', 'C = m / V = 20 g / 0,5 L = 40 g/L.'),
  Q('q11', 'u_tiago', 'Biologia', 'Ciências da Natureza', '1ª Série', 'ENEM: relacionar organelas às suas funções', 'Fácil', 'citologia',
    'Células musculares de atletas têm grande quantidade de uma organela ligada à liberação de energia. Que organela é essa?',
    alt('Ribossomo', 'Mitocôndria', 'Complexo golgiense', 'Lisossomo'), 'B', 'A respiração celular, que libera energia, ocorre nas mitocôndrias.'),
  Q('q12', 'u_tiago', 'Biologia', 'Ciências da Natureza', '1ª Série', 'ENEM: interpretar cadeias e teias alimentares', 'Médio', 'ecologia',
    'Na caatinga, o capim é comido pelo preá, que é caçado pela jiboia, que pode ser presa do gavião. Nessa cadeia, a jiboia é:',
    alt('produtora', 'consumidora primária', 'consumidora secundária', 'decompositora'), 'C', 'Ela se alimenta de um consumidor primário (o preá), sendo consumidora secundária.'),
  Q('q13', 'u_tiago', 'Biologia', 'Ciências da Natureza', '2ª Série', 'ENEM: aplicar a primeira lei de Mendel', 'Difícil', 'genética',
    'Do cruzamento de dois heterozigotos (Aa x Aa) para uma característica com dominância completa, qual é a proporção esperada de descendentes com fenótipo recessivo?',
    alt('0%', '25%', '50%', '75%'), 'B', 'Genótipos: 1 AA : 2 Aa : 1 aa. Só aa expressa o recessivo: 1/4 = 25%.'),
  Q('q14', 'u_fernanda', 'Língua Portuguesa', 'Linguagens', '3ª Série', 'SPAECE: inferir uma informação implícita em um texto', 'Médio', 'leitura, inferência',
    'Leia: "Depois que a biblioteca passou a abrir no intervalo do almoço, a fila para pegar livros emprestados virou rotina."\n\nDo trecho, pode-se concluir que:',
    alt('a biblioteca ficou sem livros', 'os alunos passaram a usar mais a biblioteca', 'o intervalo do almoço foi reduzido', 'os empréstimos foram suspensos'), 'B', 'A fila "virou rotina" indica aumento da procura após a mudança de horário.'),
  Q('q15', 'u_fernanda', 'Língua Portuguesa', 'Linguagens', '2ª Série', 'ENEM: reconhecer relações de coesão por conectivos', 'Difícil', 'coesão, conectivos',
    'Assinale a alternativa em que o conectivo estabelece relação de causa.',
    alt('Estudou muito, portanto foi aprovado.', 'Estudou muito, embora estivesse cansado.', 'Estudou muito; contudo, não foi aprovado.', 'Foi aprovado porque estudou muito.'), 'D', '"Porque" introduz a causa; "portanto" indica conclusão; "embora" e "contudo", concessão e oposição.'),
  Q('q16', 'u_fernanda', 'Língua Portuguesa', 'Linguagens', '1ª Série', 'SPAECE: identificar a finalidade de textos de diferentes gêneros', 'Fácil', 'gêneros textuais',
    'Um texto publicado no mural da escola convida os alunos para o Festival de Talentos, informando data, local e como se inscrever. Sua finalidade principal é:',
    alt('narrar uma história', 'divulgar e convidar para um evento', 'defender uma opinião', 'ensinar um procedimento'), 'B', 'Trata-se de um anúncio/convite: o objetivo é divulgar o evento.'),
  Q('q17', 'u_daniel', 'Inglês', 'Linguagens', '2ª Série', 'ENEM: identificar a ideia principal de texto em língua inglesa', 'Médio', 'reading',
    'Read: "Students who sleep at least eight hours a night tend to remember more of what they studied the day before."\n\nThe main idea of the sentence is that:',
    alt('students should study at night', 'sleep helps memory', 'eight hours of study is ideal', 'students forget everything'), 'B', 'O texto relaciona dormir bem com lembrar mais do que foi estudado.'),
  Q('q18', 'u_livia', 'História', 'Ciências Humanas', '1ª Série', 'ENEM: analisar transformações do trabalho na Revolução Industrial', 'Médio', 'Revolução Industrial',
    'Uma das mudanças trazidas pela Revolução Industrial na Inglaterra do século XVIII foi:',
    alt('o fim do trabalho assalariado', 'a substituição da manufatura pela produção mecanizada nas fábricas', 'a volta da população para o campo', 'a proibição do trabalho infantil desde o início'), 'B', 'As máquinas e o sistema fabril substituíram a produção manufatureira.'),
  Q('q19', 'u_livia', 'História', 'Ciências Humanas', '3ª Série', 'ENEM: relacionar o governo Vargas aos direitos trabalhistas', 'Médio', 'Era Vargas',
    'Explique duas medidas do governo Getúlio Vargas voltadas aos trabalhadores urbanos e o interesse político envolvido.',
    [], '', 'Esperado: CLT (1943), salário mínimo (1940), carteira de trabalho; aproximação com os trabalhadores e controle dos sindicatos.'),
  Q('q20', 'u_paulo', 'Geografia', 'Ciências Humanas', '3ª Série', 'ENEM: analisar estratégias de convivência com o semiárido', 'Médio', 'semiárido, água',
    'No semiárido cearense, a construção de cisternas de placas em comunidades rurais tem como principal objetivo:',
    alt('irrigar grandes lavouras de exportação', 'armazenar água da chuva para o período seco', 'substituir os açudes públicos', 'aumentar o volume dos rios perenes'), 'B', 'As cisternas guardam a água da chuva para consumo nos meses de estiagem.'),
  Q('q21', 'u_paulo', 'Geografia', 'Ciências Humanas', '1ª Série', 'ENEM: utilizar coordenadas geográficas', 'Fácil', 'cartografia',
    'A linha do Equador é a referência para medir:',
    alt('a longitude', 'a latitude', 'a altitude', 'o fuso horário'), 'B', 'A latitude é contada a partir do Equador (0°), para norte ou para sul.'),
];

// --- Provas no fluxo (4º bimestre) ---

const h = (data, autorId, acao, de, para, comentario = '') => {
  const u = pessoa(autorId);
  return { data, autor_id: u.id, autor: u.nome, perfil: u.perfil, acao, de, para, comentario };
};

const P = (id, autorId, disciplina, serie, turmas, questoes, status, historico, extra = {}) => {
  const u = pessoa(autorId);
  const area = extra.area || QUESTOES.find((q) => q.id === questoes[0]).area;
  return {
    id, titulo: extra.titulo || `Avaliação Bimestral de ${disciplina}`, tipo_caderno: 'Disciplina', area,
    disciplinas: [disciplina], serie, turmas, bimestre: BIMESTRE, ano_letivo: ANO, data_aplicacao: extra.data || dia('2026-12-16'),
    valor: '10,0', autor_id: u.id, autor_nome: u.nome, pca_id: '', pca_nome: '', coordenador_id: '', coordenador_nome: '',
    status, questoes_ids: questoes, provas_origem_ids: [], embaralhar_alternativas: false, historico,
    observacao_revisao: extra.observacao || '', pdf_file_id: '', atualizado_em: historico.length ? historico[historico.length - 1].data : quando('2026-11-20T12:00:00.000Z'),
    ...extra.campos,
  };
};

const PCA_NAT = { pca_id: 'u_patricia', pca_nome: 'Patrícia Lemos' };

const PROVAS = [
  P('p01', 'u_ricardo', 'Física', '1ª Série', ['1º A', '1º B'], ['q05', 'q06'], 'Aguardando PCA',
    [h(quando('2026-12-02T14:10:00.000Z'), 'u_ricardo', 'enviar_pca', 'Rascunho', 'Aguardando PCA')]),
  P('p02', 'u_juliana', 'Química', '1ª Série', ['1º A', '1º B'], ['q08', 'q09'], 'Aguardando PCA',
    [h(quando('2026-12-03T10:25:00.000Z'), 'u_juliana', 'enviar_pca', 'Rascunho', 'Aguardando PCA')]),
  P('p03', 'u_tiago', 'Biologia', '1ª Série', ['1º A', '1º B'], ['q11', 'q12'], 'Aguardando PCA',
    [h(quando('2026-12-04T16:40:00.000Z'), 'u_tiago', 'enviar_pca', 'Rascunho', 'Aguardando PCA')]),
  P('p04', 'u_marcos', 'Matemática', '3ª Série', ['3º A', '3º B'], ['q02', 'q03'], 'Aguardando Coordenação', [
    h(quando('2026-11-27T09:00:00.000Z'), 'u_marcos', 'enviar_pca', 'Rascunho', 'Aguardando PCA'),
    h(quando('2026-12-01T15:30:00.000Z'), 'u_rogerio', 'enviar_coordenacao', 'Aguardando PCA', 'Aguardando Coordenação'),
  ], { campos: { pca_id: 'u_rogerio', pca_nome: 'Rogério Tavares' } }),
  P('p05', 'u_fernanda', 'Língua Portuguesa', '2ª Série', ['2º A', '2º B'], ['q15'], 'Ajustes solicitados', [
    h(quando('2026-11-28T11:15:00.000Z'), 'u_fernanda', 'enviar_pca', 'Rascunho', 'Aguardando PCA'),
    h(quando('2026-12-03T08:50:00.000Z'), 'u_claudia', 'devolver_professor', 'Aguardando PCA', 'Ajustes solicitados',
      'A prova tem só uma questão. Inclua ao menos mais duas de leitura com descritor do SPAECE.'),
  ], { observacao: 'A prova tem só uma questão. Inclua ao menos mais duas de leitura com descritor do SPAECE.', campos: { pca_id: 'u_claudia', pca_nome: 'Cláudia Brito' } }),
  P('p06', 'u_livia', 'História', '1ª Série', ['1º A', '1º B'], ['q18'], 'Aprovada para impressão', [
    h(quando('2026-11-24T13:00:00.000Z'), 'u_livia', 'enviar_pca', 'Rascunho', 'Aguardando PCA'),
    h(quando('2026-11-26T10:00:00.000Z'), 'u_sergio', 'enviar_coordenacao', 'Aguardando PCA', 'Aguardando Coordenação'),
    h(quando('2026-12-01T09:20:00.000Z'), 'u_helena', 'aprovar', 'Aguardando Coordenação', 'Aprovada para impressão'),
  ], { campos: { pca_id: 'u_sergio', pca_nome: 'Sérgio Pontes', coordenador_id: 'u_helena', coordenador_nome: 'Helena Teixeira' } }),
  P('p07', 'u_paulo', 'Geografia', '3ª Série', ['3º A', '3º B'], ['q20'], 'Impressa', [
    h(quando('2026-11-18T10:00:00.000Z'), 'u_paulo', 'enviar_pca', 'Rascunho', 'Aguardando PCA'),
    h(quando('2026-11-19T14:00:00.000Z'), 'u_sergio', 'enviar_coordenacao', 'Aguardando PCA', 'Aguardando Coordenação'),
    h(quando('2026-11-21T08:30:00.000Z'), 'u_helena', 'aprovar', 'Aguardando Coordenação', 'Aprovada para impressão'),
    h(quando('2026-11-25T07:45:00.000Z'), 'u_helena', 'marcar_impressa', 'Aprovada para impressão', 'Impressa'),
  ], { campos: { pca_id: 'u_sergio', pca_nome: 'Sérgio Pontes', coordenador_id: 'u_helena', coordenador_nome: 'Helena Teixeira' } }),
  P('p08', 'u_marcos', 'Matemática', '2ª Série', ['2º A', '2º B'], ['q04'], 'Rascunho', []),
  P('p09', 'u_daniel', 'Inglês', '2ª Série', ['2º A', '2º B'], ['q17'], 'Aguardando PCA',
    [h(quando('2026-12-05T17:05:00.000Z'), 'u_daniel', 'enviar_pca', 'Rascunho', 'Aguardando PCA')]),
  // 2ª série de Ciências da Natureza: três provas já reunidas pelo PCA em um caderno.
  P('p11', 'u_ricardo', 'Física', '2ª Série', ['2º A', '2º B'], ['q07'], 'Aguardando PCA', [
    h(quando('2026-11-25T10:00:00.000Z'), 'u_ricardo', 'enviar_pca', 'Rascunho', 'Aguardando PCA'),
    h(quando('2026-11-29T16:00:00.000Z'), 'u_patricia', 'consolidar', 'Aguardando PCA', 'Aguardando PCA', 'Reunida no caderno "Caderno de Ciências da Natureza · 2ª Série"'),
  ]),
  P('p12', 'u_juliana', 'Química', '2ª Série', ['2º A', '2º B'], ['q10'], 'Aguardando PCA', [
    h(quando('2026-11-26T09:30:00.000Z'), 'u_juliana', 'enviar_pca', 'Rascunho', 'Aguardando PCA'),
    h(quando('2026-11-29T16:00:00.000Z'), 'u_patricia', 'consolidar', 'Aguardando PCA', 'Aguardando PCA', 'Reunida no caderno "Caderno de Ciências da Natureza · 2ª Série"'),
  ]),
  P('p13', 'u_tiago', 'Biologia', '2ª Série', ['2º A', '2º B'], ['q13'], 'Aguardando PCA', [
    h(quando('2026-11-27T11:45:00.000Z'), 'u_tiago', 'enviar_pca', 'Rascunho', 'Aguardando PCA'),
    h(quando('2026-11-29T16:00:00.000Z'), 'u_patricia', 'consolidar', 'Aguardando PCA', 'Aguardando PCA', 'Reunida no caderno "Caderno de Ciências da Natureza · 2ª Série"'),
  ]),
  {
    ...P('p10', 'u_patricia', 'Física', '2ª Série', ['2º A', '2º B'], ['q07', 'q10', 'q13'], 'Aguardando Coordenação', [
      h(quando('2026-11-29T16:00:00.000Z'), 'u_patricia', 'consolidar', '', 'Aguardando PCA', 'Caderno montado com Física, Química, Biologia'),
      h(quando('2026-11-30T08:10:00.000Z'), 'u_patricia', 'enviar_coordenacao', 'Aguardando PCA', 'Aguardando Coordenação'),
    ], { titulo: 'Caderno de Ciências da Natureza · 2ª Série', campos: PCA_NAT }),
    tipo_caderno: 'Area_Consolidada', disciplinas: ['Física', 'Química', 'Biologia'], provas_origem_ids: ['p11', 'p12', 'p13'],
  },
];

// --- Turmas e alunos ---

const TURMAS = ['1º A', '1º B', '2º A', '2º B', '3º A', '3º B'];
// Diretores(as) de turma da demonstração: uma pessoa pode dirigir nenhuma, uma ou várias turmas
const DIRETORES = { '1º A': ['u_fernanda', 'Fernanda Albuquerque'], '2º B': ['u_fernanda', 'Fernanda Albuquerque'], '3º A': ['u_ricardo', 'Ricardo Mendes'] };

// [nome, turma, desempenho, baixaVisao, status]
const LISTA = [
  ['Maria Eduarda Lima', '1º A', 'Alto'], ['Pedro Henrique Sousa', '1º A', 'Baixo'], ['Ana Clara Rodrigues', '1º A', 'Medio', true],
  ['João Victor Araújo', '1º A', 'Baixo'], ['Larissa Monteiro', '1º A', 'Alto'], ['Francisco Gabriel Costa', '1º A', 'Medio'],
  ['Ana Júlia Pereira', '1º A', 'Medio'], ['Carlos Eduardo Nunes', '1º A', 'Baixo'], ['Letícia Holanda', '1º A', 'Alto'],
  ['Matheus Oliveira', '1º A', 'Medio'], ['Kauã Santos', '1º A', 'Baixo'], ['Beatriz Cavalcante', '1º A', 'Alto'],
  ['Lucas Gabriel Ferreira', '1º A', 'Medio'], ['Raquel Bezerra', '1º A', 'Baixo', true], ['Davi Lucca Martins', '1º A', 'Medio'],
  ['Sabrina Alencar', '1º A', 'Alto'], ['Antônio Marcos Freitas', '1º A', 'Medio'], ['Erick Sampaio', '1º A', 'Baixo'],
  ['Vitória Maciel', '1º A', 'Alto'], ['Samuel Brito', '1º A', 'Medio'], ['Jamile Rocha', '1º A', 'Baixo'],
  ['Gustavo Pinheiro', '1º A', 'Medio'], ['Emanuelly Castro', '1º A', 'Alto'], ['Iago Moreira', '1º A', 'Baixo'],
  ['Wesley Bezerra', '1º A', 'Medio', false, 'Transferido'],
  ['Isabela Magalhães', '1º B', 'Alto'], ['Rafael Uchôa', '1º B', 'Medio'], ['Clara Benevides', '1º B', 'Baixo'], ['Natanael Ribeiro', '1º B', 'Medio'],
  ['Yasmin Feitosa', '2º A', 'Alto'], ['Ruan Carlos Barros', '2º A', 'Baixo'], ['Thaís Gomes', '2º A', 'Medio'],
  ['Diego Fontes', '2º B', 'Medio'], ['Elisa Brandão', '2º B', 'Alto', true], ['Wanderson Queiroz', '2º B', 'Baixo'],
  ['Giovana Lins', '3º A', 'Alto'], ['Hugo Menezes', '3º A', 'Medio'], ['Iara Sampaio', '3º A', 'Baixo'],
  ['Júlio César Feitosa', '3º B', 'Medio'], ['Lívia Arruda', '3º B', 'Alto'], ['Otávio Bastos', '3º B', 'Medio'],
];

function normalizar(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

const ALUNOS = LISTA.map(([nome, turma, desempenho, baixaVisao = false, status = 'Ativo'], i) => ({
  matricula: String(ANO * 1000 + i + 1),
  nome,
  nome_normalizado: normalizar(nome),
  turma_atual: turma,
  ano_letivo: ANO,
  status,
  baixa_visao: baixaVisao,
  desempenho,
  restricoes: [],
  observacoes: '',
  historico: [],
  atualizado_em: `${ANO}-02-01T10:00:00.000Z`,
}));

const mat = (nome) => ALUNOS.find((a) => a.nome === nome).matricula;
ALUNOS.find((a) => a.nome === 'Pedro Henrique Sousa').restricoes = [mat('João Victor Araújo')];
ALUNOS.find((a) => a.nome === 'Larissa Monteiro').restricoes = [mat('Lucas Gabriel Ferreira')];

// Espelho do 1º A salvo com 20 alunos: os outros 4 aparecem como novos sem carteira.
const sentados = ALUNOS.filter((a) => a.turma_atual === '1º A' && a.status === 'Ativo').slice(0, 20);
const assentos = {};
sentados.forEach((a, i) => { assentos[`${Math.floor(i / 6)},${i % 6}`] = a.matricula; });
assentos['3,5'] = mat('Wesley Bezerra'); // transferido: a carteira é liberada ao abrir o espelho

export const SEED = {
  pinDemo: PIN_DEMO,
  usuarios: USUARIOS,
  questoes: QUESTOES,
  provas: PROVAS,
  turmas: TURMAS.map((nome) => ({
    id_turma: `${normalizar(nome).replace(/ /g, '_')}_${ANO}`,
    nome_turma: nome, serie: `${nome[0]}ª Série`, turno: 'Integral', ano_letivo: ANO, ativa: true,
    diretor_turma_id: DIRETORES[nome]?.[0] || '', diretor_turma_nome: DIRETORES[nome]?.[1] || '', atualizado_em: `${ANO}-02-01T10:00:00.000Z`,
  })),
  alunos: ALUNOS,
  espelhos: [{
    id: `esp_${normalizar('1º A').replace(/ /g, '_')}_${ANO}`,
    turma: '1º A',
    ano_letivo: ANO,
    linhas: 5,
    colunas: 6,
    posicao_lousa: 'topo',
    layout: { bloqueados: ['4,5'], assentos },
    regras: { tutoria: true, priorizarBaixaVisao: true },
    atualizado_em: `${ANO}-02-01T10:00:00.000Z`,
  }],
  logs: [{
    data_hora: `${ANO}-02-01T10:00:00.000Z`, origem: 'exemplo', arquivo: '—',
    inseridos: LISTA.length, atualizados_turma: 0, desativados: 0, reativados: 0, resumo: 'Carga inicial da demonstração',
  }],
};
