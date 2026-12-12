# Portal Pedagógico · E.E.M.T.I. Antônio Sales

Sistema da **E.E.M.T.I. Antônio Sales** (Escola de Ensino Médio em Tempo Integral, rede estadual do Ceará). É um site estático publicado no GitHub Pages, com backend em **Google Apps Script + Planilhas + Drive + Docs** na conta operacional.

**Módulos**

1. **Banco de Questões**: cadastro manual e importação de .docx, .pdf e .txt, com revisão do lote. Cada questão tem área, disciplina, série, descritor (SPAECE/ENEM) e dificuldade.
2. **Provas e fluxo por área**: o Professor monta a prova e envia ao **PCA** (Coordenador de Área). O PCA revisa, devolve ou monta o **Caderno da Área** e envia à **Coordenação**. A Coordenação aprova, gera o PDF oficial no modelo da escola e marca como impressa.
3. **Turmas e sincronização**: alunos por turma, com atualização pela lista da secretaria (planilha, CSV ou pasta do Drive), transferências e virada de ano (1ª → 2ª → 3ª → Egresso).
4. **Espelho de Sala**: distribuição de carteiras por turma, com PDF de parede só com nomes.
5. **Correção de cartões** (aba *Correção*): cartões-resposta com QR Code, correção pela câmera do celular e notas de volta ao Portal. Funciona com as provas aprovadas no Portal e também com avaliações avulsas. Só abre com o login do Portal.

**Séries e áreas (Ensino Médio)**

- Séries: 1ª, 2ª e 3ª Série. Turmas como 1º A, 1º B, 2º A…
- Linguagens: Língua Portuguesa, Inglês, Espanhol, Artes, Educação Física
- Matemática
- Ciências da Natureza: Biologia, Física, Química
- Ciências Humanas: História, Geografia, Filosofia, Sociologia
- Eletivas: Eletiva, Projeto de Vida, Estudo Orientado, Formação Cidadã

```
index.html               css/styles.css
js/config.js             constantes da escola, catálogo de áreas e disciplinas, URL do Web App
js/calendario.js         ano letivo e bimestre pela data (o MESMO código vai para o Code.gs)
js/api.js                comunicação (text/plain, sem preflight), sessão, cache e modo demonstração
js/auth.js               entrada por perfil, área, login e PIN (ou chave), e o botão Sair
js/app.js                abas por perfil, contador de provas e seletor da demonstração
js/questoes.js           banco de questões
js/doc-importer.js       leitura de .docx/.pdf/.txt e modelo .docx de importação
js/provas.js             caixas de entrada, editor da prova, caderno da área e PDFs
js/fluxo-provas.js       regras do fluxo e das permissões (o MESMO código vai para o Code.gs)
js/alunos.js             turmas, alunos e sincronização
js/sync-engine.js        motor de sincronização (o MESMO código vai para o Code.gs)
js/espelho.js            espelho de sala
js/usuarios.js           cadastro de pessoas (Coordenação), importação da lista e folha de PINs
js/importar-usuarios.js  leitura da lista colada (nome, perfil, área, disciplina, login sugerido)
js/configuracoes.js      calendário escolar, modelo oficial de prova e chaves por perfil (Coordenação)
js/seed-data.js          dados fictícios da demonstração
correcao/                correção de cartões já pronta para publicar (gerada a partir de gabaritos/)
gabaritos/               código da correção de cartões (React + TypeScript; veja gabaritos/README.md)
apps-script/Code.gs      backend completo
apps-script/embutir-motor.js   recopia calendario.js, fluxo-provas.js e sync-engine.js para o Code.gs
```

---

## 1. Perfis e o que cada um faz

