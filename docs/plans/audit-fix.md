# Plano — Correção das pendências de auditoria (Fase 2)

> Branch: `fix/audit-run`, empilhada sobre `tests/audit-check` (os testes e
> fixtures da Fase 1 são a base de verificação). Depende de
> `docs/plans/audit-tests.md`.

## Objetivo

Tornar verdes os testes de defeito adicionados na Fase 1 sem regredir os 75
testes existentes nem os guardas, mantendo o app sem novas dependências e sem
novas camadas.

## Decisões

- O hash de integridade passa a cobrir o `meta` inteiro, com chaves ordenadas
  recursivamente. Cofres já gravados com o esquema antigo (`JSON.stringify(meta,
  metaKeys)`, que serializava cada entrada de `attemptLog` como `{}`) são
  aceitos **uma vez** na verificação e têm o hash regravado no esquema novo
  (best-effort; falha de escrita não derruba o cofre nem o boot).
- Backup com histórico/estado inválido é **rejeitado inteiro** no import, com
  erro traduzido; não é saneado silenciosamente.
- O `renderHistory()` ignora defensivamente entradas que não sejam objetos
  (dados locais antigos/corrompidos), sem esconder erros de campos escapados.
- As regras de criação de fases passam a existir só em `services.js`
  (`validateVaultPhases`), reutilizada por `createVault`, pelos scripts de build
  e pelos testes.

## 1. Integridade canônica e migração (`src/js/storage.js`)

- Adicionar serialização canônica recursiva (`sortKeysDeep`/`stableStringify`)
  e um único helper de payload/hash usado por `doSaveMeta` e
  `verifyVaultIntegrity` (remover o cálculo duplicado).
- `doSaveMeta` grava com o esquema novo.
- `verifyVaultIntegrity`:
  - hash novo confere → íntegro;
  - senão, calcula o hash no esquema antigo; se conferir, aceita e regrava
    `meta.integrity` no esquema novo com `setItem` em `try/catch`;
  - `stored` ausente em `meta.version` (v2) → `false`;
  - `stored` ausente em metadados legados (sem `version`) → calcula/grava o hash
    novo best-effort e retorna `true`.
- Testes verdes: editar campo aninhado falha; cofre com hash antigo continua
  abrindo, é migrado e passa a detectar edição aninhada; `setItem` lançando erro
  na adoção não rejeita.
- Regressão esperada: os testes atuais de integridade (v2 sem hash, adoção
  legada, meta editado) continuam verdes.

## 2. Histórico robusto (`src/js/services.js`, `src/js/services-unlock.js`, `src/js/ui-render.js`, i18n)

- Em `services.js`, perto de `pushMetaLog`:
  - `isValidDateString(value)` — `YYYY-MM-DD` com data de calendário real;
  - `isValidLogEntry(entry)` — objeto simples; `date` válido; `mode` em
    `unlock | train | surrender`; campos opcionais com tipo/faixa corretos
    (`success` booleano, `similarity` número 0–1, `phaseMatched`/`newStep`/
    `attemptCount` inteiros nas faixas).
- `validateImportedData` (`services-unlock.js`):
  - valida cada entrada de `vault.stepLog` e `meta.attemptLog` com
    `isValidLogEntry` (`backupHistoryInvalid`);
  - valida `vault.successfulUnlockTimestamps` como array de strings;
  - valida `createdAt`, `lastStepChangeDate` e `lastAttemptDate` (quando
    presentes) com `isValidDateString` (`backupDateInvalid`, mensagem
    generalizada para "data inválida");
  - valida `consecutiveFailures` e `maxUnlockedPhase` (quando presentes) como
    inteiros ≥ 0 (`backupTrackingInvalid`, nova chave nos dois catálogos).
- `applyUnlockSuccess`: antes de fundir `meta.attemptLog` em `vault.stepLog`,
  descartar entradas inválidas com `isValidLogEntry`.
- `renderHistory`: usar apenas entradas objeto (ignorar `null`, arrays e
  primitivos); manter o escape atual dos detalhes.
- i18n `pt-BR`/`en-US`: ajustar `errors.backupDateInvalid` e adicionar
  `errors.backupTrackingInvalid` nos dois catálogos.
- Testes verdes: rejeições de importação, `renderHistory` sem exceção; fixture
  `step-log-null.json` e `invalid-date.json` passam a ser recusados no import
  com toast traduzido.

