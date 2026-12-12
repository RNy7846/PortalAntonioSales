# Manual de uso

O mesmo site tem dois modos, um para cada parte do trabalho:

- **Coordenação:** cadastra as turmas, cria as avaliações e imprime os cartões. Cada turma vai com
  uma **folha da turma** e uma **máscara do gabarito**, impressas junto com os cartões.
- **Professor:** lê a folha da turma com a câmera do celular (ou abre o PDF), corrige os cartões (pela
  câmera ou por fotos) e baixa a planilha de notas para entregar.

Na primeira vez que o site é aberto num aparelho, ele pergunta qual é o modo. Dá para trocar depois
em Configurações > Modo de uso, sem perder nada.

Os dados ficam só no aparelho (no navegador) onde foram criados. O que liga a coordenação ao professor
é a folha da turma: os QR Codes dela levam a avaliação, os nomes dos estudantes, os códigos dos
cartões e o gabarito (se já estiver cadastrado). Não é preciso mandar nenhum arquivo. Faça backup de
vez em quando (item 10).

# Coordenação

## 1. Cadastrar os estudantes

As turmas 1º A, 1º B, 1º C, 2º A, 2º B, 2º C, 3º A, 3º B e 3º C já existem.

- Planilha com todas as turmas: Turmas > Importar planilha de todas as turmas. A planilha precisa de
  uma coluna com o nome e outra com a turma (aceita "1A", "1º A", "1° ano A", "2 ANO - B" etc.). A
  matrícula é opcional. O app reconhece as colunas, mostra a lista para conferir (dá para corrigir
  na hora) e importa. Aceita XLSX, XLS e CSV.
- Uma turma só: abra a turma e use Importar planilha (basta a coluna de nomes) ou Adicionar estudante.
- Para trocar um estudante de turma ou corrigir o nome, clique no lápis ao lado dele.

## 2. Criar a avaliação

Em Avaliações > Nova avaliação, escolha primeiro o **caderno de prova**:

| Caderno | Questões | Disciplinas (padrão da escola) |
|---|---:|---|
| Linguagens | 45 | Língua Portuguesa 15, Língua Espanhola 10, Língua Inglesa 10, Arte 5, Educação Física 5 |
| Ciências Humanas | 45 | História 15, Geografia 15, Filosofia 7, Sociologia 8 |
| Matemática | 30 | Matemática 30 |
| Ciências da Natureza | 45 | Biologia 15, Física 15, Química 15 |

As disciplinas vêm preenchidas com um intervalo inicial, mas a ordem muda de uma prova para outra (o
caderno de Linguagens pode começar por Língua Portuguesa numa prova e por Língua Espanhola na
seguinte, ou em outra escola). Por isso a coordenação informa, para cada disciplina, **da questão** e
**até a questão**. Exemplo: Língua Espanhola de 1 a 10, Língua Portuguesa de 11 a 25, Língua Inglesa
de 26 a 35, Arte de 36 a 40, Educação Física de 41 a 45.

- As setas sobem ou descem uma disciplina e refazem os intervalos em sequência, mantendo a quantidade
  de questões de cada uma. É o jeito mais rápido de trocar a ordem.
- Os campos "da questão" e "até a questão" podem ser editados à vontade (por exemplo, para mudar a
  quantidade de uma disciplina). O total de questões é a última questão usada.
- Se dois intervalos se sobrepõem ou alguma questão fica sem disciplina, o app avisa qual é e não
  deixa criar a avaliação até corrigir.
- Adicionar disciplina e o X (remover) servem para cadernos diferentes do padrão.

Para uma prova fora dos cadernos, escolha Prova avulsa e informe a quantidade de questões.

Depois informe nome, turma(s) e a quantidade de alternativas.

**Pontuação.** O padrão é a tabela de notas da escola: nota de 0 a 10 igual a acertos divididos pelo
número de questões, vezes 10, arredondada para o 0,5 mais próximo (quando cai exatamente no meio, sobe).
Assim, numa disciplina de 15 questões, 8 acertos valem 5,5; numa de 8 questões, 1 acerto vale 1,5;
numa de 7 questões, 4 acertos valem 5,5; num caderno de 30 questões, 16 acertos valem 5,5. Cada
disciplina do caderno tem a sua nota por essa regra, e a nota geral do caderno também. Outra escala,
outro arredondamento e instruções extras ficam em Opções avançadas.