| | Professor | PCA (Coordenador de Área) | Coordenação |
|---|---|---|---|
| Abas | Questões, Provas, Turmas (consulta), Correção e, para quem é diretor(a) de turma, Espelho de Sala | as mesmas do Professor | Questões, Provas, Turmas e sincronização, Espelho de Sala, Usuários, Configurações, Correção |
| Correção de cartões | lê a folha da turma, corrige pela câmera e envia as notas ao Portal | igual ao Professor, e leva as provas da área para a correção | gera os cartões a partir das provas aprovadas ou de avaliações avulsas |
| Espelho de Sala | só das turmas que dirige (nenhuma, uma ou várias) | igual ao Professor | todas as turmas; define os diretores em **Turmas > Diretores de turma** |
| Questões | cadastra e edita as suas, da sua área ou de Eletivas | edita as da área | todas |
| Provas | monta, envia ao PCA e corrige as devolvidas | revisa as da área, devolve ao professor, monta o Caderno da Área, envia à Coordenação | confere, devolve ao PCA, aprova, gera o PDF oficial e marca como impressa |

**Fluxo da prova:** Rascunho → Aguardando PCA → (Ajustes solicitados) → Aguardando Coordenação → Aprovada para impressão → Impressa.

- Toda devolução exige um motivo, que o destinatário vê na caixa "Devolvidas".
- Cada movimentação entra no `historico_json` da prova: data e hora, quem fez, perfil, status anterior → novo e comentário.
- Rascunhos são privados de quem os escreveu.
- O **Caderno da Área** reúne duas ou mais provas da mesma série e bimestre (por exemplo Física + Química + Biologia da 1ª Série). A numeração das questões é contínua, com subtítulo por disciplina se a Coordenação quiser.
- A aba Provas mostra um contador com o que espera por você, por exemplo **Provas (3)**.
- A Coordenação acompanha uma matriz **Série × Área**: Não enviado, Com o PCA, Recebida, Aprovada, Impressa.
- As **imagens das questões** aparecem para o PCA na revisão (na prova aberta e no banco do editor) e entram no PDF oficial e no PDF simples. Se o navegador não abrir o link do Drive, a imagem vem pelo servidor da escola, com o login.
- **Diretor(a) de turma:** a Coordenação escolhe, em **Turmas > Diretores de turma**, quem dirige cada turma. Só essa pessoa (e a Coordenação) vê e edita o Espelho de Sala daquela turma. Na virada do ano as turmas novas começam sem diretor(a).

Tudo isso é conferido **no servidor**: o navegador nunca define status, autoria, área ou histórico.

---

## 2. O que acontece sozinho

Depois do `setupAmbiente()`, ninguém precisa mexer no Apps Script no dia a dia.

| O quê | Como |
|---|---|
| **Ano letivo** | sai da data de hoje. Até a data da virada (padrão **20/01**) ainda vale o ano anterior, por causa das férias e da recuperação |
| **Bimestre atual** | sai da data, pelos inícios configurados (padrão 02/02, 20/04, 27/07 e 05/10). Ele já vem marcado em toda prova nova e no quadro da Coordenação |
| **Virada do ano** | todo dia, de madrugada, a `rotinaDiaria` confere a data. Quando passa da virada, promove as turmas (1ª → 2ª, 2ª → 3ª, 3ª → Egresso), arquiva os espelhos e registra tudo no histórico. Roda uma única vez por ano |
| **Retidos e novatos** | a primeira lista da secretaria do novo ano corrige quem ficou retido (a matrícula leva o aluno para a turma certa, com histórico) e cria as turmas da 1ª Série com os ingressantes |
| **Lista de alunos** | um arquivo deixado em `Atualizacao_Alunos` é processado em até 1 hora |
| **PDFs antigos** | vão para a lixeira depois de 30 dias, conferidos todo dia |
| **Rotinas** | o próprio `setupAmbiente()` liga os acionadores, sem duplicar se for executado de novo |
| **Demonstração** | os dados de exemplo acompanham a data de hoje: o ano letivo, o bimestre e os prazos estão sempre atuais |

As datas (dia/mês) valem para todos os anos e só precisam mudar se a SEDUC alterar o calendário. A Coordenação ajusta em **Configurações > Calendário escolar**, onde também pode desligar a virada automática. Para antecipar a virada ou mudar algum destino, use *Turmas > Virada de ano*.