## 3. Escape de atributos (`src/js/ui-core.js`)

- `escapeHtml(str)` passa a escapar explicitamente `& < > " '`
  (`&amp; &lt; &gt; &quot; &#39;`) via substituição de string, sem depender de
  `div.textContent` + `innerHTML`.
- Testes verdes de aspas e da lista de cofres; `quote-key.html` deixa de gerar
  atributo `onmouseover`.

## 4. Tolerância a falha de armazenamento/boot (`src/js/ui-core.js`, `src/js/ui-events.js`)

- `ui-core.js` `refreshVaultIntegrity`: `try/catch` por cofre; erro define
  `vaultStatus.set(id, false)` e continua a verificação dos demais.
- `ui-events.js` `openVault`: capturar erro de `verifyVaultIntegrity`, tratar
  como `!intact` (toast `toasts.integrityFailed`, permanecer na lista).
- A escrita best-effort do hash legado já fica coberta no item 1.
- Testes verdes: lista continua renderizando com um cofre problemático;
  `openVault` não rejeita.

## 5. Regras de criação em um só lugar (`src/js/services.js`, scripts de build, testes)

- Extrair de `createVault` a função pura `validateVaultPhases(phases)`,
  preservando mensagens, códigos, `phaseIndex` e ordem de validação; `createVault`
  continua validando o nome antes das regras de fase (como hoje).
- `scripts/build-landing.js`:
  - carregar `similarity.js` + `services.js` em VM e usar
    `validateVaultPhases` dentro de `validateExample` (remover
    `SIMILARITY_BLOCK_THRESHOLD`, `SIMILARITY_THRESHOLD`, `loadSimilarity` e os
    laços duplicados);
  - manter as mensagens específicas de exemplo (objeto ausente, `punchline`).
- `scripts/demo-template.js`: carregar `similarity.js` + `services.js` em VM e
  usar `validateVaultPhases` em `validatePhases`; remover `0.8`/`0.75` e regras
  copiadas.
- `tests/demo.test.js` e `tests/landing.test.js`: usar o validador real do app
  em vez de thresholds hardcoded; atualizar asserções de mensagem para os
  textos do app.
- Os testes-guarda da Fase 1 e os 75 testes existentes devem continuar
  passando.

## 6. Limpeza e documentação

- Remover a chave sem uso `a11y.theme` dos dois catálogos da landing
  (`src/landing/i18n/pt-BR.json` e `en-US.json`).
- Conferir `docs/audit-fixtures.md` e `README.md`/`README.pt-BR.md` apenas onde
  a descrição de integridade/validação mudou; não reescrever documentação
  histórica.

## Critério de saída da Fase 2

- `npm test` 100% verde: 75 testes existentes + testes de `tests/audit.test.js`
  (defeitos corrigidos e guardas).
- `npm run build` ok.
- `npm run audit:fixtures` ok; no checklist manual:
  - `step-log-null.json` e `invalid-date.json` são recusados no import com
    mensagem traduzida;
  - `quote-key.html` não injeta `onmouseover` (sem alerta);
  - edição de `attemptLog[0].similarity` no storage é detectada como corrupção;
  - cofre com hash antigo (com `attemptLog` não vazio) continua abrindo.
- Sem dependências novas.
- Commits em `fix/audit-run` (um objetivo por commit):
  - `fix(storage): cover nested meta fields and migrate legacy integrity hash`
  - `fix(unlock): reject malformed imported history and guard rendering`
  - `fix(ui): escape quotes in escapeHtml`
  - `fix(boot): keep rendering when a vault integrity check fails`
  - `refactor(services): share vault phase validation with build and tests`
  - `chore(landing): remove unused a11y.theme catalog key`

## Riscos e rollback

- A mudança de hash invalida cofres v2 antigos se o fallback esquema-antigo não
  existir; o fallback e a regravação best-effort são parte do item 1 e têm
  teste próprio.
- Se a escrita do hash migrado falhar (quota/armazenamento bloqueado), o cofre
  continua acessível na sessão e tenta migrar de novo na próxima verificação.
- Rejeitar backups com histórico inválido pode recusar arquivos antigos
  adulterados; o usuário pode importar um backup válido ou criar outro cofre.
- Rollback simples por commit; não há migração de banco nem alteração de chaves
  do `localStorage`.
