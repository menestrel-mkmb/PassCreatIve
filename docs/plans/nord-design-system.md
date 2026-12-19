# Plano — Design system Nord no PassCreatIve (tokens + contraste)

## Objetivo

Convergir a UI do PassCreatIve com o design system Nord da landing: mesmos papéis
semânticos de cor, mesmas regras de contraste/estado, mesma base tipográfica,
raio, foco e movimento — **adaptados à densidade de um app** (container de 680px,
dark only, SPA offline, sem palcos/ilustrações/escala de marketing).

Fonte única de verdade: `src/css/variables.css`. Sem CSS de tema paralelo e sem
aliases legados (`--color-*` somem; não há consumidor externo).

## Decisões fechadas

1. **Tokens com os nomes da guideline** (`--bg`, `--surface`, `--surface-2`,
   `--border`, `--text`, `--text-2`, `--text-muted`, `--accent`, `--accent-2`,
   `--accent-deep`, `--limit`, `--ok`, `--danger`, washes, `--shadow`).
2. **Papéis de texto corrigidos:** hoje `--color-text-secondary` é `nord4`
   (comentado como `nord5`) e `--color-text-muted` é `nord3`. Passam a:
   `--text = nord6`, `--text-2 = nord5`, `--text-muted = nord4`, `--border = nord3`.
   `nord3` nunca é texto; `nord10` nunca é fundo com texto claro; `nord11` nunca
   é texto pequeno.
3. **Estados seguem um padrão único e medido:** superfície `--bg`, texto
   `--text`, cor de estado (`--tone`) apenas em ícone/borda + rótulo textual.
   Isso elimina os washes com texto de estado que falham AA e garante que cor
   nunca é o único sinal.
4. **Onde a guideline não passa AA na superfície `nord1` do app, adaptar e
   registrar** (tabela "Pares medidos"): hover do ghost troca o texto para
   `--text`; `--danger` só como traço sobre `--bg`, sempre com rótulo.
5. **Sem marca geométrica/favicon nesta entrega:** o SVG da landing não está
   neste repositório. Não inventar mark; o slot fica no header para depois.
6. **Fora de escopo:** tema claro, escala de marketing, palcos/atos/JS de
   landing, lógica de cofre/criptografia/storage, footer.

## Tokens finais (`src/css/variables.css`)

```css
:root {
  color-scheme: dark;

  /* Superfícies — Polar Night */
  --bg: #2e3440;            /* nord0: página, inputs, superfície de estados */
  --surface: #3b4252;       /* nord1: cards */
  --surface-2: #434c5e;     /* nord2: hover/estado (nunca texto accent aqui) */
  --overlay: rgba(46, 52, 64, 0.9); /* específico do app */

  /* Traços — nunca texto */
  --border: #4c566a;        /* nord3: cards, inputs, controles */
  --border-soft: rgba(76, 86, 106, 0.55); /* divisores internos, header */

  /* Texto — Snow Storm */
  --text: #eceff4;          /* nord6: títulos, valores, labels, texto de estado */
  --text-2: #e5e9f0;        /* nord5: corpo */
  --text-muted: #d8dee9;    /* nord4: legendas, metadados */

  /* Ação — Frost */
  --accent: #88c0d0;        /* nord8: link, foco, ativo, ghost, ícone info */
  --accent-2: #8fbcbb;      /* nord7: hover do CTA primário */
  --accent-deep: #5e81ac;   /* nord10: borda do ghost / selo ativo */
  --accent-wash: rgba(136, 192, 208, 0.10);

  /* Estados — Aurora */
  --limit: #ebcb8b;         /* nord13: limites, avisos, desistência */
  --limit-wash: rgba(235, 203, 139, 0.09);
  --ok: #a3be8c;            /* nord14: concluído/sucesso */
  --danger: #bf616a;        /* nord11: só ícone/borda sobre --bg */

  /* Elevação — só janela (modal); cards e toast são planos */
  --shadow: 0 28px 70px rgba(17, 20, 26, 0.34);

  /* Tipografia de sistema, sem fontes remotas */
  --font-sans: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;

  /* Forma e movimento */
  --radius-control: 0.5rem;   /* 8px: botões, inputs, chips de fase */
  --radius-panel: 0.625rem;   /* 10px: cards, toast */
  --radius-window: 0.875rem;  /* 14px: modal */
  --radius-pill: 999px;       /* badges, pills */
  --transition: 180ms ease;

  /* Layout do app (mantido) */
  --max-width: 680px;
}
```

