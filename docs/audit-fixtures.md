# Fixtures manuais da auditoria

Arquivos gerados (não versionados, ficam em `dist/audit-fixtures/`) para
reproduzir os defeitos encontrados na auditoria e confirmar as correções depois.
Dados e senha são fictícios.

## Gerar e servir

```bash
npm run audit:fixtures
python3 -m http.server 8080 -d dist
```

- App: `http://localhost:8080/vault/index.html`
- Ajuda de injeção: `http://localhost:8080/audit-fixtures/quote-key.html`

`npm run audit:fixtures` roda o build (que recria `dist/`) e em seguida o
gerador `scripts/make-audit-fixtures.js`. Senha fictícia dos backups:
`Auditoria#2026`. KDF com 100.000 iterações (mínimo aceito pelo app) para abrir
rápido.

## 1. `step-log-null.json`

Backup selado válido com `vault.stepLog = [null]`.

**Antes da correção (branch `tests/audit-check`):**

1. Em `/vault/index.html`, clique em **Importar (.json)** e selecione
   `dist/audit-fixtures/step-log-null.json`.
2. Digite a senha `Auditoria#2026`.
3. Abra o cofre importado e digite `Auditoria#2026` para desbloquear.
4. Resultado: o desbloqueio acontece, mas a renderização do histórico lança
   `TypeError: Cannot read properties of null (reading 'mode')`; aparece um
   toast de erro e a tabela de histórico não atualiza.

**Depois da correção (branch `fix/audit-run`):**

- O import é recusado com a mensagem traduzida
  “Backup com histórico inválido.” (pt-BR) / “Backup has an invalid history.”
  (en-US); nada é gravado.

## 2. `invalid-date.json`

Backup selado válido com `meta.lastStepChangeDate = 'garbage'`.

**Antes da correção:**

1. Importe `invalid-date.json` com a senha `Auditoria#2026` (o import é aceito).
2. Abra o cofre e digite `Auditoria#2026` para desbloquear.
3. Resultado: o card “Próximo avanço” mostra uma data inválida
   (`Invalid Date`).

**Depois da correção:**

- O import é recusado com “Backup com data inválida.” (pt-BR) /
  “Backup has an invalid date.” (en-US).

## 3. `quote-key.html`

Página auxiliar que grava a chave
`app:v:x" onmouseover="alert(1):meta` no `localStorage` da origem.

**Antes da correção:**

1. Abra `http://localhost:8080/audit-fixtures/quote-key.html`.
2. Clique em **Gravar chave maliciosa**.
3. Clique em **Abrir lista de cofres** (ou volte para `/vault/index.html`).
4. Passe o mouse sobre o card corrompido chamado “Cofre corrompido”/nome
   equivalente: o evento `alert(1)` dispara.
5. Para limpar, volte à página auxiliar e clique em **Limpar chave**.

**Depois da correção:**

- O `id` aparece escapado como `x&quot; onmouseover=&quot;alert(1)` dentro de
  `data-vault-id`; nenhum `alert` dispara.

## 4. Integridade do `attemptLog` (manual via DevTools)

**Antes da correção:**

1. Crie um cofre normal em `/vault/index.html` e faça uma tentativa errada no
   dashboard bloqueado (isso grava uma entrada em `meta.attemptLog`).
2. Abra o DevTools → Application → Local Storage → `app:v:<id>:meta`.
3. Copie o JSON, altere `attemptLog[0].success` (ou `similarity`) e salve o
   valor editado.
4. Recarregue a página: o cofre continua aparecendo como íntegro e abre, apesar
   da edição.

**Depois da correção:**

- O mesmo passo a passo marca o cofre como corrompido na lista (o hash cobre os
  campos dentro de cada entrada de `attemptLog`). Cofres antigos gravados antes
  da correção abrem normalmente uma vez e têm o hash migrado na verificação.
