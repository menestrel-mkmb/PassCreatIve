# Plano — Erros em modais, importação resiliente e renomear cofre

> Base: `fix/audit-run` (correções e testes da auditoria). Este plano ainda não
> foi implementado. Ele substitui, para backups autênticos com dados
> recuperáveis, a política anterior de rejeição seca de histórico/data.
>
> Escopo: (A) superfície de erros do app em modais humanos, sem erros que morrem
> apenas no console ou em toast técnico de 4 s; (B) classificação de backups em
> hard block × reset recriando o cofre, nome automático e renomear.

## Objetivos

1. Erros **esperados de domínio** continuam inline/toast traduzidos (validação
   de formulário, tentativa não reconhecida, erro de campo).
2. Erros **inesperados/internos** nunca ficam só no console nem em toast com
   `err.message` cru: abrem um modal bloqueante com título e texto em linguagem
   humana, dizendo o que aconteceu e o próximo passo.
3. Backups com senha correta e **HMAC válido**, mas data/estado/histórico
   inválidos, oferecem **resetar o cofre** (recriar a partir das fases, voltando
   ao Step 0) com confirmação explícita.
4. Backups sem autenticidade/estrutura mínima (tamper, formato, KDF, token,
   fases inválidas) sofrem **hard block**, sem oferta de reset.
5. Nome inválido não bloqueia: ganha nome automático com timestamp e o usuário
   pode renomear o cofre depois.
6. Sem dependências novas; preservar a arquitetura estática/offline.

## Decisões fechadas

- **Reset = recriar o cofre** via `createVault([phase0, ...fases, password],
  nome)`: novo `id`, novo `salt`, novo `exportToken`, novo ciphertext de vault
  vazio; `createdAt`/`lastStepChangeDate` = hoje, `currentStep = 0`,
  `lastAttemptDate = null`, `consecutiveFailures = 0`, `maxUnlockedPhase = 0`,
  `attemptLog`/`stepLog`/`successfulUnlockTimestamps` vazios. Fases e senha
  final preservadas. Se as fases não passarem nas regras atuais de criação
  (`validateVaultPhases`), o reset não é possível → hard block.
- `createdAt` inválido também dispara o reset (o efeito geral é “recriar o
  mesmo cofre”).
- `name` ausente/inválido/longo **não** é hard block: gera nome automático com
  timestamp e o cofre pode ser renomeado depois. Nome inválido sozinho **não**
  força reset do progresso.
- **KDF:** `iterations` válido em `[100_000, 2_000_000]`; fora disso (inclusive
  acima de 2 milhões, para evitar DoS local) → hard block de formato.
- **Cancelar** o modal de reset fecha sem erro e sem gravar nada.
- **HMAC é verificado antes** de qualquer classificação de dados recuperáveis.
  HMAC divergente → hard block `backupTampered`, mesmo que o conteúdo também
  tenha histórico/data inválidos.
- **Falha criptográfica esperada × erro de ambiente:** só `OperationError`
  (senha errada/ciphertext corrompido) é falha esperada; crypto/worker
  indisponível, `TypeError` e exceções de JS propagam como erro inesperado
  (modal da Parte A) e não como "senha incorreta" nem como tentativa gasta.
- **Estado de integridade do cofre:** `vaultStatus` passa a distinguir
  `'ok' | 'tampered' | 'error'` (verificação ok, adulterado, falha interna ao
  verificar); só `'tampered'` é corrupção.
- O botão **Renomear** fica no card da lista de cofres (o mesmo handler pode ser
  reutilizado no dashboard se desejado) e só aparece para cofre `'ok'`;
  `renameVault` revalida a integridade antes de salvar.
- Suposição: o reset gera novo `id`/`salt`/`exportToken`; não preserva o id
  antigo do backup.

---

# Parte A — Erros sem console mudo: modais humanos

## A1. Classificação de erros

| Classe | Exemplos | Destino |
|---|---|---|
| Esperado de domínio (`err.code` traduzível) | `nameTooLong`, `phase*`, `setupMismatch`, `vaultNotFound`, erro de backup de forma esperada | Toast/inline existente, traduzido; **sem modal** |
| Falha de backup de alto impacto | Formato inválido, KDF fora da faixa, senha/decrypt falhou (`OperationError`), **HMAC divergente**, token ausente, núcleo estrutural inválido, reset impossível | **Modal de erro** humano com motivo e “Fechar” |
| Inesperado/interno (sem `err.code`, exceção de render, storage/crypto inesperado, promise rejeitada) | `TypeError` em `renderHistory`, `renderApp` lançando em listener, falha de `crypto.subtle.digest`, rollback parcial | **Modal de erro** humano com contexto da operação; detalhes técnicos opcionais recolhidos |

