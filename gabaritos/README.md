# Correção de cartões (Gabaritos)

Correção de provas de múltipla escolha pelo navegador. O sistema gera cartões-resposta com QR Code,
lê as fotos dos cartões preenchidos e monta a planilha de notas.

Faz parte do **Portal Pedagógico** (aba *Correção*) e é publicada na pasta `../correcao`:

- só abre com o **login do Portal** (`src/portal/PortalGate.tsx`). A página carrega o cliente do Portal
  (`../js/api.js`) em tempo de execução, então o token, o modo demonstração e as permissões são os mesmos;
- **Nova avaliação > Trazer prova do Portal** cria a avaliação a partir de uma prova aprovada: gabarito do
  caderno impresso, disciplinas e alunos das turmas (`src/services/portal.ts`, `src/domain/portal.ts`);
- **Enviar notas ao Portal**, na etapa Notas, grava as notas na aba `correcoes` da planilha;
- a avaliação avulsa continua igual;
- cada login tem o próprio banco local (IndexedDB) neste navegador.

- Manual de uso: [docs/USO.md](docs/USO.md)
- Testes da leitura com imagens simuladas: [docs/BENCHMARK_OMR.md](docs/BENCHMARK_OMR.md)

## Funcionamento

O site tem dois modos, escolhidos em cada aparelho na primeira vez que ele é aberto:

- Coordenação (menus Avaliações, Turmas e Configurações). As turmas 1º, 2º e 3º ano (A, B e C) já
  vêm cadastradas. A avaliação começa pelo caderno de prova (Linguagens, Ciências Humanas,
  Matemática ou Ciências da Natureza). A coordenação informa o intervalo de questões de cada
  disciplina (a ordem muda de prova para prova); os intervalos ficam fixos depois que os cartões são
  gerados. A nota segue a tabela da escola: acertos / questões x 10, arredondada para o 0,5 mais
  próximo, por disciplina e no caderno inteiro.
  Cada avaliação tem duas etapas:
  1. Gabarito (opcional): as respostas corretas, se a coordenação já tiver.
  2. Cartões: PDF A4 para imprimir. Cada turma começa pela folha da turma (QR Codes com a avaliação,
     os estudantes, os códigos dos cartões e o gabarito, comprimidos) e pela máscara do gabarito
     (respostas certas pintadas, ou em branco), seguidas de um cartão por estudante.
- Professor (menus Avaliações e Configurações). Lê a folha da turma com a câmera (ou abre o PDF ou
  uma foto dela), sem precisar receber arquivo nenhum, e segue três etapas:
  1. Gabarito: já vem pronto se estava na folha da turma; se não, o app lê a foto da máscara
     preenchida (ou as respostas são digitadas).
  2. Correção: pela câmera (o app reconhece o cartão e tira a foto sozinho quando a folha inteira
     está enquadrada) ou enviando fotos. A leitura roda em segundo plano e só pede revisão quando há
     dúvida (marcação dupla ou fraca, rasura, QR ilegível, foto repetida).
  3. Notas: conferência, PDF das notas para compartilhar (WhatsApp, e-mail) e planilha Excel (uma
     aba por turma e um resumo, com a nota de cada disciplina do caderno e a nota geral) ou CSV.

## Publicação

Não há publicação separada: `npm run build` gera a versão final em `../correcao`, que vai para o
GitHub junto com o Portal (Settings > Pages > Deploy from a branch > main / (root)).

## Desenvolvimento

Requer Node.js 20 ou superior.

```
npm install
npm run dev
```

`npm run dev` serve só esta pasta, sem o Portal: o login não funciona ali. Para testar com o Portal,
rode `npm run build` e sirva a pasta do Portal (`python -m http.server 5173` na pasta de cima); a
correção fica em http://localhost:5173/correcao/.

## Testes

```
npm test
```

- `testes/unidade.test.ts`: cálculo de notas (pesos, questões anuladas, arredondamento, mais de uma
  resposta aceita, nota alterada), reconhecimento de turmas, importação, layout do cartão, QR,
  classificação das marcações e homografia.
- `testes/planilha.test.ts`: planilha XLSX e CSV.
- `testes/camera.test.ts`: reconhecimento do cartão no modo câmera, na resolução do vídeo.
- `testes/cadernos.test.ts`: cadernos por área, faixas de questões por disciplina, nota de cada
  disciplina, planilha e envio da divisão na folha da turma.
- `testes/notasPdf.test.ts`: PDF das notas para compartilhar (colunas por disciplina, quebra de
  página, prova avulsa).
- `testes/folha.test.ts`: folha da turma (dados divididos em vários QR Codes, leitura de todos os
  códigos de uma página, recebimento no aparelho do professor) e código da máscara.
- `testes/omr-benchmark.test.ts`: leitura completa sobre fotos simuladas. Só roda se as imagens
  existirem. Para gerá-las (precisa de Python 3):

```
$env:GERAR_FIXTURES = "1"; npx vitest run testes/gerar-fixtures.test.ts; Remove-Item Env:GERAR_FIXTURES
python -m venv testes/py/.venv
testes/py/.venv/Scripts/pip install -r testes/py/requirements.txt
testes/py/.venv/Scripts/python testes/py/sintetico.py
npm test
```

Com 38 imagens simuladas em 12 condições (inclinada, girada, sombra, pouca luz, amassada etc.), o QR
foi lido em 97,4% dos casos e nenhuma resposta errada foi aceita automaticamente. Todas as marcações
ambíguas foram para revisão. Esses números são de imagens simuladas; antes de usar numa prova,
teste com cartões impressos e fotos do seu celular.

## Estrutura

```
src/
  db/          banco local (IndexedDB com Dexie), turmas padrão, configurações
  domain/      notas, planilhas, importação, QR, PDF dos cartões, resultados
  omr/         leitura dos cartões: quadrados de referência, homografia, QR, bolhas, Web Worker
  services/    fila de correção, ações, backup
  pages/       telas
  components/  menu, etapas, importação de planilha, componentes visuais
public/sw.js   cache para uso sem internet
testes/        testes (Vitest) e gerador de fotos simuladas (Python)
```

## Limitações

- Os dados ficam no navegador onde foram criados. Limpar os dados do site, usar outro navegador ou
  outro computador começa tudo do zero. Faça backup em Configurações; o mesmo arquivo restaura tudo
  em outro computador.
- Um cartão só é reconhecido no navegador onde foi gerado, no aparelho que leu a folha da turma ou
  depois de restaurar o backup. Fora disso, o estudante é escolhido pelo nome na revisão.
- Não use em janela anônima.
- A câmera só funciona com o site aberto por https (o GitHub Pages já é) ou em localhost.
- Cada aparelho tem os seus próprios dados. A coordenação passa as avaliações para o professor pela
  folha da turma impressa; a planilha de notas volta para a coordenação como arquivo.
- Fotos HEIC do iPhone dependem do navegador. Prefira JPG (opção "Mais compatível" na câmera).
- A sensibilidade da leitura foi calibrada com imagens simuladas. Só altere os valores em
  Configurações > Avançado depois de testar com fotos reais.
