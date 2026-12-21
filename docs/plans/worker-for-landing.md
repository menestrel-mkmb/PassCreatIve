# Plano — Build para landing na raiz e app em `/vault` (Cloudflare Pages)

## Objetivo

Ajustar o pipeline de build para publicar a landing page na raiz do site e o
app PassCreatIve em `/vault/`, deixando o `dist/` pronto para deploy estático
no Cloudflare Pages com `npm run build` e saída em `dist`. O código-fonte não
muda de lugar (`src/` continua o app; `src/landing/` continua a landing).

## Decisões fechadas

1. **Árvore final do `dist/`:**

   ```
   dist/
     index.html                  # landing
     assets/
       pt-BR/*.png
       en-US/*.png
     vault/
       index.html                # app
       demo.html                 # demo
   ```

2. **Limpeza do `dist/`:** o `scripts/build.js` remove `dist/` no início do
   build (checando `fs.existsSync`) usando `fs.rmSync(..., { recursive: true,
   force: true })`, sem dependência `rimraf`. O `buildLanding()` não limpa o
   `outDir`, pois escreve na raiz de `dist/` e também é usado com diretório
   temporário nos testes.
3. **Escrita do app:** `scripts/build.js` grava o app em `dist/vault/index.html`
   e a demo em `dist/vault/demo.html`; logs e comentários atualizados.
4. **Escrita da landing:** `scripts/build-landing.js` muda o destino padrão de
   `dist/landing` para `dist` (gera `dist/index.html` + `dist/assets/<locale>/`).
   A landing não precisa de mudanças: o CTA já aponta para `/vault/` e as
   imagens são relativas (`assets/<locale>/...`).
5. **Um comando:** `npm run build` (`node scripts/build.js`) continua sendo o
   único comando e passa a gerar os dois artefatos + demo.
6. **Cloudflare Pages (documentado, sem config no repo):** Git integration;
   Framework preset `None`; Build command `npm run build`; Build output
   directory `dist`; Root directory padrão; Production branch `main`;
   Custom domain `passcreative.lertsn.im` (ou `*.pages.dev`). Node padrão do
   build image v3 (22.x) já atende (o build usa só APIs nativas, Node 18+).
7. **Roteamento:** `/vault/index.html` é servido em `/vault/` pelo Pages; sem
   `404.html` o Pages faz fallback de rotas inexistentes para `index.html`
   (landing) com status 200. Um 404 próprio fica fora de escopo por ora.
8. **Dados existentes:** mesma origem (`passcreative.lertsn.im`) mantém os
   cofres `app:v:*` no `localStorage`; landing e app compartilham
   `app:locale`/`app:theme`. Testar em `passcreative.pages.dev` é outra origem.
9. **Fora de escopo:** `404.html`, `_redirects`, Functions, `wrangler`, mudar
   o layout de `src/`, alterar exemplos/prints da demo, criar projeto no
   dashboard da Cloudflare.

## Objetivos e commits

1. **`docs: add landing and vault deployment plan`** — este documento.
2. **`feat(build): clean dist and emit landing at root with app under vault`** —
   `scripts/build.js` (limpeza do `dist/`, app/demo em `dist/vault/`) e
   `scripts/build-landing.js` (destino padrão `dist`, logs/comentários).
3. **`test(build): cover clean output layout and vault paths`** —
   `tests/build.test.js`: roda `node scripts/build.js`, verifica a árvore
   final, que resíduos antigos em `dist/` foram removidos e que cada HTML é
   o artefato esperado (landing na raiz, app e demo em `vault/`).
4. **`docs: update build outputs and Cloudflare Pages deployment`** —
   `README.md`, `README.pt-BR.md`, `docs/demo.md` e
   `docs/plans/landing-page.md` com os novos caminhos e a configuração de
   deploy.

## Critérios de aceitação

- `npm run build` gera exatamente `dist/index.html`, `dist/assets/<locale>/*.png`,
  `dist/vault/index.html` e `dist/vault/demo.html`, sem `dist/landing/` nem
  `dist/demo.html` na raiz.
- Resíduos de builds anteriores em `dist/` são removidos antes da geração.
- `dist/index.html` é a landing (contém o hero) e `dist/vault/index.html` é o
  app (contém a tela de cofres); `dist/vault/demo.html` tem o template da demo.
- `npm test` passa, incluindo o novo teste de layout; o teste de build da
  landing em diretório temporário continua passando.
- Documentação não aponta mais `dist/landing/index.html` nem `dist/demo.html`
  como saídas atuais, e descreve os campos do Cloudflare Pages.

## Riscos e rollback

- O caminho público muda: o app sai da raiz e passa a `/vault/`; bookmarks
  antigos da raiz abrem a landing (o CTA leva ao app). Na mesma origem, os
  dados do `localStorage` continuam disponíveis; em outro domínio/origem,
  apenas via backup exportado.
- A limpeza do `dist/` é irreversível localmente, mas `dist/` é ignorado pelo
  git e sempre pode ser regerado por `npm run build`.
- Cada commit é reversível isoladamente; o rollback do layout é reverter os
  dois scripts de build e os docs.