Regra de texto: a mensagem principal nunca usa `err.message` cru. O detalhe
técnico (`err.name: err.message`) fica em um `<details>` “Detalhes técnicos”
recolhido, útil para depuração sem virar a mensagem do usuário.

Mensagens humanas dizem também o estado dos dados:
- operação abortada antes de persistir → “Nada foi salvo/alterado.”
- falha depois de persistir (ex.: desbloqueio salvou, mas a tela não atualizou)
  → “Seus dados foram salvos, mas a tela não pôde ser atualizada. Recarregue.”
- estado incerto (rollback falhou) → aviso explícito para recarregar/importar
  backup.

## A2. Componente de modal

- Novo `#modal-error` em `src/index.html` seguindo o markup dos modais atuais
  (`.modal-backdrop`, `.modal`, título, corpo, ações, botão “Entendi”).
- `showErrorModal({ title, message, details, params })` em
  `src/js/ui-modals.js`:
  - usa `activateDialog(backdrop, closeButton, close)` para `role="dialog"`,
    `aria-modal`, foco preso, Escape e restauração de foco;
  - uma instância por vez; chamadas repetidas com o mesmo erro não empilham
    (marcar `err.__reported` ou equivalente); se já aberto, ignora/atualiza sem
    criar segundo backdrop;
  - retorna Promise resolvida ao fechar;
  - não depende de `console.*`.
- `reportUnexpectedError(err, contextKey, options)` (em `ui-core.js` ou
  `ui-modals.js`) com chaves i18n por contexto: `startup`, `unlockScreen`,
  `saveAttempt`, `setup`, `surrender`, `openVault`, `lockVault`, `export`,
  `import`, `delete`, `rename`, `landing`. Ex.:
  `errorModal.unlockScreen` = “O cofre foi desbloqueado, mas a tela não pôde ser
  atualizada. Seus dados foram salvos. Recarregue a página.”;
  `errorModal.saveAttempt` = “Não foi possível concluir a tentativa. Nada foi
  salvo ou alterado.”
- Cada operação que persiste antes de renderizar separa os dois estágios no
  `try/catch` (ou marca o erro com `stage`/`persisted`): falha antes/durante a
  persistência usa texto “Nada foi salvo/alterado.” (ou estado incerto se o
  rollback falhou); falha só na renderização após persistir usa texto “foi
  salvo, mas a tela não pôde ser atualizada. Recarregue.” e não convida a
  repetir a ação (repetir import/setup cria cofre duplicado).
- Chaves nos dois catálogos (`pt-BR`/`en-US`): título genérico “Algo deu
  errado”, botões, mensagens por contexto, “Detalhes técnicos”. Quando o
  catálogo i18n não carregou (falha de boot/landing), `showErrorModal` usa
  texto literal de fallback embutido (não `t()`, que devolve a chave crua);
  `t()` só é usado quando `hasI18nMessage(key)` é verdadeiro.
- `isKnownError(err)`/classificação: erro com `err.code` conhecido e chave i18n
  → domínio; caso contrário → inesperado.

## A3. Onde integrar

