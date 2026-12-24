<img src="src/assets/logo.svg" alt="Logo do PassCreatIve" width="72" height="72" align="left">

# PassCreatIve

**Português (Brasil)** · [English (US)](README.md)

Arquitetura Definitiva para o Utilitário Offline de Treino de Senhas Fortes

## Amostra

Todas as imagens abaixo são capturadas da demo com dados fictícios (`dist/vault/demo.html`), nunca de cofres pessoais.

### Criação do Cofre

Tela de criação do cofre (Setup Screen), onde o usuário define a quantidade de fases e preenche todos os campos, com a confirmação da senha final:

![Criação do Cofre](docs/pt-BR/Creation.png)

### Estado Bloqueado (Treino de Fases Ofuscadas)

Com o cofre bloqueado, apenas as Fases Visíveis (Fase 0 + fases liberadas até `maxUnlockedPhase`) e o campo único de input são exibidos. Aqui o usuário treina as fases intermediárias (ofuscadas) enquanto tenta acertar a senha:

![Bloqueado — Treino de Fases](docs/pt-BR/Blocked.png)

![Bloqueado 2 — Treino de Fases](docs/pt-BR/Blocked2.png)

### Estado Desbloqueado (Após Acertar a Senha)

Após acertar exatamente a senha final, a descriptografia do vault é bem-sucedida: o input some, as fases são colapsadas e aparecem o Progresso do Calendário, o Histórico e as Ações Avançadas:

![Desbloqueado — Estado após acertar a senha](docs/pt-BR/Unblocked.png)

### Tema claro

O seletor do cabeçalho alterna entre tema claro, escuro e automático:

![Lista de cofres no tema claro](docs/pt-BR/Light.png)

### Interface em inglês (en-US)

A interface é traduzida para `en-US` e pode ser trocada ao vivo pelo seletor de idioma no cabeçalho:

![Dashboard desbloqueado em inglês (en-US)](docs/en-US/Unblocked.png)

---

## 1. Princípios Fundamentais e Modelo de Segurança
A aplicação opera exclusivamente no lado do cliente, sem qualquer comunicação com servidores, garantindo a total soberania dos dados do usuário. O modelo de segurança é **híbrido e pragmático**, equilibrando a necessidade de treino cognitivo (que exige acesso a partes da senha) com a proteção dos dados sensíveis.

- **Segurança em Camadas:** Os dados são divididos em três níveis de proteção: texto puro (não sensível), ofuscação leve (para impedir leitura casual) e criptografia forte (AES-GCM) para o histórico de desbloqueios.
- **Chave Mestra:** A última fase (senha final) é a única chave capaz de descriptografar o cofre. Ela **nunca** é persistida em disco; fica em memória apenas durante uma sessão desbloqueada (para exibição e exportação) e é usada para derivar a chave criptográfica via PBKDF2.
- **Isolamento Cognitivo:** As fases intermediárias (abreviações e substituições) servem como andaimes para a memorização, mas não concedem privilégios de avanço no calendário de repetição.

---

## 2. Persistência de Dados (LocalStorage)
A aplicação utiliza exclusivamente o `localStorage` e suporta **múltiplos cofres independentes**. Cada cofre recebe um `id` de 16 caracteres hexadecimais na criação e ocupa quatro chaves namespaced:

| Chave | Estrutura | Proteção | Descrição |
| :--- | :--- | :--- | :--- |
| **`app:v:<id>:meta`** | `{ version, name, kdfIterations, phase0, totalPhases, currentStep, lastStepChangeDate, createdAt, maxUnlockedPhase, consecutiveFailures, lastAttemptDate, attemptLog, integrity }` | **Texto Puro** | Contém o nome do cofre, a Fase 0 (história motivacional), o estado atual do Step, o calendário de mudanças, o controle de falhas consecutivas, o log limitado de tentativas (`attemptLog`, sem o texto digitado) e o hash `integrity` (SHA-256) que detecta corrupção das outras chaves. |
| **`app:v:<id>:phases_obf`** | `[ "intermediate_1", "intermediate_2", ..., "intermediate_N-2" ]` | **Ofuscação (XOR + Base64)** | Array com as fases intermediárias (da Fase 1 até a penúltima). A ofuscação protege contra a leitura acidental no DevTools, mas é reversível para cálculo de similaridade sem exigir a senha mestra. |
| **`app:v:<id>:salt`** | `string` (Base64) | Público | Salt aleatório (16 bytes) gerado na criação, utilizado para derivar a chave via PBKDF2. |
| **`app:v:<id>:vault`** | `{ stepLog: [], successfulUnlockTimestamps: [], exportToken }` (JSON criptografado) | **Criptografado (AES-GCM)** | Dados sensíveis de progresso. Descriptografado **apenas** com a derivação bem-sucedida da última fase (senha final). O `exportToken` (aleatório, 32 bytes) vive dentro do ciphertext e sela o backup (seção 7). |

