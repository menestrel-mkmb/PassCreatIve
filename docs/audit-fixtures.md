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

**Depois da correção (`refactor/error-modals`):**

- O import autentica o HMAC, vê dados recuperáveis e abre o modal “Backup com
  dados inconsistentes”.
- Em **Cancelar**, nada é gravado.
- Em **Importar e voltar para Step 0**, o cofre é recriado com as mesmas fases e
  senha (`Auditoria#2026`), Step 0, histórico vazio, novo `id`/`salt`/token e
  nome “Cofre Auditoria” (renomeável).

## 2. `invalid-date.json`

Backup selado válido com `meta.lastStepChangeDate = 'garbage'`.

**Antes da correção:**

1. Importe `invalid-date.json` com a senha `Auditoria#2026` (o import é aceito).
2. Abra o cofre e digite `Auditoria#2026` para desbloquear.
3. Resultado: o card “Próximo avanço” mostra uma data inválida
   (`Invalid Date`).

**Depois da correção:**

- Mesmo fluxo de reset do item 1: modal de confirmação, Step 0 limpo após
  confirmar, sem dados inválidos na tela.

## 3. `tampered-step-log.json`

Derivado de `step-log-null.json`: o último caractere do HMAC (hex) foi trocado
por outro hex diferente. O formato continua válido, mas o HMAC diverge.

**Depois da correção:**

- Import com `Auditoria#2026` → modal **Importação bloqueada** “Arquivo
  adulterado: a verificação de integridade falhou.”, sem oferta de reset e após
  uma única derivação PBKDF2 (só o vault). Nunca decripta `meta`/`fases`.

## 4. `oversized-kdf.json`

Header `v2:7fffff` (8.388.607 iterações), acima do teto de 2.000.000.

**Depois da correção:**

- Import → modal de formato inválido imediatamente, sem rodar PBKDF2.

## 5. `invalid-name.json`

Backup com HMAC válido e `meta.name` acima de 60 caracteres (o resto dos dados
está válido).

**Depois da correção:**

- Import normal (sem modal de reset) com nome automático “Cofre importado
  AAAA-MM-DD HH:MM”; o cofre pode ser renomeado depois pelo botão **Renomear**
  no card da lista.

## 6. `quote-key.html`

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

## 7. Integridade do `attemptLog` (manual via DevTools)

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
- Renomear um cofre nesse estado é bloqueado e não reescreve o hash.

## 8. Falhas internas e modais (manual)

- Injetar falha em `renderApp` (ex.: `app.sandbox.renderApp = () => { throw new Error('x') }`)
  e trocar o idioma → modal humano “A tela não pôde ser atualizada…”, sem
  `pageerror` não tratado.
- Injetar falha em `crypto.subtle.digest` e fazer uma tentativa errada → modal
  dizendo que nada foi salvo, sem marcar o cofre como corrompido e sem descontar
  a tentativa.
- Bloquear o `fetch` do catálogo i18n no boot → modal de erro com texto literal
  em pt-BR, não uma chave `errorModal.*`.
- Na landing, forçar falha no init/observação → aviso estático “Não foi possível
  carregar a página…” com botão Fechar.