---

## 3. Backend (Apps Script): feito uma única vez pela Coordenação ou TI

Faça todos os passos **logado na conta operacional da escola** (a mesma que será dona da planilha, das pastas e do modelo).

1. No Google Drive, crie uma **Planilha Google nova e vazia** (ex.: `Portal Pedagógico Antônio Sales - Base`).
2. Na planilha, abra **Extensões > Apps Script**. Apague o conteúdo, **cole todo o `apps-script/Code.gs`** e salve.
3. *(Opcional)* Para ler arquivos **.xlsx** deixados na pasta de alunos, adicione em **Serviços (+) > Drive API**. Planilhas Google e .csv funcionam sem isso.
4. Selecione **`setupAmbiente`** e clique em **Executar**. Autorize as permissões. A função:
   - cria as abas `usuarios`, `questoes`, `provas`, `alunos`, `turmas`, `espelhos_sala`, `logs_sincronizacao` e `config_escola`, com cabeçalho congelado. Pode ser executada de novo: **nunca apaga nem reseta dados**;
   - cria a pasta `Portal_Pedagogico_Antonio_Sales` com `Imagens_Questoes`, `Provas_Geradas` e `Atualizacao_Alunos/Processados`, e guarda o ID de cada uma nas Propriedades do script;
   - cria o primeiro acesso da Coordenação. **O login (`coordenacao`) e o PIN aparecem só no Registro de execução.** Anote o PIN;
   - liga sozinha as rotinas automáticas: `processarPastaAtualizacaoAlunos` **a cada hora** e `rotinaDiaria` **todo dia às 4h** (virada do ano e limpeza de PDFs).
5. Em **Configurações do projeto** (engrenagem no editor), confira se o fuso horário é **(GMT-03:00) Fortaleza**. É por ele que o script sabe a data de hoje.
6. Clique em **Implantar > Nova implantação > App da Web**:
   - *Executar como:* **Eu**;
   - *Quem tem acesso:* **Qualquer pessoa**. É o site que exige login, não o Google;
   - copie a **URL terminada em `/exec`**.

> Depois de alterar o `Code.gs`, use **Implantar > Gerenciar implantações > Editar > Nova versão**. Assim a URL continua a mesma.

### Atualizar um servidor que já roda a versão anterior

Se a tela de entrada diz que "o servidor da escola ainda está na versão anterior", o site já é o novo e o Apps Script ainda não. Na mesma planilha e no mesmo projeto:

1. Abra **Extensões > Apps Script**, apague todo o código antigo, cole o `apps-script/Code.gs` novo e salve.
2. Execute **`setupAmbiente`** e autorize as permissões novas, se forem pedidas. Ele **não apaga nada**:
   - cria as abas que faltam (`usuarios`, `provas`);
   - acrescenta as colunas novas no fim das abas antigas;
   - completa a área das questões antigas pela disciplina;
   - liga as rotinas automáticas;
   - mostra no Registro de execução o login `coordenacao` e o PIN. **Anote o PIN.**
3. **Implantar > Gerenciar implantações > Editar (lápis) > Versão: Nova versão > Implantar.** Não crie uma implantação nova: assim a URL em `js/config.js` continua valendo.
4. Recarregue o site e entre como **Coordenação** com `coordenacao` e o PIN.

A antiga Chave de Acesso deixa de valer: cada pessoa passa a entrar com o próprio login e PIN, cadastrados em **Usuários**.

**Funções de manutenção** (rodar no editor):

| Função | Para quê |
|---|---|
| `novoPinCoordenacao('coordenacao')` | gera um novo PIN para a Coordenação, mostrado no log (perdeu o PIN) |
| `encerrarTodasAsSessoes()` | desconecta todo mundo, por exemplo se um computador for perdido |
| `criarTemplateAuxiliar()` | cria um modelo básico com todos os marcadores, só se a escola ainda não tiver um |
| `rotinaDiaria()` | roda agora a conferência diária (virada do ano e limpeza), sem esperar a madrugada |
| `limparProvasAntigas()` | limpeza manual de `Provas_Geradas` |
| `criarAcionadores()` | religa as rotinas automáticas, se alguém as tiver apagado |