| Local | Hoje | Mudança |
|---|---|---|
| `src/js/ui-events.js:9-19` `serializeAction` | Só `try/finally`; handler que lança vira unhandled rejection | `catch` para erro inesperado → `reportUnexpectedError(err)`; erros de domínio seguem tratados nos handlers. `finally` continua resetando busy; handlers que persistem e depois renderizam separam os estágios para o texto dizer se salvou |
| `src/js/main.js:36-80` boot e listener `storage` | `async` sem `catch`; falha de `initI18n`/`refresh`/`renderApp` fica só no console e tela vazia/parcial | `try/catch` no boot e no listener; falha de boot → modal `startup` com texto literal de fallback (“Não foi possível iniciar. Recarregue a página.” — o catálogo pode não ter carregado); storage event re-renderiza ou modal |
| `src/js/ui-events.js:296-298` `handleAttempt` | `catch` amplo mostra toast com `err.message` cru (ex.: `TypeError` do histórico) | Separar três estágios: erro de domínio de `attemptCombined` → toast/inline; erro inesperado **antes/durante persistir** (ex.: `saveMeta`/`persistVault` falhando) → modal `saveAttempt` “Nada foi salvo/alterado” (ou aviso de rollback incerto); `renderApp` após desbloqueio persistido em `try/catch` próprio → modal `unlockScreen` “dados salvos, tela não atualizou” |
| `src/js/ui-events.js` catches de `handleSetupSubmit`, `handleExport`, `performImport`, `handleDeleteVault`, `handleRenameVault`, `handleSurrender` | Toast `translateError(err)`; erro interno vira mensagem JS crua por 4 s | `err.code` conhecido → toast/erro de campo atual; desconhecido → modal do contexto (`setup`, `export`, `import`, `delete`, `rename`, `surrender`). Em `handleSetupSubmit` e `performImport`, separar falha da criação/import de falha do `renderApp` pós-persistência (modal “salvo, mas tela falhou; recarregue”, sem convidar retry que duplicaria cofre) |
| `src/js/ui-events.js:142-152,175-180` `openVault`/`lockActiveVault` | Falha de `saveMeta` vira toast `{reason}` com `translateError`; `renderApp` pode lançar fora do catch | Falha de persistência: toast/modal conforme classe; `renderApp` protegido pelo `serializeAction`/modal; modal diz se o cofre abriu ou não; status de verificação segue `'ok'|'tampered'|'error'` (ver `refreshVaultIntegrity`) |
| `src/js/i18n.js:273-281,314-316` `setLocalePref`/listener `change` | `renderApp()` lança dentro do listener → só console | `try/catch` → modal `unlockScreen`/`render`; não deixa a UI em estado silenciosamente quebrado |
| `src/landing/landing.js:320-330,195-279` `initLanding`/`problemController.start` | `async` sem `catch` → console; seções vazias/animação parada | Versão mínima de aviso na landing: modal/banner estático com mensagem humana literal (não depender do catálogo i18n, que pode ter falhado) e botão fechar; `try/catch` no init e nas chamadas de `start` |
| `window` `error` + `unhandledrejection` | Não existe barreira global | Listeners de última instância (no app e na landing) que chamam `reportUnexpectedError` uma vez por erro; erros já tratados marcados para não duplicar modal |
| `src/js/storage.js:109-120` `doSaveMeta` | `catch` da falha de SHA-256 engole o erro e grava `meta` com `integrity` antiga/ausente; ação parece dar certo, próximo load marca cofre corrompido | Remover o swallow: falha de hash deve rejeitar `saveMeta` com erro codificado (`storageSaveFailed`/`integrityFailed`); a ação não grava estado inconsistente e abre modal de operação |
| `src/js/storage.js:205-220` `persistVault` rollback | `catch` interno engole falha de restauração; só o erro original é mostrado | Coletar falha de rollback e anexar ao erro reportado; modal avisa que o cofre pode ter ficado inconsistente e orienta recarregar/importar backup |
| `src/js/services-unlock.js:52-61` `attemptCombined` | Qualquer erro de decrypt é tratado como senha errada/tentativa falha/penalidade | Tratar como tentativa falha apenas falha criptográfica esperada (`isExpectedCryptoFailure`: `OperationError`); erro de ambiente (crypto ausente, worker/fallback quebrado, `TypeError`) propaga como inesperado → modal `saveAttempt`. Incrementar `sessionAttemptCount`/`engageFinalCap` só depois de decrypt bem-sucedido ou falha esperada; erro de ambiente não consome tentativa nem aplica penalidade. Worker **precisa** preservar `name` do erro (obrigatório também em `encrypt-enhance.md`) |
| `src/js/ui-core.js` `refreshVaultIntegrity` (fix branch) | `catch` marca `false` = mesmo badge de cofre adulterado | `vaultStatus` com três estados: `'ok'`, `'tampered'` (falha real de hash) e `'error'` (verificação lançou: digest/crypto falhou). Lista: badge separado “Não foi possível verificar” para `'error'`, cofre corrompido só para `'tampered'`; Open em `'error'` re-tenta verificar e, se falhar de novo, abre modal `openVault` dizendo que não foi possível verificar e nada foi alterado (não acusa adulteração); Renomear só em `'ok'`. `'tampered'` mantém bloqueio/aviso atual |
| `src/js/ui-core.js` `formatDate` | Data inválida vira `Invalid Date` silenciosamente | Validação barra datas inválidas; no legado, retornar `—` em vez de `Invalid Date` (sem modal para dado já sanitizado) |
| Catches benignos `theme.js`, `i18n.js` (preferência bloqueada, `decodeURIComponent`, `Intl.PluralRules`), `worker.js` fallback main-thread | Fallback intencional | Manter sem modal; se o fallback falhar, o erro propaga para o caller e cai na barra global/modal |

