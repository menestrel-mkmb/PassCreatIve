# Plano — Responsividade da LP e do vault

## Objetivo

Deixar a landing page e o app do vault amigáveis e responsivos em desktop,
tablet e mobile, nos idiomas pt-BR e en-US, corrigindo os gaps encontrados na
revisão do time **Review Frontend Implementation** e na auditoria do vault.
Inclui duas mudanças pequenas já acordadas:

- botão destacado **“Cofre” / “Vault”** no menu da LP, apontando para `/vault/`;
- logo do vault apontando para a landing page (`/`).

A entrega preserva o build em arquivo único, o app offline, o design system
Nord, os catálogos i18n e os testes existentes, sem novas dependências.

## Diagnóstico consolidado

### Landing page

- Base sólida: sem overflow horizontal de 300–1920 px nos dois idiomas.
- Header é o principal problema: chega a 267 px em 320 px, fica sticky com
  duas linhas entre ~901–1058 px em pt-BR, e o `scroll-margin-top: 96px` não
  acompanha a altura real.
- O botão “Vault” como 5º link comum quebra o header em todo desktop pt-BR e
  piora o mobile; dentro de `.site-nav`, as regras de link sobrescrevem o
  contraste e o padding do `.btn--primary`.
- Prints do tutorial não reservam dimensões (`width`/`height`) e ficam em três
  colunas pequenas no tablet; o hero declara altura 1073 mas o PNG tem 1085.
- CTAs quebram em duas linhas sem respiro vertical nos telefones; a senha final
  do exemplo quebra no meio em 320 px.
- Grades com `auto-fit` deixam cards órfãos (passos, como funciona, segurança,
  agenda, prints); o hero fica desalinhado no tablet.
- Texto a 200% estoura um card de passo e aumenta muito o header.

### Vault

- Lista, criação (10 fases), cofre bloqueado e alvos de toque ≥ 44 px estão
  bons em 320–1440 px.
- Cofre desbloqueado tem overflow horizontal em telas ≤ ~440 px: a tabela de
  histórico força `.panel-grid`/`.card` a 416 px porque os cards não têm
  `min-width: 0`; a tabela deve rolar dentro de `.table-wrapper`.
- Nome longo de cofre (até 60 caracteres) espreme a coluna central do
  `.vault-bar` (~71 px em 320 px) e faz a barra chegar a 312 px de altura.
- Modais grandes (ex.: importação com reset) são cortados em viewport baixo ou
  landscape porque o backdrop não rola e não há margem segura.
- Texto a 200% faz `.vault-card__actions` estourar a largura da lista em 390 px.
- Header do vault em 320 px já quebra os dois switches em duas linhas (175 px);
  com o logo-link de 44 px sobe para 187 px, compensável compactando o
  container em ≤ 340 px.

## Decisões

1. **Header da LP:** no mobile/tablet (< 1100 px) o header fica estático com
   marca + botão de menu acessível; o painel recolhível contém os links, o
   botão destacado “Cofre”/“Vault” e as ferramentas (idioma, tema, GitHub).
   Em desktop (≥ 1100 px) tudo fica em uma linha e só então o header é sticky.
   O toggle usa `aria-expanded`/`aria-controls`, fecha com Escape e ao acionar
   uma âncora.
2. **Botão Vault:** link real para `/vault/`, com classes próprias de botão
   (fora das regras `.site-nav__link`), contraste AA nos dois temas, alvo
   ≥ 44 px e rótulos localizados: `Cofre` (pt-BR) e `Vault` (en-US).
3. **Offsets de âncora:** `--landing-header-offset` é atualizado via JS com a
   altura real do header apenas quando sticky; `#conteudo` e `.section` usam a
   variável (zero no header estático).
4. **Prints e imagens:** dimensões reais no catálogo (`760×900`, `760×1079`,
   `760×1420`) aplicadas ao `<img>`; hero com `height="1085"`. Grade de prints
   com 3 colunas apenas em desktop, 2 no tablet e 1 no mobile.