### Isolamento no Drive

A conta tem outros sistemas da escola, então o script:

- abre pastas e arquivos **somente pelos IDs guardados** (`DriveApp.getFolderById` / `getFileById`) e nunca procura nada por nome no Drive;
- nunca apaga, renomeia ou sobrescreve arquivos fora de `Portal_Pedagogico_Antonio_Sales`;
- **nunca edita o modelo oficial de prova**: cada prova é gerada numa cópia (`makeCopy`) dentro de `Provas_Geradas`;
- em `limparProvasAntigas()`, só olha `Provas_Geradas` e só move para a lixeira (nunca exclui de vez) arquivos com mais de 30 dias. Um `RETENCAO_DIAS_PDF` menor que 30 é ignorado.

### Configurações (`config_escola`)

| chave | uso |
|---|---|
| `NOME_ESCOLA` | `E.E.M.T.I. Antônio Sales`, preenche `{{ESCOLA}}` |
| `ANO_LETIVO_ATUAL` | ano letivo em vigor. **Automático**: muda sozinho na virada; não precisa editar |
| `VIRADA_ANO` | dia/mês em que começa o novo ano letivo (padrão `20/01`) |
| `INICIO_BIMESTRES` | dia/mês de início dos 4 bimestres (padrão `02/02, 20/04, 27/07, 05/10`) |
| `VIRADA_AUTOMATICA` | `true` (padrão): promove as turmas sozinho na data da virada |
| `TEMPLATE_PROVA_DOC_ID` | Google Docs oficial de prova (preenchido pela tela Configurações) |
| `RETENCAO_DIAS_PDF` | dias de guarda dos PDFs em `Provas_Geradas` (mínimo e padrão: 30) |
| `VALOR_PADRAO_PROVA` | valor usado quando a prova não informa |
| `SYNC_MODO_COMPLETO` | `true`: na pasta do Drive, quem não está no arquivo vira Transferido. Padrão `false` |
| `SYNC_ESCOPO` | `turmas` (padrão) ou `escola`: alcance do modo completo |

---

## 4. Primeiro acesso e cadastro das pessoas

1. Abra o site, escolha **Coordenação** e entre com o login `coordenacao` e o PIN do log.
2. Cadastre os professores e PCAs **pelo site**, nunca digitando na aba `usuarios`: a coluna `pin_hash` guarda um código calculado pelo servidor, e um PIN escrito ali não funciona.
   - **Vários de uma vez:** em **Usuários > Importar lista**, cole uma pessoa por linha, como `NOME; perfil; área; disciplinas`. Só o nome é obrigatório. Pode colar direto de uma planilha. Exemplos: `CARLOS MENDES; Matemática`, `MARIA SOUZA; PCA; Linguagens; Português`, `JOANA LIMA; coordenação`.
     - a área sai da disciplina (Química → Ciências da Natureza); sem perfil, a pessoa entra como Professor;
     - quem leciona mais de uma disciplina: `PAULA ROCHA; Português, Inglês` (ou "Português e Inglês"). Na revisão, as disciplinas da área aparecem como etiquetas para marcar;
     - o login é sugerido pelo nome (`ana.cristina`); para escolher outro, escreva `@login` na linha;
     - na revisão dá para trocar tudo e escolher a área de uma vez para quem ficou sem;
     - se alguma linha tiver problema, nada é gravado;
     - no fim aparece a **folha de entrega**: imprima os cartões de recortar (nome, login e PIN) ou baixe a planilha. **Os PINs não aparecem de novo.**
   - **Um por vez:** **Usuários > Novo usuário**. O PIN de 6 dígitos aparece uma única vez: entregue-o à pessoa.
3. Cadastre a coordenação real (perfil Coordenação) e, se quiser, desative o acesso inicial `coordenacao`.
4. *Redefinir PIN* gera um PIN novo e encerra a sessão daquela pessoa. Desativar também encerra.