- **Sem chave de índice:** a lista de cofres é derivada das chaves `app:v:*`. Dados órfãos aparecem como cofre corrompido em vez de desaparecerem.
- **Um cofre ativo por vez:** `activeVaultId` fica somente em memória. Recarregar a página sempre volta para "Meus Cofres", e abrir/trocar de cofre reinicia o pool de tentativas e as fases reveladas.
- **Histórico limitado:** `stepLog` e `successfulUnlockTimestamps` mantêm as últimas 500 entradas por cofre; `attemptLog` mantém as últimas 50. Isso limita o crescimento do `localStorage`.
- **Capacidade:** a maioria dos navegadores oferece cerca de 5 MB por origem. O uso típico de 8 a 20 cofres fica na casa de centenas de KB a ~1 MB, com folga.

---

## 3. Fases (Construção Cognitiva) vs. Steps (Progressão Temporal)
A arquitetura separa rigidamente o conteúdo da senha (Fases) do calendário de memorização (Steps), pois atendem a necessidades distintas.

- **Fases (N):** Definidas pelo usuário no ato da criação, com mínimo de 3 e máximo de 10.
  - **Fase 0:** A história original. Armazenada em texto puro para servir de gatilho mnemônico.
  - **Fases 1 a N-2:** Caminho de abreviações e substituições. Ofuscadas e acessíveis para treino por similaridade.
  - **Fase N-1 (Última):** A senha final. Não é armazenada, servindo unicamente como chave mestra.
- **Steps (0 a 7):** Representam o estágio no cronograma de repetição espaçada. A progressão dos Steps **nunca** é influenciada pelo acerto das fases intermediárias.

---

## 4. Mecanismo de Treino (Fases Intermediárias)
O usuário pode, a qualquer momento, tentar reproduzir qualquer fase intermediária (1 a N-2) no **campo único de input**. Não existe mais seletor de modo: o sistema decide automaticamente se a entrada é treino ou tentativa de senha final.

1.  **Entrada:** Usuário digita uma tentativa no campo único (fase intermediária ou senha final).
2.  **Processamento:** Toda entrada é testada **primeiro como senha final**: o sistema tenta derivar a chave PBKDF2 e descriptografar o `app:v:<id>:vault` do cofre ativo. A descriptografia é a única prova confiável de acerto; se falhar, a entrada volta para o treino de fases.
3.  **Critério de Treino (somente após falha na descriptografia):**
    - **Match forte (≥ 80%):** o sistema atualiza a variável `maxUnlockedPhase` para a fase correspondente e a UI passa a exibir todas as fases da `0` até `maxUnlockedPhase`. **O Step permanece inalterado** (acertos de treino não geram penalidade).
    - **Match perto (75% a < 80%):** a fase é reconhecida, mas permanece bloqueada — sem revelação e **sem penalidade**; o usuário só avança quando a entrada chega a ≥ 80%.
    - **Sem match (abaixo de 75%):** a entrada não é reconhecida como fase e não revela nada.
4.  **Critério de Falha:** Se a descriptografia falhar **e** a entrada não atingir **75%** de similaridade com nenhuma fase, o sistema informa que não reconheceu a tentativa — e isso conta como falha de senha, consumindo o pool de tentativas (seção 5.4). Um match "perto" (75% a < 80%) não é penalizado.
5.  **Custo:** toda e qualquer tentativa (treino ou senha) consome 1 slot do pool de 10 da sessão — erro de digitação é erro, afinal o propósito é digitar senhas.

---