### Mapa dos tokens atuais

| Atual | Novo | Observação |
|---|---|---|
| `--color-bg-primary` | `--bg` | nord0 |
| `--color-bg-card` | `--surface` | nord1 |
| `--color-bg-card-hover` | `--surface-2` | nord2; usar em hover de botão perigo |
| `--color-bg-input` | `--bg` | usar direto |
| `--color-bg-overlay` | `--overlay` | específico do app |
| `--color-text-primary` | `--text` | nord6 |
| `--color-text-secondary` | `--text-2` | corrige nord4 → nord5 (`#e5e9f0`) |
| `--color-text-muted` | `--text-muted` | corrige nord3 → nord4 (`#d8dee9`) |
| `--color-accent` | `--accent` | nord8 |
| `--color-accent-hover` | `--accent-2` | nord9 → nord7 (`#8fbcbb`) |
| (não existia) | `--accent-deep` | nord10; borda do ghost |
| `--color-success` | `--ok` | nord14 |
| `--color-success-bg` | remover | estados usam `--bg`; sem wash de sucesso |
| `--color-warning` | `--limit` | nord13 |
| `--color-warning-bg` | `--limit-wash` | alpha 0,09 |
| `--color-error` | `--danger` | nord11; nunca texto |
| `--color-error-bg` | remover | estados usam `--bg`; hover usa `--surface-2` |
| `--color-border` | `--border` | nord3 |
| (não existia) | `--border-soft` | header/divisores |
| `--color-border-focus` | remover | foco usa `--accent` via `:focus-visible` |
| `--radius-sm/md/lg` | `--radius-control/panel/window/pill` | 8/10/14/999px |
| `--shadow-card`, `--shadow-modal` | `--shadow` | só modal |
| `--transition-fast/normal` | `--transition` | `180ms ease` |
| `--header-height` | remover se não usado | não há uso atual |

### Pares medidos (WCAG, sobre `--bg` / `--surface` / `--surface-2`)

| Uso | `--bg` | `--surface` | `--surface-2` |
|---|---:|---:|---:|
| `--text` | 10,84 | 8,73 | 7,49 |
| `--text-2` | 10,26 | 8,26 | 7,09 |
| `--text-muted` | 9,25 | 7,45 | 6,39 |
| `--accent` | 6,24 | 5,03 | **4,31 ✗** (só em bg/surface) |
| `--accent-2` | 5,99 | 4,83 | **4,14 ✗** (só em bg/surface) |
| `--accent-deep` | 3,10 | 2,50 | 2,14 (só traço) |
| `--limit` | 8,00 | 6,44 | 5,52 |
| `--ok` | 6,13 | 4,94 | **4,23 ✗** (só em bg/surface) |
| `--danger` | 3,05 | 2,46 | 2,11 (só traço em `--bg`) |

Outros pares usados:

- Primário: `--bg` sobre `--accent` = **6,24**; hover `--bg` sobre `--accent-2` = **5,99**.
- Ghost hover em `--surface`: `--accent` sobre `--accent-wash` = **4,16 ✗**;
  por isso o texto vira `--text` no hover (**7,22**) — ou o wash só vale sobre `--bg`.
- Badge/toast de estado: `--text` sobre `--bg` = 10,84; `--danger` como borda/ícone
  sobre `--bg` = 3,05; `--ok` = 6,13; `--limit` = 8,00; `--accent` = 6,24.
- `--limit` sobre `--limit-wash` em `--surface` ≈ 5,2 (hover do botão de limite).
- `--danger` como borda/ícone em `--surface` = 2,46 (< 3:1): sempre acompanhado
  de rótulo em `--text`/ícone, nunca como único sinal.

## Padrões de componente (CSS)

### Badges, toasts e feedback

Padrão único com variável local `--tone`:

```css
.feedback-badge,
.toast {
  --tone: var(--accent);
  background: var(--bg);
  color: var(--text);
  border: 1px solid var(--tone);
  border-radius: var(--radius-pill);
}
.feedback-badge--success, .toast--success { --tone: var(--ok); }
.feedback-badge--warn, .toast--warning { --tone: var(--limit); }
.feedback-badge--fail, .toast--error { --tone: var(--danger); }
.feedback-badge .icon, .toast__icon { color: var(--tone); }
```