5. **Grades:** breakpoints explícitos para `.step-grid`, `.card-grid`,
   `.schedule` e `.print-grid`, com o último item ocupando a linha quando
   necessário para evitar card órfão.
6. **Vault desbloqueado:** `min-width: 0` nos filhos de `.panel-grid` e
   `.table-wrapper { max-width: 100%; overflow-x: auto; }` para a tabela rolar
   por dentro, sem expandir a página.
7. **Barra do cofre:** em ≤ 520 px, título em linha própria com largura total
   (ações na linha de cima) para nomes longos não criarem uma coluna de ~71 px.
8. **Modais:** backdrop com rolagem vertical e margem segura; conteúdo que
   excede a altura rola em vez de ser cortado, inclusive em landscape.
9. **Logo do vault:** `.app-header__brand` vira um único `<a href="/">`
   envolvendo logo + título, com `min-height: 44px`, `text-decoration: none`,
   `color: inherit`, foco visível e nome acessível “PassCreatIve”. A navegação
   encerra a sessão desbloqueada em memória, como um recarregamento normal.
10. **Sem dependências novas, sem cores cruas, sem `box-shadow` novo;** o
    build em `dist/` continua sendo um HTML único por app.

## Objetivos e commits

1. **`docs(plans): add responsive UI plan`** — este documento.
2. **`feat(landing): redesign header and add localized vault CTA`** —
   estrutura do header com painel recolhível, regras responsivas, foco e
   fechamento por Escape, botão “Cofre”/“Vault” com contraste AA, chaves i18n e
   testes de marcação/estilo.
3. **`fix(landing): align scroll offsets and skip link with header`** —
   variável de offset do header, atualização em resize/ResizeObserver,
   `scroll-margin-top` de seções e `#conteudo`, testes.
4. **`fix(landing): stabilize prints, grids and responsive wrapping`** —
   dimensões dos prints e hero, grades explícitas, hero centralizado no tablet,
   CTAs em largura total com padding vertical, senha final sem quebra em ≤ 360 px,
   `overflow-wrap` nos cards e testes.
5. **`fix(vault): contain unlocked dashboard and 200% action rows`** —
   `min-width: 0` em `.panel-grid`, rolagem interna da tabela, `flex-wrap` nas
   ações do card; testes de CSS/HTML.
6. **`fix(vault): reflow vault bar, modals and narrow header`** —
   `.vault-bar` em duas linhas no mobile, modais com rolagem segura, compactação
   do header em ≤ 340 px; testes.
7. **`feat(vault): link brand logo to landing page`** — marca do header como
   link para `/`, alvo de 44 px, foco visível e testes.

## Critérios de aceitação

- `npm test` e `npm run build` passam.
- LP em 320, 360, 390, 768, 1024 e 1440 px, pt-BR e en-US:
  - sem overflow horizontal e sem cards órfãos evidentes;
  - header fechado compacto no mobile, menu acessível por teclado, Escape
    fecha e devolve o foco ao toggle;
  - botão “Cofre”/“Vault” visível no menu, contraste AA e alvo ≥ 44 px;
  - header sticky apenas em uma linha; âncoras e skip link param na posição
    correta;
  - prints reservam espaço (sem salto de layout) e ficam legíveis no tablet;
  - CTAs em duas linhas têm respiro e a senha final não quebra no meio em 320 px;
  - texto a 200% não cria overflow horizontal.
- Vault em 320, 360, 390, 768, 1024 e 1440 px, pt-BR e en-US:
  - lista, criação com 10 fases, cofre bloqueado, desbloqueado e modais sem
    overflow horizontal;
  - tabela de histórico rola internamente no mobile;
  - nome de cofre com 60 caracteres não infla a barra;
  - modais cabem/rolam em 568×320;
  - ações do card quebram em 200%;
  - logo leva para `/` com alvo ≥ 44 px e foco visível.
- Navegação LP → `/vault/` e vault → `/` funciona nos dois idiomas,
  preservando `app:locale` e `app:theme`.