## 5. Desbloqueio e Progressão de Steps (Senha Final)
O avanço no calendário de repetição (Steps) é um evento **restrito e binário**, condicionado exclusivamente ao acerto exato da última fase (senha final).

### 5.1. Verificação da Senha
- O sistema pega o input do usuário e tenta derivar a chave PBKDF2 (utilizando o `salt` armazenado) para descriptografar o `app:v:<id>:vault` com AES-GCM.
- **Sucesso (Acerto):** A descriptografia ocorre sem exceções.
- **Falha (Erro):** A descriptografia lança uma exceção (MAC ou padding inválido).
- **Desempenho:** a derivação PBKDF2 (600k iterações) roda em um **Web Worker** (Blob, sem quebrar o single-file), mantendo a interface responsiva; em contextos restritos (ex.: `file://` sem suporte a worker), há fallback automático para a thread principal.

### 5.2. Calendário de Intervalos (Schedule)
A matriz de avanço é fixa e baseada unicamente na data da última mudança de Step (`lastStepChangeDate`):

| Do Step | Para Step | Dias Mínimos Obrigatórios |
| :--- | :--- | :--- |
| 0 | 1 | 1 dia |
| 1 | 2 | 1 dia |
| 2 | 3 | 3 dias |
| 3 | 4 | 10 dias |
| 4 | 5 | 15 dias |
| 5 | 6 | 15 dias |
| 6 | 7 (Concluído) | 15 dias |

### 5.3. Ações em Caso de Acerto
1.  `consecutiveFailures` é zerado e `lastAttemptDate` é atualizado.
2.  `maxUnlockedPhase` é elevado ao máximo (`N-1`), liberando a visualização de todas as fases.
3.  Calcula-se a diferença em dias entre a data atual e `lastStepChangeDate`.
4.  Se a diferença for **maior ou igual** ao intervalo exigido para o próximo Step, o `currentStep` avança em **+1** e `lastStepChangeDate` é atualizado para a data atual.
5.  O timestamp do desbloqueio é adicionado ao `vault` (que é re-criptografado e salvo).
6.  A UI exibe **todas as fases (0 a N-1)** para que o usuário veja o mapa mental completo.

### 5.4. Pool de Tentativas e Ações em Caso de Erro
- **Pool de 10 tentativas por sessão:** toda e qualquer tentativa (treino ou senha) consome 1 slot. O pool reinicia ao recarregar a página, ao abrir/voltar de um cofre ou após um desbloqueio bem-sucedido.
- **Teto da senha final:** a partir do momento em que a última fase intermediária (`N-2`) é liberada (por treino ou por desistência), o pool restante é limitado a `min(tentativas_restantes, 3)` — só resta acertar a senha, não há mais o que treinar.
- **Falha por pool esgotado:** quando o pool chega a **0**, o usuário **perdeu**: a UI revela todas as fases intermediárias, aplica `step - 1` (nunca abaixo de 0) e recomenda deletar o cofre se o Step for 0. As tentativas permanecem em 0 — não há mais tentativas nesta sessão (recarregar a página inicia uma nova sessão).

1.  `maxUnlockedPhase` é definido como `N-2` (exibe todas as fases **exceto a última**) para auxiliar na revisão — e o teto de 3 tentativas passa a valer.
2.  Verifica-se a regra de **falhas consecutivas em dias distintos**:
    - Se `lastAttemptDate` foi **ontem**, incrementa-se `consecutiveFailures` em 1.
    - Caso contrário (se foi hoje ou há mais tempo), `consecutiveFailures` é resetado para 1.
3.  Atualiza-se `lastAttemptDate` para hoje.
4.  **Penalidade (Degradação):** Se `consecutiveFailures` atingir **2** (regra independente do pool):
    - `currentStep` é decrementado em 1 (nunca abaixo de 0).
    - `lastStepChangeDate` é atualizado para hoje (resetando o calendário).
    - `consecutiveFailures` é zerado para evitar queda em cascata.
    - Se `currentStep` chegar a **0**, um modal recomenda fortemente que o usuário delete o cofre e crie uma nova senha.
5.  **Desistência voluntária:** o botão "Desistir e revelar fases" revela as intermediárias, aplica a mesma penalidade de Step e **exaure o pool** (tentativas = 0 na sessão).

---