- Sem texto em `--ok`/`--limit`/`--danger`/`--accent` dentro de wash.
- Badges com texto ≥ `0.78rem` e sempre ícone + rótulo.
- Toast sem sombra (plano); modal é a única janela com `--shadow`.
- Header badge: "Bloqueado" é estado neutro (borda `--border`, texto `--text-2`,
  cadeado), não `--limit`; "Desbloqueado" usa `--ok` como tom. Reservar
  `--limit` para limites/atenção reais.
- Histórico: coluna Resultado mostra ícone **e** rótulo ("Sucesso"/"Falha"),
  não só o glifo colorido.

### Botões

- `.btn`: `min-height: 48px`, `font-weight: 700`, `--radius-control`,
  `transition` de background/border/color/opacity em `--transition`.
- `.btn--sm`: `min-height: 44px`; `.btn--block` mantém.
- Primário: fundo `--accent`, texto `--bg`, hover fundo/borda `--accent-2`.
- Ghost (`.btn--outline`): texto `--accent`, borda `--accent-deep`; hover borda
  `--accent`, fundo `--accent-wash`, **texto `--text`** (contraste em `--surface`).
- Perigo (`.btn--danger`): texto `--text`, borda `--danger`, fundo transparente;
  hover fundo `--surface-2` (sem texto `--danger`).
- Novo `.btn--limit` (substitui o inline do "Desistir e revelar fases"):
  texto/borda `--limit`, hover fundo `--limit-wash`.
- `.count-stepper__btn`: mínimo 44×44px, foco visível; hover borda `--accent`,
  `--accent-wash`, texto/ícone `--text`; remover `tabindex="-1"`.
- `summary` de fases: `min-height: 44px`, foco visível, hover/aberto em `--accent`
  sobre `--surface` (5,03) — sem wash atrás do texto accent.

### Inputs, selects e erros

- Input/select: fundo `--bg`, borda `--border`, texto `--text`,
  placeholder `--text-muted` com `opacity: 1`, `min-height: 44px`, fonte `1rem`
  (evita zoom do iOS), raio `--radius-control`.
- Remover `outline: none` de `.input:focus`/`.select:focus`. Foco global:
  `:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }`.
- Erro de campo: borda `--danger` (sobre o fundo `--bg` do input = 3,05) + mensagem
  em `--text` (não `--danger`) + ícone `--danger`; sem `box-shadow` de wash.
- `.destroy-input--error`: borda `--danger`; o shake só roda fora de reduced motion.

### Fases bloqueadas, progresso e alinhamento

- `.phase-card--locked`: remover `opacity: 0.4` e `filter: blur(3px)`; usar fundo
  `--bg`, borda tracejada `--border-soft`, texto `--text-muted` e ícone de cadeado
  + "Bloqueada"/"Indisponível" legíveis.
- `.step-progress__dot--current`: remover `box-shadow` glow. Estados: `--ok`
  concluído, `--accent` atual, `--border` restante; acompanhados do texto
  "Step X de 7" (e `role="progressbar"`/`aria-valuenow`/`aria-valuetext` no
  container, dots `aria-hidden`).
- `.card__header`: alinhar à esquerda (`justify-content: space-between`),
  sem centralização decorativa.
- Header: borda inferior `--border-soft`; divisores internos/`hr`/linhas de
  tabela com `--border-soft`; borda de cards/inputs/controles com `--border`.
- Sem glow extra no spinner; modal com `--radius-window`, `--shadow`, animação
  180ms; toast sem sombra; pills/badges `--radius-pill`; cards `--radius-panel`.

### Tipografia, tema e metadados

- `body` em `--text-2`; títulos, labels, valores de fase, inputs e tabelas em
  `--text`. Headings com peso 700 (h1 da marca 750) e `color: var(--text)`.
- Remover `text-transform: uppercase` e `letter-spacing` decorativo de
  `.phase-card__index` e `.table th`; `.phase-card__index` vira rótulo mono
  `0.78rem` em `--text-muted`.
- Piso de legenda/metadado: `0.78rem` (subir `.62/.7/.75rem` informativos:
  badge do header, metadados de cofre, fases, tabela, dica de fases etc.).