Observação: o fallback do `worker.js` para a main thread continua silencioso
quando dá certo (degradação esperada); a falha do fallback não pode ser
silenciosa.

## A4. Testes da Parte A

- `showErrorModal`: role/label, foco inicial, Escape fecha, foco restaurado,
  uma instância por vez, texto pt-BR/en-US, detalhes técnicos recolhidos; nunca
  usa `err.message` como texto principal; com catálogo faltando usa fallback
  literal (não mostra chave `errorModal.*`).
- `serializeAction` com handler lançando → modal, sem unhandled rejection; erro
  de domínio → toast existente, sem modal.
- `handleAttempt`: renderização lançando após desbloqueio → modal
  `unlockScreen` (“dados salvos”); `saveMeta`/`persistVault` falhando dentro de
  `attemptCombined` → modal `saveAttempt` (“nada salvo”/rollback incerto), nunca
  “dados salvos”; tentativa errada normal continua inline, sem modal.
- `handleSetupSubmit` e `performImport`: `createVault`/persist falhando → sem
  duplicar; persist ok + `renderApp` lançando → modal dizendo que foi salvo e
  para recarregar, sem convidar retry.
- `handleSurrender` com erro inesperado → modal `surrender`, não toast cru.
- Troca de idioma com `renderApp` lançando → modal, não só `pageerror`.
- Boot falhando (`initI18n`/`refresh`/`renderApp`) → modal `startup`, sem tela
  vazia; quando o próprio `initI18n`/fetch do catálogo falha, o modal ainda
  mostra texto humano literal.
- `doSaveMeta` com `crypto.subtle.digest` rejeitando → `saveMeta` rejeita,
  nada de `meta` inconsistente, modal na ação; `persistVault` com rollback
  falhando → erro reportado menciona risco e orienta recarregar.
- `attemptCombined`: erro `OperationError`/senha errada continua tentativa e
  consome a tentativa; erro de ambiente (ex.: `TypeError`, crypto indisponível)
  vira erro inesperado, não aplica penalidade e não consome
  `sessionAttemptCount`.
- Worker/bridge: erro `OperationError` enviado pelo worker chega ao caller com
  `.name === 'OperationError'`; falha de ambiente chega com nome próprio.
- `refreshVaultIntegrity`/`openVault`: hash divergente → `'tampered'` (badge
  corrompido, abrir bloqueado); exceção na verificação → `'error'` (badge “não
  foi possível verificar”, abrir re-tenta e mostra modal sem chamar de
  adulterado); Renomear só em `'ok'`.
- Barreira global `error`/`unhandledrejection` mostra modal uma vez.
- Landing: falha de `initLanding`/animação mostra aviso humano literal mesmo sem
  catálogo.
- Playwright/Chromium (manual e depois automatizado se houver harness):
  - injetar falha em `renderApp` + trocar idioma → modal visível, zero
    `pageerror` não tratado;
  - injetar falha em `crypto.subtle.digest` + tentativa falha → modal, cofre não
    fica marcado como corrompido, tentativa não é descontada;
  - `step-log-null.json` não deve mais exibir só toast cru; cai no fluxo da
    Parte B.

---

# Parte B — Importação de backups: hard block × reset × nome automático

## B1. Ordem do pipeline (`src/js/services-unlock.js`)

0. Entrada do arquivo em `performImport` (UI): erro de leitura do arquivo →
   inesperado (modal import); `JSON.parse`, JSON que não é objeto simples com
   exatamente uma chave string → `backupInvalidFormat` (hard block, sem KDF).
1. `parseBackupBundle` — formato, prefixos de tamanho (6 hex exatos, `>= 0`),
   tamanho, header v2, iterações entre `100_000` e `2_000_000` (novo teto),
   salt/hmac/consumo exato do corpo (ver `encrypt-enhance.md`). Erro → hard
   block `backupInvalidFormat` (modal).
