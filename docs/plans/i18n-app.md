# Plano — i18n do PassCreatIve (pt-BR + en-US)

## Objetivo

Tornar toda a interface do PassCreatIve traduzível por arquivos JSON
declarativos, com resolução de idioma pelo navegador/URL/preferência salva e
troca ao vivo pelo cabeçalho. A entrega cobre pt-BR (idioma-fonte) e en-US
(100% traduzido), formatação de datas/números via `Intl`, plurais e gênero,
e preserva o app offline em arquivo único (`dist/vault/index.html`), sem novas
dependências.

## Decisões fechadas

1. **Locales:** `pt-BR` e `en-US`. Dicionários em
   `src/i18n/pt-BR.json` e `src/i18n/en-US.json`, chaves em inglês, objetos
   aninhados por área (`common`, `meta`, `a11y`, `theme`, `loading`, `modal`,
   `passwordModal`, `deleteRecommendModal`, `destroyModal`, `header`,
   `vaultList`, `setup`, `dashboard`, `phases`, `progress`, `history`,
   `attempt`, `surrenderArea`, `toasts`, `modals`, `errors`, `export`).
2. **Configuração declarativa:** `src/i18n/config.json` com
   `{ "defaultLocale": "pt-BR", "locales": ["pt-BR", "en-US"] }`. O
   `defaultLocale` controla os três fallbacks: navegador sem match, `?lang=`
   inválido e chave ausente (`locale pedido → defaultLocale`). Quando a
   revisão do en-US terminar, basta trocar `defaultLocale` para `"en-US"`.
3. **Resolução:** `?lang=` (apenas `pt-BR`/`en-US`, case-insensitive) >
   `localStorage['app:locale']` (`system | pt-BR | en-US`) > navegador
   (`pt*` → pt-BR, `en*` → en-US) > `defaultLocale`. `?lang=` vale só para o
   carregamento e não é persistido; valor inválido cai direto no
   `defaultLocale`. `system` ou valor salvo inválido seguem o navegador.
4. **Seletor:** no cabeçalho, ao lado do controle de tema, grupo segmentado
   de radios no mesmo padrão visual do theme switch: globo SVG = Automático,
   bandeiras SVG inline do Brasil e dos EUA, com `title` e texto
   `u-visually-hidden` ("Automático", "Português (Brasil)", "English (US)").
   Troca ao vivo sem reload, preservando cofre ativo e sessão desbloqueada.
5. **Mensagens:** `t(chave, params)` com placeholders `{nome}`, plural por
   objeto aninhado (`one`/`other`) selecionado com `Intl.PluralRules`, e
   variantes de gênero (`male`/`female`) quando houver `params.gender`.
   Datas com `Intl.DateTimeFormat(locale)`, percentuais/números com
   `Intl.NumberFormat(locale)`.
6. **Carregamento:** `scripts/build.js` lê `config.json` e os dicionários e
   embute `I18N_CONFIG`/`I18N_MESSAGES` no `dist/vault/index.html` antes dos scripts
   do app. Em desenvolvimento a partir de `src/`, `i18n.js` carrega via
   `fetch('i18n/...')` (requer HTTP local). O harness de teste injeta os JSONs
   lidos do disco e carrega `i18n.js` automaticamente.
7. **HTML estático:** os textos atuais em pt-BR permanecem no `src/index.html`
   como fallback inicial, anotados com `data-i18n` e
   `data-i18n-attr="attr:chave;attr2:chave2"`. `applyTranslations()` aplica o
   locale resolvido no boot e a cada troca, inclusive `<html lang>` e
   `meta description`.
8. **Erros de domínio:** `storage.js`, `services.js` e `services-unlock.js`
   passam a anexar `err.code` estável (e `err.params` quando houver
   interpolação), mantendo `message` em pt-BR para debug/testes. A UI traduz
   com `translateError(err)` (`errors.<code>`), com fallback para
   `err.message`. `worker-unavailable` e erros internos do parser de bundle
   continuam controle interno.
9. **Dados intocados:** nomes/fases/cofres do usuário, chaves do
   `localStorage` e formato do backup JSON permanecem como estão. Modos do
   histórico (`train`, `unlock`, `surrender`) são traduzidos só na exibição.
   Nomes padrão gerados pelo app ("Cofre N", "Cofre importado") usam `t()`
   no momento da criação/importação.
10. **Fora de escopo:** tradução de README/docs, RTL, novos idiomas, seletor
    de idioma via dropdown e sincronização entre abas (o tema já tem; idioma
    fica para depois se necessário).

## Objetivos e commits

1. **`docs: add i18n implementation plan`** — este documento.
2. **`feat(i18n): add locale catalog, resolver and translation engine`** —
   `src/i18n/config.json`, `pt-BR.json` e `en-US.json` completos;
   `src/js/i18n.js` com resolução, `t()`, plurais/gênero, `translateError`,
   `applyTranslations`, `initI18n`, troca ao vivo e sincronização do
   seletor; `scripts/build.js` embutindo o catálogo; testes do motor,
   resolução, fallback, paridade de chaves e troca ao vivo.
3. **`feat(ui): add header language switch with SVG flags`** — `i18n.js` no
   `src/index.html`, seletor de idioma no cabeçalho, símbolos SVG
   (`i-globe`, `i-flag-br`, `i-flag-us`), tokens de cor das bandeiras em
   `variables.css`, estilos em `layout.css`, boot em `main.js`, textos
   estáticos anotados com `data-i18n`/`data-i18n-attr` e testes de markup.
4. **`feat(ui): translate screens, modals and toasts`** — substituir textos
   dinâmicos de `ui-core.js`, `ui-render.js`, `ui-events.js` e
   `ui-modals.js` por `t()`/`translateError()`, incluindo datas, percentuais,
   plurais, labels de acessibilidade, `title` e nomes de download.
5. **`feat(services): expose error codes and localized default names`** —
   códigos estáveis nos erros de `storage.js`, `services.js` e
   `services-unlock.js`; nomes padrão via `t()`; testes ajustados.
6. **`test(i18n): cover locale resolution, fallback and key parity`** —
   consolidar testes do motor e atualizar `tests/design-system.test.js` e
   `tests/helpers.js` para o catálogo embutido, garantindo que nenhum texto
   visível fique fora do i18n.

## Critérios de aceitação

- `npm test` e `npm run build` passam.
- `dist/vault/index.html` funciona offline em `file://`, com todo texto traduzido
  para o locale resolvido e sem requisições externas.
- `?lang=en-US` e `?lang=EN-us` resolvem en-US; `?lang=fr-FR` cai no
  `defaultLocale`; escolha manual persiste em `app:locale` e a URL tem
  prioridade sobre ela no carregamento.
- Trocar o idioma no cabeçalho atualiza imediatamente a tela inteira,
  `<html lang>` e `meta description`, sem perder cofre/sessão.
- Os dois JSONs têm exatamente o mesmo conjunto de chaves; chave ausente em
  um locale cai no `defaultLocale`.
- Erros de validação/criação/importação/backup aparecem traduzidos.
- Nenhuma migração de dados ou mudança no formato de backup é necessária.

## Riscos e rollback

- Como os dicionários são embutidos no build, o `dist/vault/index.html` cresce com
  o tamanho dos JSONs (pequeno para dois idiomas).
- Em `src/` via `file://` o `fetch` dos JSONs falha por design; usar build ou
  servidor HTTP local para desenvolvimento.
- Cada commit é local e reversível isoladamente; o flip de
  `defaultLocale` para `en-US` é uma linha em `src/i18n/config.json` após a
  revisão da copy em inglês.