## 6. Fluxo de Criação do Cofre
1.  Usuário informa um **nome opcional** (padrão: `Cofre N`), define a quantidade de fases (3 a 10) e preenche todos os campos.
2.  O sistema valida que a última fase (senha) foi digitada corretamente duas vezes.
3.  **Validações de inferência** (o fluxo fuzzy de desbloqueio depende delas):
    - A senha final **não pode estar contida** em nenhuma fase anterior (fases são abreviações, não repetições).
    - A última fase intermediária (`N-2`) deve ter **≥ 75% de similaridade** com a senha final — é o que permite reconhecer "cheguei à última etapa" e disparar a tentativa de descriptografia.
4.  Gera-se um `id` livre de 16 caracteres hexadecimais e o `salt` aleatório.
5.  As fases intermediárias são ofuscadas (XOR + Base64).
6.  Cria-se o objeto `vault` vazio (com `createdAt` e `exportToken`).
7.  O `vault` é criptografado utilizando a derivação PBKDF2 da última fase.
8.  Todos os dados são salvos em `app:v:<id>:meta|phases_obf|salt|vault`, e o cofre novo abre no dashboard bloqueado.

---

## 7. Funcionalidade de Importação e Exportação (Backup)
Para permitir a migração segura do cofre entre navegadores ou dispositivos, a aplicação oferece rotinas de exportação e importação com um formato **selado e tamper-evident**.

- **Pré-requisito para Exposição:** o botão "Exportar" do dashboard só aparece após um desbloqueio bem-sucedido na sessão (a senha é necessária para selar o backup). A importação fica na tela **"Meus Cofres"**, disponível sem abrir um cofre.
- **Formato do Backup:** um arquivo `.json` com **uma única chave** — o `id` do cofre — cujo valor é uma **string opaca** com segmentos criptografados no início e prefixos de comprimento (6 hex) para o parse:

  `v2:[6 hex: iterações PBKDF2][len(vault)][vault][len(meta)][meta][len(fases)][fases][salt][HMAC-SHA256(64 hex)]`

  - **Cabeçalho v2:** backups gerados antes desta versão não têm o prefixo `v2:` e usam 600.000 iterações. O cabeçalho mantém o backup legível se o custo do PBKDF2 mudar no futuro; o valor entra no HMAC, então não pode ser adulterado sem invalidar o arquivo.
  - **vault:** criptografado com `PBKDF2(senha, salt_original)` (AES-GCM), como no formato local.
  - **meta e fases:** criptografados com `PBKDF2(senha, metaSalt)`, onde `metaSalt = SHA-256("passcreative:meta:" + id)`. O `id` que chaveia o JSON funciona como um **segundo salt** — e fica **autenticado pela criptografia**: alterar a chave muda o salt e o arquivo não decripta.
  - **HMAC:** `HMAC-SHA256(exportToken, conteúdo)`, onde `exportToken` é um valor **aleatório** gerado na criação e guardado **dentro do vault criptografado** — só é obtido decriptando com a senha. Qualquer alteração/mistura de segmentos invalida a importação.
- **Pipeline de importação:** o arquivo precisa ser um objeto JSON com uma única chave cujo valor seja string; JSON/formato inválido, prefixos de tamanho malformados, salt/HMAC com forma inválida, segmentos vazios, bytes extras ou `iterations` fora de `[100_000, 2_000_000]` são bloqueados como formato inválido antes de qualquer PBKDF2. Só o **vault** é decriptado primeiro para obter o `exportToken`; falha criptográfica esperada (`OperationError`) vira bloqueio de senha errada/arquivo corrompido, enquanto erro de ambiente abre modal de erro interno em vez de culpar a senha. O HMAC é verificado em tempo constante (`crypto.subtle.verify`) antes de decriptar `meta`/`fases`: divergência → bloqueio de **arquivo adulterado**, sem oferecer reset.
- Depois do HMAC válido, `meta`/`fases` são decriptados. Dados estruturais inválidos (`phase0`, `totalPhases`, `fases`, forma/token do vault) são bloqueio duro. Dados recuperáveis (datas inválidas/ausentes, estado de Step/tentativas/histórico inválidos) oferecem confirmação de **resetar o cofre**: confirmar recria pelas mesmas fases e senha digitada usando as regras normais de criação (Step 0, histórico vazio, novo `id`/`salt`/`exportToken`); cancelar não grava nada. Se as fases não passarem nas regras de criação, o reset é bloqueado.
- **Nome:** ausente, vazio ou > 60 caracteres não bloqueia: recebe nome automático com data/hora e pode ser renomeado depois no card da lista (renomear revalida a integridade e recusa cofre adulterado).
- **Importação normal** sempre adiciona, nunca sobrescreve:
  - chave é um `id` válido e livre → reutiliza o `id`;
  - chave é um `id` ocupado → gera um `id` novo;
  - chave é uma data (backup antigo) → gera um `id` novo;
  - `maxUnlockedPhase` sempre zerado.
