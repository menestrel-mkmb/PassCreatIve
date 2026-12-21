# Plano — Testes e reprodutores manuais da auditoria (Fase 1)

> Branch: `tests/audit-check`. Esta fase **não** altera código de produção. Ela
> adiciona testes que documentam os defeitos apontados na auditoria
> (`docs/plans/audit-fix.md` corrige os mesmos casos) e gera arquivos para
> reprodução manual.

## Objetivo

Deixar visível, reproduzível e verificável cada pendência da auditoria antes de
corrigir:

1. Testes automatizados que falham pelo motivo exato do defeito (vermelhos).
2. Testes-guarda que já passam hoje e protegem regras existentes contra
   regressão durante a Fase 2.
3. Um gerador de fixtures manuais em `dist/audit-fixtures/` (ignorado pelo git)
   com backups selados inválidos e uma página auxiliar de injeção de atributo.
4. Um roteiro manual versionado em `docs/audit-fixtures.md`.

## Decisões

- Testes novos ficam agrupados em `tests/audit.test.js`, usando o harness VM
  existente (`tests/helpers.js`) e os módulos reais de `src/js`.
- Entre esta fase e a Fase 2 o `npm test` fica vermelho de propósito nos testes
  de defeito; os testes-guarda passam.
- Fixtures ficam em `dist/audit-fixtures/` porque `dist/` é ignorado pelo git e
  recriado pelo build. O script reutiliza os módulos reais (`crypto.js`,
  `services-unlock.js`/`exportBackup`) em VM, sem duplicar a criptografia nem o
  layout do backup.
- Senha fictícia dos backups: `Auditoria#2026`. KDF com 100.000 iterações
  (mínimo aceito pelo app) para abrir rápido no teste manual.
- Não há dependências novas.

## 1. Testes de defeito (devem falhar hoje)

Em `tests/audit.test.js`:

- **Integridade ignora `attemptLog` aninhado** (`src/js/storage.js`):
  `saveMeta` com uma entrada em `attemptLog`, alteração de
  `attemptLog[0].success` no storage e `verifyVaultIntegrity()` deve retornar
  `false`. Hoje retorna `true`.
- **Migração do esquema antigo de hash** (`src/js/storage.js`): cofre salvo com
  o hash no formato antigo continua válido (`true`), mas a verificação deve
  regravar o hash no esquema novo; depois disso, editar um campo aninhado deve
  falhar. Hoje o hash não é regravado.
- **Falha de escrita na adoção do hash legado** (`src/js/storage.js`): com
  metadados legados sem `integrity` e `localStorage.setItem` lançando erro,
  `verifyVaultIntegrity()` deve resolver `true` (adoção best-effort), não
  rejeitar.
- **Boot interrompido por um cofre** (`src/js/ui-core.js`): em
  `refreshVaultIntegrity()`, se a verificação de um cofre rejeitar, o cofre fica
  com status `false` e os demais continuam sendo verificados. Hoje a promise
  rejeita e aborta a lista.
- **`openVault` com verificação com erro** (`src/js/ui-events.js`): deve tratar
  o erro como falha de integridade (toast traduzido, permanecer na lista), não
  rejeitar.
- **Importação aceita histórico inválido** (`src/js/services-unlock.js`):
  `validateImportedData` deve rejeitar `stepLog: [null]`, `attemptLog: [null]`,
  `lastStepChangeDate: 'garbage'`, `lastAttemptDate` inválido e
  `consecutiveFailures` não inteiro. Hoje aceita.
- **Histórico quebrado derruba a tela** (`src/js/ui-render.js`):
  `renderHistory()` com `stepLog: [null]` deve ignorar a entrada e mostrar o
  estado vazio, sem lançar `TypeError`.
- **Aspas em `escapeHtml`** (`src/js/ui-core.js`): `escapeHtml('a"b\'c')` deve
  produzir `a&quot;b&#39;c`. O stub de DOM do teste imita o navegador (não
  escapa aspas em texto), então hoje retorna aspas cruas.
- **Injeção em atributo na lista de cofres** (`src/js/ui-render.js`): uma chave
  `app:v:x" onmouseover="alert(1):meta` não pode gerar o atributo
  `onmouseover` no card renderizado.

## 2. Testes-guarda (devem passar hoje e continuar verdes)

- `createVault` rejeita cada regra de criação com o código e o `phaseIndex`
  esperados: `phaseCountRange`, `finalEmpty`, `phaseEmpty`,
  `phaseContainsFinal`, `phaseTooSimilar`, `lastIntermediateSimilarity`.
- Todos os cofres de `src/demo/fixtures.js` e o exemplo de tutorial dos dois
  catálogos da landing (`src/landing/i18n/*.json`) são aceitos pela validação
  real do app (`createVault` em VM), sem limiares hardcoded no teste.
- Duas falhas em dias consecutivos aplicam a penalidade uma vez
  (`currentStep - 1`, zera `consecutiveFailures`, `lastStepChangeDate = hoje`).
- A 10ª tentativa falha esgota o pool: revela `N - 2`, aplica penalidade,
  registra `mode: 'surrender'` e deixa `getRemainingAttempts().remaining === 0`.
- Rendição voluntária (`revealIntermediatePhases`): revela `N - 2`, aplica
  penalidade, salva o log `surrender` e esgota o pool.

## 3. Gerador de fixtures manuais

Arquivos:

- `scripts/make-audit-fixtures.js`
- `package.json`: script `"audit:fixtures": "node scripts/build.js && node scripts/make-audit-fixtures.js"`
- `docs/audit-fixtures.md`

O script monta cofres com a criptografia real dos módulos do app, chama o
`exportBackup()` real em VM e grava em `dist/audit-fixtures/`:

- `step-log-null.json` — backup selado válido com `vault.stepLog = [null]`.
- `invalid-date.json` — backup selado válido com
  `meta.lastStepChangeDate = 'garbage'`.
- `quote-key.html` — página auxiliar que grava
  `app:v:x" onmouseover="alert(1):meta` no `localStorage`, com botão de limpeza
  e link para `../vault/index.html`.

O `docs/audit-fixtures.md` explica como gerar (`npm run audit:fixtures`), servir
`dist/` por HTTP e o resultado esperado antes/depois da Fase 2, incluindo o
teste manual da integridade (criar cofre, errar uma tentativa, editar
`attemptLog[0].similarity` no DevTools e recarregar).

## Critério de saída da Fase 1

- `node --test tests/audit.test.js`: falham apenas os testes de defeito
  listados na seção 1; todos os guardas da seção 2 passam.
- `npm run audit:fixtures` gera os três arquivos em `dist/audit-fixtures/`.
- `npm run build` continua verde e os 75 testes pré-existentes continuam
  passando.
- Nenhum arquivo de produção em `src/` ou `scripts/build*.js` alterado.
- Commits na branch `tests/audit-check`:
  - `test(audit): add failing regressions for audit findings`
  - `test(audit): generate manual audit fixtures`