- Títulos e botões em sentence case ("Meus cofres", "Novo cofre", "Criar novo
  cofre", "Criar cofre", "Fases visíveis", "Tentar fase", "Progresso do
  calendário", "Ações avançadas", "Excluir cofre", "Exportar cofre (.json)",
  "Importar cofre", "Destruir cofre", "Deletar cofre" etc.). Manter "Step" como
  termo de domínio do app.
- `index.html`: `<meta name="color-scheme" content="dark">`,
  `<meta name="theme-color" content="#2E3440">`, `<meta name="description" ...>`
  verdadeiro e curto. Sem favicon/marca nesta entrega.
- `prefers-reduced-motion: reduce` no fim de `responsive.css`:
  `--transition: 0ms`, `animation: none; transition: none` global, spinner parado
  (texto do overlay continua informando), sem `behavior: 'smooth'` no JS.

### Semântica, teclado e anúncios

- `h1` único no header (marca), `<main id="conteudo">` envolvendo as seções
  (wrapper `.app-main` com flex/gap) e skip link "Pular para o conteúdo".
  Header em `body`/fora do `main`; `.app-container` mantém o alinhamento.
  Dashboard ganha título de tela acessível (`h2` visualmente oculto ou primeiro
  card promovido) para não saltar de h1 para h3.
- Importar: `<label class="btn">` + input escondido → `<button type="button"
  id="btn-import-list" class="btn btn--outline">Importar (.json)</button>` +
  input `hidden`; handler novo em `ui-events.js` chama `input.click()`. Manter
  listener de `change`.
- Labels reais: `ui-render.js` gera `<label class="phase-input-row__number"
  for="setup-phase-${i}">` (inclusive confirmação); `#attempt-input` recebe
  `<label class="u-visually-hidden" for="attempt-input">`; utilitário
  `.u-visually-hidden` em `reset.css`.
- `#toast-container`, `#attempt-feedback` e `#loading-overlay` com
  `role="status" aria-live="polite"`; spinner com `aria-hidden="true"`; texto
  do loading vira "Processando…" (hoje diz "Verificando senha…" também ao
  criar/importar). Ícones sempre `aria-hidden="true" focusable="false"`.
- Sprite SVG inline no início do `<body>` (some no build single-file): símbolos
  `i-check`, `i-x`, `i-alert`, `i-info`, `i-lock`, `i-unlock`, viewBox 24,
  traço 1.8, `currentColor`. Helper `iconSvg(name)` em `ui-core.js`; substituir
  Phosphor `viewBox 256/fill white`, emojis `✓ ✗ ⚠️ ✅` em `ui-core.js`,
  `ui-render.js` e `ui-events.js`. CSS `.icon { width: 1.125rem; height: 1.125rem; flex: none; }`.

## Arquivos e tarefas

### Fase 1 — Tokens, tema e base

1. `src/css/variables.css`: reescrever com o bloco final; remover tokens antigos.
2. `src/css/reset.css`: `body` em `--text-2`; headings `--text`/700; adicionar
   `.u-visually-hidden`, `.skip-link`, `.icon-sprite`, `.icon`; manter reset.
3. Todos os CSS e pontos inline que referenciam tokens antigos: migrar nomes
   (`--color-*` → semânticos); nenhum alias.
4. `src/index.html`: head (metas), skip link, `<h1>`, `<main id="conteudo">`.
   Remover cores/estados inline com `var(--color-*)`; converter em classes:
   contagem de fases, dica de tentativa, `surrender-area`, contador de
   tentativas, status do passo, próximo avanço, `hr`, botão de desistir
   (`.btn--limit`).
5. `src/js/ui-render.js`: trocar `style.color` por classes
   (`.text-ok` / `.text-accent`); classes de estado dos dots.

### Fase 2 — Componentes, contraste e acessibilidade

Arquivos: `src/css/layout.css`, `src/css/components.css`, `src/css/toast.css`,
`src/css/modal.css`, `src/css/responsive.css`, `src/index.html`,
`src/js/ui-core.js`, `src/js/ui-render.js`, `src/js/ui-events.js`.

- Aplicar os padrões das seções anteriores: botões, badges/toasts/feedback,
  inputs/erros, fases bloqueadas, progresso, header/cards, tipografia/raios/
  sombra/transições.
- Remover glows (dot atual, spinner, "extra flair"), uppercase, blur/opacity
  das fases, sombra dos cards/toast, hover `nord9` do primário.