**Alternativa sem cadastro individual:** em **Configurações > Chaves por perfil e área**, a Coordenação pode definir uma chave para, por exemplo, "Professor · Matemática". Quem entra com a chave aparece como "Professor(a) de Matemática" no histórico. Trocar a chave desconecta quem entrou com a antiga. O cadastro individual é mais seguro e registra o nome real.

O PIN e as chaves ficam guardados só como hash SHA-256 com salt (`PIN_SALT`). A sessão é um token assinado com HMAC (`TOKEN_SECRET`), válido por 12 horas, ou 7 dias se "Computador compartilhado" estiver desmarcado. Após 5 tentativas erradas, o login fica bloqueado por 15 minutos.

---

## 5. Modelo oficial da prova (Google Docs da escola)

Em **Configurações > Modelo oficial de prova**, a Coordenação cola o link do Docs, clica em **Vincular modelo** e depois em **Validar modelo**. O documento precisa estar no Drive da conta da escola ou compartilhado com ela (Leitor basta). Se a escola tem o modelo em Word (.docx), abra-o no Drive com **Abrir com > Documentos Google** e vincule a versão em Google Docs.

**O modelo da escola funciona como está, sem marcadores.** O portal reconhece a tabela de cabeçalho e escreve, na cópia, logo depois de cada campo:

| Campo do modelo | Preenchido com |
|---|---|
| ÁREA DE CONHECIMENTO: | área da prova |
| COMPONENTE CURRICULAR: | disciplina (no caderno: todas) |
| PROFESSOR (A): | professor (no caderno: os autores) |
| SÉRIE: / TURMA: | série e turmas |
| DATA:   /   / | data de aplicação |
| 1º BIM (  ) … 4º BIM (  ) / REC (  ) | marca o bimestre com X |

ESTUDANTE fica em branco para o aluno. O título da prova e o valor entram logo abaixo do cabeçalho, seguidos das questões.

Quem preferir pode usar **marcadores** no lugar dos campos. Se o modelo tiver algum marcador, o portal usa só os marcadores:

| Marcador | Substituído por |
|---|---|
| `{{ESCOLA}}` | E.E.M.T.I. Antônio Sales |
| `{{TITULO_AVALIACAO}}` | título da prova ou do caderno |
| `{{AREA}}` | área do conhecimento |
| `{{DISCIPLINA}}` | disciplina (no caderno: todas, separadas por vírgula) |
| `{{PROFESSOR}}` | professor (no caderno: os autores das provas reunidas) |
| `{{TURMA}}` | turmas |
| `{{SERIE}}` | série |
| `{{DATA}}` | data de aplicação (dd/mm/aaaa) |
| `{{BIMESTRE}}` | bimestre |
| `{{VALOR}}` | valor |
| `{{CORPO_DA_PROVA}}` | onde as questões entram. Sem ele, elas vão para o fim do documento |

**Como a geração funciona:**

- As questões são numeradas Questão 01, 02… As imagens são reduzidas proporcionalmente à largura da página e as alternativas aparecem de (A) a (E).
- O **Gabarito Comentado** sai em PDF separado, com descritor e comentário de cada questão.
- **Os PDFs chegam em Base64 na resposta autenticada** e baixam direto no navegador. Nada em `Provas_Geradas` é compartilhado.
- A cópia privada (opcional) fica lá por 30 dias e depois vai sozinha para a lixeira. Os Docs temporários vão para a lixeira na hora.

---

## 6. Correção de cartões (aba Correção)

A correção de cartões é a ferramenta de gabaritos, agora dentro do Portal, na pasta `correcao/`. Ela usa **o mesmo login** do Portal: sem sessão válida, só aparece a tela "Entrar no Portal", e depois de entrar a pessoa volta direto para a correção. O perfil define o modo inicial: Coordenação no modo **Coordenação**, que gera os cartões, e professores e PCAs no modo **Professor**, que corrige. Dá para trocar o modo em *Configurações* da correção.