2. Decriptar **somente** `vault`. Falha criptográfica esperada
   (`OperationError`) → hard block `backupWrongPassword` (“Senha incorreta ou
   arquivo corrompido”, modal; sem reset). Erro de ambiente (crypto/worker
   quebrado, `TypeError`) → erro inesperado do import (modal da Parte A), não
   “senha incorreta”.
3. Checagem mínima do `vault`: objeto válido e `exportToken` string não vazia.
   Ausente/inválido → hard block (sem token não há como verificar HMAC).
4. **Verificar HMAC** (tempo constante, `encrypt-enhance.md`) antes de validar
   campos/textos e antes de decriptar `meta`/`fases`. Divergente → hard block
   `backupTampered` (“Arquivo adulterado ou corrompido — importação bloqueada”,
   modal; **nunca** oferece reset, mesmo com histórico/data inválidos).
5. Decriptar `meta` e `fases`. Falha criptográfica esperada (`OperationError`,
   com HMAC já válido) → hard block `backupTampered` (inclui troca da chave
   JSON/`dataKey`, que não fica dentro do HMAC); erro de ambiente → inesperado.
6. Inspecionar o conteúdo (`inspectImportedData`):
   - **fatal** (estrutura): hard block;
   - **recuperável** (datas/estado/histórico): se `allowReset` não veio, lançar
     `backupResetRequired` com `issues` (`dates`, `progress`, `history`);
   - nome inválido: não bloqueia, não é recuperável por reset; apenas marca
     `autoName = true`;
   - nada inválido: import normal.
7. Caminho normal: normaliza campos legados/ausentes, aplica nome (automático
   se preciso), persiste ciphertext original como hoje (`resolveImportId`).
8. Caminho reset confirmado (`allowReset: true`): recria o cofre via
   `createVault` (ver B3) e retorna `{ id, meta, reset: true }`.

Novo código `backupResetRequired` (erro interno de fluxo, não precisa ser
mostrado cru; `err.issues` orienta o texto do modal). Para fases inválidas no
reset, propagar erro de fase traduzido (`phaseEmpty`, `phaseTooSimilar`, etc.)
em modal de hard block; nada é persistido.

O HMAC não cobre `dataKey`; a ligação vem do `metaSalt` derivado dela. Trocar a
chave JSON de um backup válido deixa o vault decriptar e o HMAC passar, mas
`meta` falha — por isso o passo 5 é sempre `backupTampered`, nunca
`backupWrongPassword` nem reset.

## B2. Classificação final

### Hard block (modal de erro, sem reset)

- Formato/header inválido, bundle curto, JSON de arquivo inválido,
  `iterations < 100_000` ou `iterations > 2_000_000`, prefixo de tamanho
  inválido.
- Senha errada/falha criptográfica esperada no vault (AEAD não distingue senha
  errada de ciphertext corrompido; ambos bloqueiam via `OperationError`).
- **HMAC divergente**; falha criptográfica esperada em `meta`/`fases` após HMAC
  válido (inclui `dataKey` trocado) → `backupTampered`.
- `vault` ausente/não objeto ou sem `exportToken` válido.
- `meta` não objeto; `phase0` ausente/inválida; `totalPhases` fora de 4–11;
  `fases` com contagem errada, não array ou fase vazia; `vault` não objeto.
- Fases do backup que não passam em `validateVaultPhases` ao recriar no reset.
- Erros internos/ambiente no import → modal de erro (Parte A), não “senha
  incorreta”.

### Recuperável (HMAC válido + núcleo íntegro → oferta de reset)

- `createdAt` inválido/ausente.
- `lastStepChangeDate` presente e inválido; `lastAttemptDate` presente e
  inválido (ausentes/null continuam aceitos como legado).
- `currentStep` inválido; `consecutiveFailures` ou `maxUnlockedPhase` presentes
  e inválidos.
- `meta.attemptLog` inválido (não array ou entradas que falham
  `isValidLogEntry`).
- `vault.stepLog` inválido (não array ou entradas malformadas, ex.: `[null]`).
- `vault.successfulUnlockTimestamps` inválido (não array ou item não string).

### Nome

- `meta.name` ausente, não string, vazio após trim ou > 60 caracteres → gera
  nome automático com timestamp (`common.autoImportedName`, ex.: “Cofre
  importado 2026-12-24 14:05”) em vez de bloquear. Não dispara reset sozinho;
  se o reset for confirmado por outro motivo, o cofre recriado usa esse nome.
- O usuário pode renomear depois (B4).

