# Demo — dados fictícios e captura de imagens

A demo é gerada pelo build em `dist/vault/demo.html` a partir do mesmo código do app. Ela usa apenas chaves `demo_app:*` no `localStorage`; as chaves reais (`app:*`) não são lidas nem alteradas.

## Uso

```bash
npm run build
# sirva a pasta dist (ou abra dist/vault/demo.html diretamente)
python3 -m http.server 8123 --directory dist
# http://127.0.0.1:8123/vault/demo.html
```

- `demo.html` — cria o template inicial (3 cofres fictícios em `pt-BR`, tema escuro) se não houver dados `demo_app:v:*` salvos.
- `demo.html?reset=1` — apaga somente as chaves `demo_app:*` e recria o template padrão.
- `demo.html?lang=en-US&reset=1` — recria o template com os dados fictícios e o idioma em inglês.
- Alterações feitas na demo (treino, desbloqueio, exclusão, tema e idioma) ficam salvas em `demo_app:*` até um `?reset=1`.

As senhas e fases abaixo são públicas e existem apenas para a demo.

## Cofres da demo — pt-BR

### Viagem

- **Fase 0 (história):** `Numa manhã de outono, peguei o trem das montanhas e comi torta de maçã na praça da cidade`
- **Fase 1:** `Outono, trem das montanhas, torta de maçã`
- **Fase 2:** `Outono, trem montanha, torta`
- **Fase 3 (última intermediária):** `Outono Trem Montanha Torta Maçã`
- **Fase 4 (senha final):** `OutonoTremMontanhaTortaMaçã`

### Café

- **Fase 0 (história):** `Toda sexta à tarde encontro os amigos no café da esquina para jogar cartas e rir`
- **Fase 1:** `Sexta à tarde, café da esquina, cartas`
- **Fase 2:** `Sexta, café, cartas`
- **Fase 3 (última intermediária):** `Sexta Tarde Café Esquina Cartas`
- **Fase 4 (senha final):** `SextaTardeCaféEsquinaCartas`

### Foguete

- **Fase 0 (história):** `Meu primeiro projeto de foguete de papel voou da janela até o telhado do vizinho`
- **Fase 1:** `Foguete de papel, janela, telhado`
- **Fase 2:** `Foguete papel janela`
- **Fase 3 (última intermediária):** `Foguete Papel Janela Telhado`
- **Fase 4 (senha final):** `FoguetePapelJanelaTelhado`

## Demo vaults — en-US

### Trip

- **Phase 0 (story):** `One autumn morning I took the mountain train and ate apple pie in the town square`
- **Phase 1:** `Autumn, mountain train, apple pie`
- **Phase 2:** `Autumn, mountain, pie`
- **Phase 3 (last intermediate):** `Autumn Mountain Train Apple Pie`
- **Phase 4 (final password):** `AutumnMountainTrainApplePie`

### Coffee

- **Phase 0 (story):** `Every Friday afternoon I meet my friends at the corner café to play cards and laugh`
- **Phase 1:** `Friday afternoon, corner café, cards`
- **Phase 2:** `Friday, café, cards`
- **Phase 3 (last intermediate):** `Friday Afternoon Corner Café Cards`
- **Phase 4 (final password):** `FridayAfternoonCornerCaféCards`

### Rocket

- **Phase 0 (story):** `My first paper rocket project flew from the window to the neighbor's roof`
- **Phase 1:** `Paper rocket, window, roof`
- **Phase 2:** `Paper rocket window`
- **Phase 3 (last intermediate):** `Paper Rocket Window Roof`
- **Phase 4 (final password):** `PaperRocketWindowRoof`

## Imagens do README

As imagens em `docs/pt-BR/` e `docs/en-US/` foram capturadas manualmente da demo via Chromium/Playwright (sessão automatizada por CLI, sem dependência adicionada ao projeto) e refletem o layout atual: header com marca + seletores de idioma/tema e barra do cofre (`← Cofres`/`← Vaults`, nome do cofre centralizado, estado bloqueado/desbloqueado) abaixo dele.

- `Creation.png` — tela de criação preenchida com o cofre fictício `Viagem`/`Trip`; a barra acima do card mostra o botão de voltar.
- `Blocked.png` — `Viagem`/`Trip` bloqueado com as Fases 1 e 2 liberadas.
- `Blocked2.png` — `Café`/`Coffee` bloqueado com todas as intermediárias liberadas (teto de 3 tentativas).
- `Unblocked.png` — `Foguete`/`Rocket` desbloqueado com a senha final, mostrando progresso e histórico.
- `Light.png` — lista de cofres no tema claro.

O print do idioma estrangeiro nos READMEs reutiliza o `Unblocked.png` do outro locale.