Quando os cartões são gerados, os intervalos ficam fixos: ela sai impressa no rodapé de cada
cartão e vai para o professor junto com a folha da turma. O professor vê a divisão, mas não altera.
A redação não usa cartão-resposta e fica fora do app.

## 3. Etapa Gabarito (opcional)

Se a coordenação já tiver as respostas corretas, pode cadastrá-las aqui. Elas vão nos QR Codes da
folha da turma e saem pintadas na máscara. Se não, a máscara sai em branco e o professor preenche. O
jeito de cadastrar está no item 6.

## 4. Etapa Cartões

Clique em Gerar cartões e depois em Baixar PDF para imprimir. Imprima em A4, tamanho real (100%).

Para cada turma, o PDF tem, nesta ordem:

1. **Folha da turma (para o professor):** a página com vários QR Codes numerados ("código 1 de 3").
   Eles levam a avaliação, a lista de estudantes, os códigos dos cartões e o gabarito. Não entregue aos
   estudantes, porque tem os nomes da turma.
2. **Máscara do gabarito:** igual a um cartão, mas com as respostas certas já pintadas (ou em branco,
   se o gabarito ainda não foi cadastrado).
3. Os cartões dos estudantes, em ordem alfabética.

Entregue ao professor o maço da turma inteiro. Oriente os estudantes a pintar a bolha inteira com
caneta azul ou preta (ou lápis escuro), uma por questão, sem dobrar o cartão e sem riscar os quadrados
pretos nem o QR Code.

O botão **Só a folha da turma e a máscara** baixa só essas duas páginas de cada turma, sem os cartões.
Use quando o gabarito for cadastrado ou alterado depois da impressão, ou depois de uma nova via.

Se um cartão se perder, use Nova via. O cartão antigo deixa de valer. Se o professor já leu a folha da
turma, ele ainda pode corrigir a nova via: o app pede para escolher o estudante pelo nome. Ou imprima
a folha da turma de novo e peça para o professor ler outra vez.

# Professor

## 5. Receber a avaliação

Abra o site (no computador ou no celular), escolha o modo Professor e clique em Receber avaliação.

- **Ler com a câmera:** aponte para a folha da turma impressa. As bolinhas numeradas embaixo mostram
  quais códigos já foram lidos; se faltar algum, aproxime a câmera dele. Quando todos forem lidos, a
  avaliação aparece com os estudantes da turma.
- **Abrir PDF ou foto:** escolha o PDF dos cartões que a coordenação gerou (o app procura a folha de
  cada turma sozinho) ou uma foto da folha da turma.

Ler a folha de outra turma da mesma avaliação junta tudo na mesma avaliação. Ler de novo a mesma
folha (por exemplo, depois de uma nova via) só atualiza; as correções continuam lá.

## 6. Etapa Gabarito

Se o gabarito já veio na folha da turma, esta etapa já aparece pronta. Se não:

- **Ler a máscara:** pinte as respostas certas na máscara do gabarito (a folha que vem antes dos
  cartões), clique em Ler a máscara e tire uma foto dela, como se fosse um cartão. As respostas
  aparecem preenchidas; questões com marcação fraca, dupla ou em branco ficam destacadas para
  conferir. Confira e clique em Salvar gabarito.
- **Digitar:** clique na alternativa certa de cada questão ou digite a sequência (por exemplo
  `ACEBDABCDE`) em Preenchimento rápido e clique em Aplicar.

Ctrl+clique aceita mais de uma resposta. Também é possível mudar o valor de uma questão ou anulá-la.
Clique em Salvar gabarito. Se o gabarito for alterado depois, as notas são recalculadas.

## 7. Etapa Correção

Há duas formas de enviar os cartões.

**Pela câmera (mais rápido).** Clique em Abrir câmera. Na primeira vez o navegador pede permissão
para usar a câmera; clique em Permitir. Depois é só ir passando os cartões, um de cada vez, na frente
da câmera:

- Quando o app reconhece o cartão, o nome do estudante aparece no topo e a folha fica contornada.
- Com a folha inteira na imagem (os 4 quadrados pretos aparecendo) e parada por um instante, a foto é
  tirada sozinha, com um bipe. Aí é só trocar pelo próximo cartão.