**Prova feita no Portal**

1. A prova é aprovada no fluxo normal (Professor → PCA → Coordenação).
2. Na correção, a Coordenação vai em **Nova avaliação > Trazer prova do Portal**, ou clica em **Gerar cartões-resposta** na própria prova, no Portal. A avaliação já vem com:
   - o **gabarito do caderno impresso**. Com "Embaralhar alternativas", as letras são as mesmas do PDF oficial e do PDF simples: a ordem é sorteada a partir do código da prova, então gerar de novo não muda nada;
   - as **disciplinas** do caderno da área, com o intervalo de questões de cada uma, para a nota por disciplina;
   - as **turmas, com os alunos ativos** da lista oficial (matrícula e nome).
3. As **questões discursivas** ficam no cartão com o seu número, mas anuladas e fora da nota: são corrigidas à parte.
4. A Coordenação gera os cartões e imprime cada turma com a folha da turma e a máscara, como antes.
5. O professor abre a aba **Correção**, lê a folha da turma com a câmera, corrige os cartões e, na etapa **Notas**, clica em **Enviar notas ao Portal**. Reenviar atualiza as notas, sem duplicar.
6. No Portal, a prova aprovada ou impressa mostra a seção **Correção dos cartões**: o gabarito impresso, as notas por turma, a média e o acerto de cada questão, com o descritor (passe o mouse).

**Prova feita fora do Portal (avulsa):** em **Nova avaliação**, preencha os campos como antes, sem trazer prova. As notas também podem ser enviadas ao Portal e ficam na aba `correcoes` da planilha.

**Quem pode o quê**

- Levar uma prova para a correção: só provas **aprovadas para impressão** ou **impressas**. A Coordenação pode todas; o autor e os professores e PCAs da área, as da área.
- Enviar notas: qualquer pessoa com login, porque quem aplica nem sempre é da área. Fica registrado quem enviou.
- Ver as notas no Portal: a Coordenação vê todas; os demais veem as que enviaram e as das provas da sua área ou de sua autoria.
- **Turmas > Atualizar do Portal**, na correção, traz todas as turmas e alunos ativos. Quem saiu da turma deixa de aparecer nas próximas avaliações, mas as notas antigas ficam.

**Onde ficam os dados:** as fotos dos cartões e a correção ficam no navegador de quem corrigiu, num banco separado para cada login: num computador compartilhado, um professor não vê o trabalho do outro. As notas enviadas ficam na aba `correcoes` da planilha, criada sozinha no primeiro envio. Sem internet, a correção continua; só o envio das notas espera a conexão.

---

## 7. Atualização de alunos

**Pelo site** (Coordenação), em *Turmas > Atualizar lista*:

1. Envie .xlsx ou .csv, ou cole a lista.
2. Clique em **Conferir alterações** e veja a prévia: novos, mudanças de turma, retornos e transferidos.
3. Clique em **Aplicar atualização**.

**Pela pasta do Drive:**

1. Solte a lista exportada da secretaria (SIGE) em `Portal_Pedagogico_Antonio_Sales/Atualizacao_Alunos`.
2. O acionador processa o arquivo de hora em hora, grava em `logs_sincronizacao` e move o arquivo para `Processados`, com data e hora no nome.
3. Para não esperar, use *Turmas > Verificar pasta do Drive*.

**Regras** (idênticas no site e no servidor):

- A identificação é pela **matrícula**; o nome normalizado só é usado quando não há matrícula.
- Ao mudar de turma, baixa visão, desempenho, restrições e observações são **preservados** e a carteira antiga é liberada no espelho.
- Transferidos nunca são apagados.

**Virada de ano:** é automática na data configurada (veja a seção 2). Ela promove 1ª → 2ª, 2ª → 3ª e 3ª → **Egresso**, cria as turmas novas, arquiva os espelhos e atualiza `ANO_LETIVO_ATUAL`. Em *Turmas > Virada de ano* a Coordenação pode antecipá-la ou mudar algum destino.