### Campos opcionais legados ausentes

- `attemptLog`, `lastAttemptDate`, `lastStepChangeDate`, `consecutiveFailures`,
  `maxUnlockedPhase` ausentes continuam aceitos como legado (comportamento
  atual de compatibilidade); não forçam reset.

## B3. Implementação do reset

- `importBackup(value, dataKey, password, options = {})`, com
  `allowReset` booleano.
- Quando `allowReset` é true e há issues recuperáveis:
  - `meta.name` válido? usa; inválido/ausente? usa `autoVaultName(now)`.
  - `phases = [meta.phase0, ...fases, password]` (senha digitada é a fase
    final; `createVault` valida e só usa a fase final para derivar a chave).
  - Chama `createVault(phases, finalName)`. O caminho real de criação já:
    valida `validateVaultPhases`, gera novo id/salt/exportToken, cria meta
    Step 0/datas hoje/histórico vazio, criptografa vault vazio e persiste com
    rollback via `persistVault`.
  - Retorna `{ id, meta: loadMeta(id), reset: true }` (ou equivalente) para a
    UI; toast de sucesso menciona “progresso resetado (Step 0)”.
  - Se `createVault` lançar erro de fase/validação → não persiste nada (já
    valida antes de gerar id/salt) e o chamador mostra modal de hard block com
    o erro traduzido.
- Cancelamento do usuário: `performImport` não chama `importBackup` de novo;
  nada é gravado; sem toast de erro.
- O fluxo atual de `performImport` (UI) captura `backupResetRequired`, abre o
  modal de confirmação e, se confirmado, chama
  `importBackup(..., { allowReset: true })`. (Retry decripta de novo; aceitável
  por ser caminho raro.)
- `parseBackupBundle`: validar faixa de iterações e prefixos.
  `exportBackup` (regra única, igual a `encrypt-enhance.md`): se
  `meta.kdfIterations` está em `[MIN_KDF_ITERATIONS, MAX_KDF_ITERATIONS]`, usa
  esse valor e reutiliza o `vaultCt` atual; se ausente/inválido/fora da faixa,
  usa `PBKDF2_ITERATIONS` (600k) no header e re-cifra o vault a partir de
  `sessionVault`/`sessionPassword` com 600k (nunca header 600k com ciphertext
  de outra contagem). Não existe fallback silencioso só para o header nem erro
  `exportKdfUnsupported`.

### Modal de confirmação de reset

- Novo `#modal-reset-import` (ou reutilizar base de modal) com `activateDialog`;
  título “Backup com dados inconsistentes”.
- Texto (pt-BR):
  > “A senha está correta e o arquivo não parece adulterado, mas há dados
  > inválidos de data/estado/histórico. Você pode importar mesmo assim
  > recriando o cofre: as mesmas fases e a senha final serão mantidas, mas o
  > cofre **volta ao Step 0**, perde todo o histórico e recebe novas chaves
  > internas. O nome atual será mantido (ou você poderá renomear depois).”
- Lista curta do que será apagado (Step, histórico, datas de progresso) e, se
  for o caso, “nome inválido: será usado um nome automático com data/hora”.
- Botões: **Cancelar** (foco inicial; Escape fecha) e **Importar e voltar para
  Step 0**.
- `en-US` equivalente.

### Modais de hard block

- Hard blocks de import exibem modal de erro humano (Parte A) com motivo
  específico: formato/KDF, senha/arquivo corrompido, **arquivo adulterado**,
  estrutura inválida, fases fora das regras de criação no reset.
- Nunca existe botão de “resetar” para hard block.

## B4. Renomear cofre

- `renameVault(id, name)` em `src/js/services.js`:
  - `name = normalizeVaultName(name)`; se vazio após trim lançar
    `serviceError('nameEmpty', ...)`; > 60 já lança `nameTooLong`;
  - carrega `meta = loadMeta(id)` (erro `vaultNotFound` se ausente);
  - **revalida a integridade** (`await verifyVaultIntegrity(id)`) antes de
    gravar: se `false` → lançar erro codificado `vaultIntegrityFailed` (modal/
    toast traduzido, nada é salvo e o hash antigo não é reescrito); se a
    verificação lançar (ambiente) → propaga como inesperado;
  - só então `meta.name = name`; `await saveMeta(meta, id)` (que recalcula o
    hash do meta novo); retorna `meta`.