- **Exportação:** se `meta.kdfIterations` estiver em `[100_000, 2_000_000]`, esse valor vai no header e o ciphertext do vault armazenado é reutilizado; caso contrário (legado/inválido/fora da faixa), o header usa 600.000 e o vault é re-criptografado a partir da sessão desbloqueada com 600.000, para todos os segmentos baterem com o header.
- **Erros:** erros esperados de domínio continuam inline/toast; falhas inesperadas/internas e erros bloqueantes de backup abrem um modal bloqueante no idioma do usuário, com detalhes técnicos recolhidos. As mensagens dizem se os dados foram salvos ou se nada foi alterado.
- **Integridade local:** `meta.integrity = SHA-256(meta canônico sem o campo + fases_obf + salt + vault)` é uma verificação de **corrupção**, não de autenticação — um editor local pode recalcular o hash. Cofres v2 exigem o campo (ausente = corrompido); apenas dados legados sem `version` recebem o hash automaticamente no primeiro carregamento. Nada é apagado automaticamente: a lista mostra o badge "Integridade comprometida" (ou "Não foi possível verificar" quando a própria verificação falha) e permite excluir aquele cofre, importar um backup válido ou tentar abrir de novo um cofre com erro de verificação; cofres adulterados/com erro não oferecem Renomear.
- **Justificativa:** o dump do localStorage sozinho **não permite replicar um export válido** — sem a senha não há como selar meta/fases (chave derivada do id) nem recomputar o HMAC (o token só existe após decriptar o vault). A extração offline do ciphertext do vault para brute-force permanece possível — inerente ao modelo zero-knowledge (a senha final nunca é armazenada).

---

## 8. Interface do Usuário (UI)
A aplicação é um arquivo HTML único com CSS e JavaScript embutidos, dividido em três telas:

1.  **Meus Cofres (lista):** tela inicial após qualquer reload. Mostra um card por cofre com nome, Step atual, data de criação e badge de integridade. Ações: **Novo Cofre**, **Importar (.json)**, **Abrir** e **Excluir**. Cofres corrompidos aparecem com badge e só podem ser excluídos.
2.  **Setup Screen:** formulário dinâmico para criação do cofre, com nome opcional e as fases.
3.  **Dashboard do cofre ativo (visibilidade por estado):**
    - **Bloqueado:** apenas as **Fases Visíveis** (Fase 0 + fases liberadas até `maxUnlockedPhase`) e o **campo único de input** — sem seletor; o sistema detecta treino × senha final automaticamente. Contador de tentativas e botão "Desistir e revelar fases" visíveis.
    - **Desbloqueado:** aparecem o **Progresso do Calendário** (Step 0 a 7), o **Histórico** e as **Ações Avançadas** (exportar/excluir). O input some e as fases são **colapsadas** (Fase 0 + Senha Final, com as intermediárias em um `<details>` expansível). O botão **Bloquear** na barra do cofre rebloqueia a sessão sem recarregar a página.
    - O header mantém apenas a marca e os seletores de idioma/tema. Abaixo dele, a barra do cofre mostra o nome do cofre ativo centralizado, o botão **"← Cofres"** à esquerda (que rebloqueia o cofre e volta para a lista) e o estado **Bloqueado/Desbloqueado** à direita, com o botão **Bloquear** quando desbloqueado. Na tela de criação a barra mostra apenas o botão de voltar.
4.  **Painel de Ajuda (Feedback):**
    - Ao errar a senha, informa que a tentativa não foi reconhecida (as fases intermediárias **nunca** são reveladas por tentativa errada — apenas por treino de ≥ 80% ou pela desistência).
    - Ao acertar, exibe todas as fases de 0 a N-1.