---

## 8. Site (GitHub Pages)

1. Em **`js/config.js`**, cole a URL do Web App em `WEB_APP_URL`. Assim ninguém precisa digitar o endereço. **Nunca** coloque PIN, chave ou segredo nesse arquivo: ele é público.
2. Crie um repositório vazio no GitHub (sem README, sem .gitignore) e envie a pasta do projeto. No PowerShell, dentro da pasta:
   ```
   git init -b main
   git add .
   git commit -m "Portal Pedagógico E.E.M.T.I. Antônio Sales"
   git remote add origin https://github.com/SEU-USUARIO/NOME-DO-REPOSITORIO.git
   git push -u origin main
   ```
   A pasta `gabaritos` tem um `.gitignore` próprio que deixa de fora `node_modules` (bibliotecas instaladas, centenas de MB) e as imagens de teste. O `Code.gs` não tem segredo: os segredos ficam nas Propriedades do script, no Google. Não envie planilhas de PINs que tenham sido baixadas para a pasta.
3. Ative **Settings > Pages > Deploy from a branch > main / (root)**. Em 1 ou 2 minutos o site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`.
4. Para publicar mudanças depois: `git add .`, `git commit -m "o que mudou"` e `git push`. Mudou o `Code.gs`? Cole-o também no Apps Script e publique uma **Nova versão** da implantação. Mudou algo em `gabaritos/`? Rode antes `npm run build` dentro dela, para atualizar `correcao/`.
5. Distribua **o link do site** e, a cada pessoa, o **seu login e PIN**.

**Na entrada:** escolha o perfil (Professor, PCA ou Coordenação) e digite o login e o PIN. A área e as disciplinas vêm do cadastro da pessoa. Só quem entra pela chave do perfil escolhe a área (e, para professor, a disciplina).

- "Computador compartilhado" vem marcado: a sessão termina ao fechar o navegador e o login não fica lembrado.
- O botão **Sair** fica sempre no canto superior direito.

**Modo demonstração:** dados fictícios guardados só no navegador, com o seletor "Visualizar como: Professor | PCA | Coordenação" no topo. Todas as pessoas de exemplo usam o PIN `1234`. O PDF oficial não é gerado na demonstração; use o "PDF simples".

Teste local: rode `python -m http.server 5173` na pasta do projeto e abra `http://localhost:5173`. Com duplo clique no arquivo não funciona, por causa dos módulos ES.

---

## 9. Segurança e LGPD

- Toda rota exige sessão válida (sem ela: `Acesso não autorizado`) e confere o perfil e, nos registros, a autoria e a área.
- Desativar uma pessoa, trocar seu perfil ou redefinir o PIN encerra as sessões dela.
- Provas e gabaritos nunca ficam públicos.
- **Exceção consciente:** as imagens das questões ficam visíveis para quem tem o link, para aparecerem no site. Não use imagens com dados pessoais.
- Baixa visão, desempenho e restrições de conversa são dados sensíveis de menores: só aparecem para usuários autenticados, e o PDF de parede do espelho traz apenas os nomes.
- A planilha deve continuar privada, só na conta operacional. As gravações simultâneas são enfileiradas com `LockService`.
- A correção de cartões só abre com sessão válida do Portal, conferida no servidor. Os cartões impressos têm só um código no QR, sem dados pessoais; a folha da turma, que tem os nomes, é só para o professor.

## 10. Manutenção

- Depois de alterar `js/calendario.js`, `js/fluxo-provas.js` ou `js/sync-engine.js`, rode `node apps-script/embutir-motor.js`. Depois cole o `Code.gs` de novo no editor e publique uma nova versão.
- Correção de cartões: o código fica em `gabaritos/` (Node.js 20 ou mais novo). Depois de mudar algo, rode `npm install` (só na primeira vez), `npm test` e `npm run build` dentro dela. O build regrava a pasta `correcao/`, que é a publicada.
- Histórico de sincronizações: aba `logs_sincronizacao` ou *Turmas > Histórico*.