- Se um cartão já foi fotografado, o app avisa e não tira outra foto. Para fotografar de novo mesmo
  assim, use o botão redondo.
- O botão Automático/Manual liga e desliga a foto automática. No modo manual, use o botão redondo (ou
  a barra de espaço no computador).
- A lista ao lado (no celular, no botão com os números) mostra os cartões já fotografados, com a
  situação de cada um, e os estudantes que ainda faltam.
- No celular aparecem também os botões de lanterna e de trocar de câmera, quando o aparelho permite.
- Se aparecer "Cartão não reconhecido", o cartão é uma nova via ou de uma turma cuja folha ainda não
  foi lida. Tire a foto com o botão redondo e, na revisão, escolha o estudante pelo nome.

A câmera só funciona com o site aberto pelo endereço https (como o do GitHub Pages).

**Por arquivo.** Fotografe cada cartão: folha inteira, com os 4 quadrados pretos aparecendo, de frente
e sem sombra forte. Arraste as fotos para a área de envio (também aceita PDF escaneado).

Nos dois casos a correção roda sozinha e você pode continuar usando o app.

A lista mostra o que precisa da sua atenção:

- Revisar: marcação dupla, fraca, incompleta, rasura ou leitura incerta. Abra, compare com a foto e
  clique na resposta certa (Ctrl+clique registra marcação dupla; "branco" significa em branco; o botão
  com o sinal de visto aceita a sugestão). Próximo para revisar vai para o seguinte.
- Identificar: o QR não foi lido. Escolha o estudante pelo nome impresso no cartão.
- Foto repetida: a mesma foto ou o mesmo estudante foi enviado de novo. Escolha qual vale.
- Erro: a mensagem explica o motivo (por exemplo, cartão de outra avaliação ou foto sem os quadrados).
  Tente de novo ou envie outra foto.

## 8. Etapa Notas

Mostra a nota de cada estudante, a média, a maior e a menor nota. Para mudar uma nota (por exemplo,
depois de um recurso), clique no lápis e escreva o motivo. A nota calculada fica guardada no histórico.

Nos cadernos por área, cada disciplina tem a sua nota (pela tabela da escola, contando só as
questões dela) ao lado da nota geral do caderno. Uma disciplina fica sem nota enquanto
alguma questão dela estiver em revisão.

**Compartilhar notas (PDF)** é o jeito mais rápido de mandar as notas: gera um PDF da turma escolhida
(ou de todas) com o nome de cada estudante, a nota de cada disciplina, a nota geral, os acertos e quem
ficou sem cartão ou com revisão pendente, além da média da turma. No celular abre o menu de
compartilhar (WhatsApp, e-mail, Drive); no computador o PDF é baixado. As notas são as mesmas da tela
e da planilha.

Baixar planilha (Excel) gera uma aba por turma (com filtros, situação, acertos e nota de cada
disciplina, nota geral e a resposta de cada questão), uma aba de resumo (com a média de cada
disciplina por turma), o gabarito, com a disciplina de cada questão, e a tabela de notas (acertos e
nota para o tamanho de cada disciplina), para conferência. Também há a opção CSV. É essa
planilha que vai para a coordenação.

# Para os dois modos

## 9. Ajustes da avaliação

O botão Ajustes, no canto superior direito, permite editar os dados, apagar as fotos, excluir a
avaliação e ver o histórico de alterações. Na coordenação há também Duplicar avaliação, para
reaplicar a prova.

## 10. Backup

Em Configurações > Baixar backup completo, o app gera um arquivo .zip com tudo o que está no aparelho.
Guarde em um pendrive ou no Google Drive, por exemplo. Para recuperar os dados ou passar para outro
aparelho, use Restaurar backup (isso substitui os dados do aparelho). O app avisa quando o último
backup tiver mais de 14 dias.

## 11. Antes de usar numa prova real

Faça um teste: a coordenação imprime a folha da turma, a máscara e 3 ou 4 cartões; o professor lê a
folha da turma, preenche alguns cartões com caneta e outros com lápis (incluindo uma marcação dupla e uma em branco), corrige pela câmera e
confere o resultado.