- Modal `#modal-rename` em `index.html`/`ui-modals.js` com input de texto
  (valor atual), label acessível, `activateDialog`, Enter confirma, Escape
  cancela; botão “Renomear” no card da lista (ação `data-action="rename"`),
  visível só para cofre com `vaultStatus === 'ok'`; pode ser ligado também na
  barra do dashboard se desejado.
- `handleRenameVault(id)` em `ui-events.js`: abre modal, valida/salva via
  `renameVault`, toast “Cofre renomeado.”, `renderApp()`; erro conhecido →
  toast/erro no campo do modal; inesperado → modal (Parte A). Persistência ok +
  `renderApp` lançando → modal `rename` dizendo que o nome foi salvo e para
  recarregar, sem convidar retry.
- i18n: `vaultList.rename`, `renameModal.*`, `toasts.renamed`,
  `errors.nameEmpty`, `errors.vaultIntegrityFailed`, `common.autoImportedName`.
- Coerência: o nome automático de import cabe em 60 caracteres e é editável
  pelo Renomear logo após o import.

## B5. Fixtures manuais e testes da Parte B

- Atualizar `scripts/make-audit-fixtures.js`:
  - `step-log-null.json` e `invalid-date.json` continuam iguais (HMAC válido,
    dados recuperáveis) — comportamento manual muda para modal de reset →
    cofre recriado Step 0 com as mesmas fases/senha.
  - Novo `tampered-step-log.json`: derivado do `step-log-null.json` alterando o
    último caractere do HMAC **por outro caractere hex diferente** (ex.: `f` →
    `e`); continua tendo 64 hex, então passa pelo parser e falha no HMAC →
    hard block de adulterado (`backupTampered`), sem oferta de reset (mesmo
    tendo `stepLog:[null]`). Se virar não-hex, o teste vira `backupInvalidFormat`
    e não exercita o caminho de tamper.
  - Opcional: `invalid-name.json` (nome > 60) para testar import com nome
    automático + renomear.
- Atualizar `docs/audit-fixtures.md` com roteiro antes/depois, inclusive
  cancelar reset, confirmar reset, tamper e renomear.
- Testes automatizados (ajustar `tests/audit.test.js` e criar/estender
  `tests/backup.test.js`, `tests/ui.test.js`, `tests/i18n.test.js`):
  - Arquivo não-JSON/JSON `null`/multi-chave → `backupInvalidFormat` (hard
    block de formato, não modal de erro interno); erro de leitura → inesperado.
  - HMAC é verificado antes da inspeção: backup com HMAC inválido **e**
    histórico inválido → `backupTampered`, nunca `backupResetRequired`.
  - Troca de `dataKey` em backup válido → `backupTampered` após HMAC válido,
    não `backupWrongPassword` nem reset.
  - Erro de ambiente no decrypt do import (ex.: `TypeError`) → erro inesperado
    (modal Parte A), não `backupWrongPassword`/`backupTampered`.
  - HMAC válido + `stepLog:[null]`/data inválida/`attemptLog` inválido:
    `importBackup` sem `allowReset` → `backupResetRequired` com `issues`;
    com `allowReset` → sem persistir no primeiro caso; no segundo cria cofre
    novo: Step 0, datas hoje, histórico vazio, nome preservado (ou automático),
    fases iguais, `validateVaultPhases` aplicada, vault novo decripta com a
    mesma senha, `integrity` válida, id/salt/exportToken novos.
  - `createdAt` inválido ⇒ reset; `name` inválido sozinho ⇒ import normal,
    Step/histórico preservados, nome timestamp; nome inválido + dados inválidos
    ⇒ reset com nome timestamp.
  - Estrutura fatal (phase0, totalPhases, fases, vault sem token) ⇒ hard block
    sem reset; fases fora das regras no reset ⇒ hard block com erro de fase.
  - `parseBackupBundle` rejeita iterações > 2.000.000, prefixo de tamanho
    não-hex/negativo; aceita 100.000 e 2.000.000.
  - UI: modal de reset (Cancelar não chama retry/grava; Confirmar importa
    resetado; Escape/foco); modal de hard block; modal de renomear; Renomear no
    card salva nome/integrity e re-renderiza; cofre `'tampered'` e `'error'` não
    mostram Renomear; `renameVault` vazio/longo/vault inexistente.
  - `vaultStatus`: `verifyVaultIntegrity` retornando `false` → `'tampered'`
    (badge corrompido, abrir bloqueado); lançando exceção → `'error'` (badge
    “Não foi possível verificar”; abrir re-tenta e mostra modal `openVault` sem
    acusar adulteração). Atualizar os testes atuais de `tests/audit.test.js`
    que esperam `false` para erro de verificação (`:150-180`) e o teste de
    `openVault` que espera apenas toast.
  - `renameVault` com meta adulterado → rejeita `vaultIntegrityFailed`, não
    grava nome nem reescreve `integrity`; se a verificação lançar → inesperado.
  - Boot/UI: falha no fetch do catálogo (`initI18n`) ainda mostra modal
    `startup` com texto humano literal, não chave `errorModal.*`.
  - `handleAttempt`: falha de `saveMeta`/`persistVault` dentro de
    `attemptCombined` → modal diz “nada salvo” (ou rollback incerto), não
    “dados salvos”; falha só no `renderApp` após desbloqueio → modal “dados
    salvos, recarregue”. Erro de ambiente no decrypt não consome
    `sessionAttemptCount`.
  - `handleSetupSubmit`/`performImport`: persist ok + `renderApp` lançando →
    modal diz salvo/recarregue e não duplica cofre em retry; `handleSurrender`
    com erro inesperado → modal `surrender`.
  - Cancelar reset: sem erro, sem toast, sem nova entrada em `localStorage`.