- Foco global `:focus-visible`; alvos 44/48px; summary/stepper; import button;
  labels geradas; remover `tabindex="-1"` do stepper.
- `ui-core.js`: novo `iconSvg`, `showToast` com sprite e spans de texto
  escapado, header badge com tom neutro/ok + ícone, `updateHeaderBadge`.
- `ui-render.js`: labels, ícone de cadeado nas fases bloqueadas, histórico com
  rótulo textual, progressbar ARIA, sem emojis.
- `ui-events.js`: remover `behavior: 'smooth'` (usar `scrollIntoView({ block:
  'center' })`), feedback com `iconSvg`, mensagens de erro com ícone, handler do
  botão de importar, loading copy.
- `ui-modals.js`: preservar focus trap/Escape/restauração (já ok); só ajustar se
  algum markup/ID mudar.

### Fase 3 — Guardrails e verificação

1. Criar `tests/design-system.test.js` (node:test, lê `src/`):
   - tokens obrigatórios presentes com os hex corretos; nenhum `--color-*`
     legado; nenhum hex/rgba de cor fora de `variables.css` (exceto
     `transparent`/`currentColor` e meta theme-color);
   - cálculo de contraste dos pares obrigatórios (`text`, `text-2`,
     `text-muted` em bg/surface/surface-2; `accent`/`limit`/`ok` em bg/surface;
     primário e hover; `danger` em bg ≥ 3:1 para traço) — falha se token mudar
     sem remedir;
   - regras: `color-scheme: dark`, stacks de sistema, `:focus-visible` 3px,
     nenhum `outline: none/0`, `text-transform: uppercase` ausente,
     `prefers-reduced-motion` presente, loading/badge sem glow;
   - HTML: `lang="pt-BR"`, um `<h1>`, `<main`, skip link, import é `<button>`,
     labels geradas, live regions, sem URLs `http(s)` de recurso.
2. Ajustar `tests/ui.test.js` só se o markup gerado mudar o que ele afirma
   (textos "Integridade comprometida", ações e escape devem permanecer).
3. Rodar `npm test` e `npm run build` (conferir `dist/index.html` standalone;
   não é versionado).
4. Checagem manual: 320/375/390/768/1024/1280/1440px, zoom 200%, teclado
   (lista → criar → importar → modais → tentativa → desbloquear → exportar →
   excluir), `prefers-reduced-motion` ligado, leitor de tela anunciando toasts,
   feedback e loading.

## Critérios de aceite

- [ ] Zero `--color-*`; tokens semânticos só em `variables.css`; nenhum hex de
      cor em outros CSS/HTML/JS (fora meta theme-color).
- [ ] Texto normal ≥ 4,5:1 nos pares usados; `--danger` nunca texto; nenhum
      texto de estado em wash; `--nord8`/`--ok` não usados como texto em
      `--surface-2`.
- [ ] `color-scheme: dark`, theme-color/description no `<head>`.
- [ ] Foco visível 3px/3px em todo interativo; nenhum `outline: none`.
- [ ] Alvos: primário 48px, demais botões/ícones/summary/stepper ≥44px.
- [ ] Importar, stepper e todos os campos operáveis por teclado e com nome
      acessível; um `<h1>`, landmark `main`, skip link.
- [ ] Toasts, feedback e loading em `role="status"`; ícones decorativos
      `aria-hidden`; histórico com rótulo textual.
- [ ] `prefers-reduced-motion` desliga transições/animações/spinner; sem smooth
      scroll no JS.
- [ ] Sentence case; uppercase/blur/glows removidos; raios 8/10/14/999;
      sombra só no modal; body em `--text-2`.
- [ ] `npm test` verde (inclui `design-system.test.js`), `npm run build` ok.

## Riscos e rollback

- **Mudança visual perceptível:** badges/toasts passam a ser escuros (`--bg`)
  com borda/ícone de estado; fases bloqueadas deixam de ser "apagadas" e ficam
  legíveis; botões crescem (48/44px) e podem quebrar linha em 320–390px — testar
  esses viewports antes de fechar.
- **Ghost hover:** troca de texto `--accent` → `--text` diverge da landing, mas
  é necessária para AA em `--surface`; documentar no comentário do componente.
- **Sem mudança de dados:** apenas CSS/HTML/JS de UI e testes; storage, crypto,
  backup e fluxos de unlock não são tocados. Rollback é reverter estes arquivos
  e regenerar `dist/` (build).
