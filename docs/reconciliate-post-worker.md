# Reconciliação pós-worker — título do cofre e páginas afetadas

> Documento de acompanhamento após a entrada de:
>
> - **Worker landing + app** (`feat/worker-landing-app`, PR #14, merge `32e0fc6`): landing em `dist/index.html`, app em `dist/vault/index.html`, demo em `dist/vault/demo.html` e `dist/` limpo a cada build.
> - **Título do cofre** (`fix/vault-title-wrap`, PR #15, merge `0797e5e`; commits `fb79eaf` e `9b29eba`): nome do cofre saiu do header e ganhou barra própria abaixo dele.

Escopo: mapear o que já está reconciliado e o que ainda pode divergir entre
código, build, landing, demo, screenshots e documentação. Este documento não
altera código nem imagens.

## Contrato visual atual (fonte da verdade)

- **Header** (`src/index.html` → `.app-header`):
  - marca (logo + `PassCreatIve`) à esquerda;
  - seletores de idioma e tema à direita;
  - **não** contém mais botão de voltar, nome do cofre, badge de estado nem rebloquear.
- **Barra do cofre** (`<main id="conteudo">` → `#vault-bar`, antes das seções):
  - **Dashboard**: `← Cofres` à esquerda, nome do cofre centralizado
    (`h2#dashboard-title` / `.vault-bar__title`, `1.25rem`, mesma escala da
    marca), badge `Bloqueado`/`Desbloqueado` e botão `Bloquear` à direita;
  - **Setup**: aparece apenas o botão `← Cofres`; título e estado ficam ocultos/vazios;
  - **Lista**: a barra inteira fica oculta (`hidden`).
- **Referências de implementação:** `src/index.html`, `src/css/layout.css`,
  `src/css/responsive.css`, `src/js/ui-render.js`.
- **Regressão automatizada:** `tests/design-system.test.js` cobre posição da
  barra, título como `h2`, grid centralizado e ausência dos controles no header.

## Páginas do produto

| Página / artefato | Origem | Estado | Divergência ou ação |
| --- | --- | --- | --- |
| App — lista de cofres | `src/index.html` → `dist/vault/index.html` | Reconciliado | Header só com marca + seletores; `#vault-bar` oculta. Sem ação de código. |
| App — setup | idem | Reconciliado | `← Cofres` agora fica na barra acima do card, não no header; formulário inalterado. |
| App — dashboard bloqueado/desbloqueado | idem | Reconciliado | Nome do cofre em `h2` centralizado na barra; estado e `Bloquear` à direita; “Fases visíveis” abaixo. |
| Demo | `src/demo/*` + mesmo app → `dist/vault/demo.html` | Reconciliado em código | Herda automaticamente o app atual. Prints e descrições em `docs/` ainda são antigos (ver abaixo). |
| Landing page | `src/landing/*` → `dist/index.html` + `dist/assets/<locale>/*.png` | Parcialmente reconciliado | Estrutura, CTA `/vault/` e caminhos de build já estão corretos. As imagens de hero/tutorial são copiadas de `docs/<locale>/Blocked.png`, `Blocked2.png` e `Unblocked.png`, que ainda mostram o header antigo. Recapturar os prints e rodar `npm run build`. |

## Screenshots e documentação a reconciliar

### `docs/pt-BR/*.png` e `docs/en-US/*.png`

As 5 imagens de cada locale foram capturadas antes da correção do título e de
ajustes visuais do header (o print de lista claro, por exemplo, está sem o
logo da marca e com ordem/ícones antigos do seletor de tema). Todas precisam
ser recapturadas da demo (`dist/vault/demo.html`, com `?reset=1` quando
necessário):

- `Creation.png` — mostra `← Cofres` no header; hoje o botão fica na barra do cofre acima do card.
- `Blocked.png` e `Blocked2.png` — mostram o título do cofre cortado (`V…`) ao lado de `PassCreatIve` e `← Cofres`/`Bloqueado` no header.
- `Unblocked.png` — mesmo problema de header, além de `Desbloqueado`/`Bloquear`.
- `Light.png` — lista no tema claro; recapturar para refletir o header atual (logo + marca + seletores).

Depois de recapturar, `npm run build` propaga `Blocked*` e `Unblocked` para
`dist/assets/<locale>/`, reconciliando também a landing page.

### `README.md` e `README.pt-BR.md`

- Caminhos de build, demo e deploy já foram atualizados pelo worker (PR #14).
- **Seção 8 (UI) — desatualizada pela correção do título:**
  - fala em botão “Lock/Bloquear” *no header*; hoje ele fica na barra do cofre,
    junto do estado;
  - diz que “o header mostra o nome do cofre ativo e o botão `← Cofres/Vaults`”;
    hoje o header tem só marca + idioma/tema, e a barra abaixo do header mostra
    `← Cofres`, o nome do cofre e o estado/rebloquear.
- As imagens embutidas apontam para `docs/<locale>/*.png`; serão atualizadas
  automaticamente ao recapturar os arquivos com os mesmos nomes.

### `docs/demo.md`

- Caminhos da demo já estão corretos (`dist/vault/demo.html`).
- A lista “Imagens do README” descreve prints do header/estado antigos; atualizar
  as descrições ou registrar que as imagens foram recapturadas com a nova barra
  do cofre.

### `codebase_index.md`

- Ainda diz que `scripts/build.js` agrupa tudo em `dist/index.html` e
  `dist/demo.html`. Estado atual: `dist/index.html` é a landing,
  `dist/vault/index.html` é o app e `dist/vault/demo.html` é a demo.
- Não menciona `src/landing/` nem `scripts/build-landing.js`; reconciliar se o
  mapa do projeto continuar sendo referência ativa.

### Planos históricos (`docs/plans/`)

Não são contrato de código; atualizar só se virarem referência ativa.

- `i18n-app.md`: ainda cita o app como `dist/index.html` (hoje é `dist/vault/index.html`).
- `nord-design-system.md`: descreve `.app-header__actions` e badge no header;
  hoje os controles vivem em `.vault-bar`. Obs.: a classe CSS
  `.app-header__badge` continua sendo reutilizada dentro da barra (cosmético,
  sem impacto funcional).
- `multi-pass-wrapper.md`: menciona `“← Cofres”` e impacto no “header”; o
  comportamento não mudou, apenas a posição visual.
- `landing-page.md` e `worker-for-landing.md`: caminhos e deploy já coerentes
  com o worker; sem pendência encontrada.

## Itens residuais de baixo impacto

- `dashboard.activeVaultTitle` (“Cofre ativo”/“Active vault”) permanece nos
  catálogos `src/i18n/*.json`, mas não é mais usado no DOM estático — o título
  visível agora é o nome do cofre. Pode ser removido em limpeza futura.
- `tests/design-system.test.js` ainda referencia `.app-header__badge`; válido
  enquanto a classe for mantida no markup da barra.

## Checklist de reconciliação

- [ ] Recapturar os 5 prints em `docs/pt-BR/` e os 5 em `docs/en-US/` a partir de `dist/vault/demo.html`.
- [ ] Rodar `npm run build` para atualizar `dist/index.html` e `dist/assets/` (saída ignorada pelo git, mas usada no deploy).
- [ ] Atualizar a seção 8 de `README.md` e `README.pt-BR.md` para header × barra do cofre.
- [ ] Atualizar `docs/demo.md` (descrição dos prints) e `codebase_index.md` (saídas do build e landing).
- [ ] Opcional: atualizar referências históricas em `docs/plans/i18n-app.md` e `docs/plans/nord-design-system.md`.