- Atualizar `README.md`/`README.pt-BR.md` seção 7 (política de import:
  hard block × reset recriando cofre × nome automático/renomear) e refs de
  `docs/plans/audit-fix.md` para este plano quando aplicável.

## Aceite final

- `npm test` 100% verde (75 pré-existentes + testes de auditoria ajustados +
  novos de modal/reset/hard block/rename) e `npm run build` ok.
- `npm run audit:fixtures` gera os fixtures; manual/Playwright/Chromium:
  - `step-log-null.json` e `invalid-date.json`: senha `Auditoria#2026` → modal
    de reset; cancelar não grava; confirmar cria cofre Step 0 limpo que
    desbloqueia com a mesma senha; histórico vazio; nome “Cofre Auditoria”
    renomeável;
  - `tampered-step-log.json`: modal de hard block de adulterado, sem reset;
  - editar `attemptLog[0].success` via DevTools continua detectado como
    corrupção;
  - falha injetada em `renderApp`/`crypto.subtle.digest` abre modal humano, sem
    `pageerror` não tratado e sem toast técnico cru; `doSaveMeta` não grava
    integridade obsoleta; a mensagem distingue “nada salvo” de “salvo, tela não
    atualizou”;
  - falha no fetch do catálogo i18n ainda mostra texto humano no modal de boot;
  - cofre com nome inválido importado recebe nome timestamp e pode ser
    renomeado pela lista; renomear cofre adulterado é bloqueado sem reescrever
    o hash.
- Sem `console.*` como mecanismo de aviso ao usuário; sem dependências novas.

## Riscos e rollback

- Backups com fases que não passam nas regras atuais de criação não podem ser
  resetados; caem em hard block com mensagem de fase. Alternativa futura:
  relaxar regras apenas para recriação, mas isso pode gerar cofre com fluxo de
  treino quebrado — não fazer agora.
- Reset re-criptografa um cofre novo (uma derivação PBKDF2 extra no caminho de
  recover); aceitável para caminho raro; se incomodar, separar
  `prepareImport`/`commitImport` depois.
- HMAC só protege contra alteração por quem não tem senha/token; quem tem a
  senha pode gerar backup autenticado com dados inválidos e receberá a oferta
  de reset. A oferta é segura porque só descarta progresso/histórico e rebaixa
  para Step 0, mantendo a validação normal de fases/senha.
- Reset altera identidade criptográfica (`id`/`salt`/`exportToken`): backups
  antigos do mesmo cofre não abrem o cofre recriado (como esperado); a senha e
  as fases continuam iguais.
- Classificação esperado × ambiente depende do worker preservar `name`; o
  fallback main-thread já preserva `DOMException`, então o caminho mais usado
  em testes é diferente do navegador — por isso o teste explícito do protocolo
  do worker é obrigatório.
- Rollback por commit; sem migração em massa de dados locais (cofres válidos não
  mudam; a normalização de `kdfIterations` fora da faixa no desbloqueio/export
  está em `encrypt-enhance.md`; o próximo import/reset ou rename usa as novas
  regras).