5.  **Histórico:** Tabela com logs de tentativas (data, modo utilizado, similaridade e se houve mudança de Step). Tentativas — inclusive falhas — ficam em `meta.attemptLog` (limitado a 50) e são fundidas no cofre criptografado no próximo desbloqueio; o histórico persistido mantém as últimas 500 entradas por cofre.
6.  **Ações Avançadas:** Botões de "Exportar Cofre" e "Excluir Cofre" (exclusão exige a digitação exata da Fase 0 como confirmação; cofres corrompidos usam uma confirmação simples).

---

## 9. Restrições Técnicas e Operacionais
- **Arquitetura:** Single Page Application (SPA) compilada em um único arquivo `.html`.
- **Dependências:** Nenhuma biblioteca externa. Utiliza APIs nativas: `crypto.subtle` (PBKDF2, AES-GCM), `TextEncoder`, `localStorage` e algoritmo de Levenshtein implementado inline.
- **Performance:** O PBKDF2 é executado com 600.000 iterações em um **Web Worker** (Blob, com fallback para a thread principal), podendo levar até 1 segundo em dispositivos móveis — a interface permanece responsiva e o botão exibe "Verificando…" durante a operação.
- **Estratégia de Cache:** Recomenda-se que o usuário adicione a página aos favoritos ou utilize o recurso "Salvar página como" para garantir a disponibilidade offline.

---

## 10. Demonstração (dados fictícios)
O build também gera `dist/vault/demo.html`, uma cópia do app que grava somente em chaves com prefixo `demo_app:` no `localStorage` — as chaves reais `app:*` nunca são lidas nem alteradas. Se não houver dados da demo salvos, um seed embutido cria três cofres fictícios (em `pt-BR` ou `en-US`) com fases, histórico e progresso de exemplo.

- `demo.html?reset=1` apaga apenas as chaves `demo_app:*` e recria o template inicial.
- `demo.html?lang=en-US&reset=1` recria o template com os dados fictícios em inglês.
- O tema escuro e o idioma do seed (`pt-BR` por padrão) são independentes do navegador; os seletores do cabeçalho continuam funcionando.
- As senhas e fases dos cofres de demonstração estão em [`docs/demo.md`](docs/demo.md).

## 11. Build e Testes
- **Build em um comando:** `node scripts/build.js` (ou `npm run build`) limpa `dist/` e gera:
  - `dist/index.html` + `dist/assets/<locale>/` — landing page (HTML único + prints localizados);
  - `dist/vault/index.html` — o app offline;
  - `dist/vault/demo.html` — a demo com dados fictícios.
- **Testes:** `npm test` (Node 18+) usa o runner nativo `node --test`, sem dependências de runtime.
- As listas de CSS e JS do app são lidas de `src/css/styles.css` e dos `<script>` de `src/index.html`; o build falha se algum arquivo de `src/js` ou `src/css` ficar sem referência.
- O conteúdo da landing e o exemplo do tutorial ficam em `src/landing/i18n/` e são validados por `scripts/build-landing.js` (chamado por `scripts/build.js`).
- O template da demo é gerado no build (`scripts/demo-template.js`) com a mesma criptografia e validação de fases do app, então os cofres fictícios passam na verificação de integridade.

## 12. Deploy (Cloudflare Pages)
O build em `dist/` é um site estático pronto para o Cloudflare Pages:
- **Framework preset:** None
- **Comando de build:** `npm run build`
- **Diretório de saída:** `dist`
- **Root directory:** raiz do repositório (padrão)
- **Branch de produção:** `main`
- **Node:** a build image v3 padrão (Node 22) funciona; o build usa só APIs nativas do Node (Node 18+).

Rotas: `/` serve a landing page, `/vault/` serve o app e `/vault/demo.html` serve a demo. A landing e o app precisam estar na mesma origem (ex.: `passcreative.lertsn.im`) para manter os cofres `app:v:*` existentes no `localStorage` e as preferências compartilhadas `app:locale`/`app:theme`. Sem um `404.html`, o Cloudflare Pages faz fallback de rotas inexistentes para o `index.html` da raiz (a landing).
