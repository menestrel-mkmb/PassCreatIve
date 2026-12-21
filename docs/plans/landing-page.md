# Plano — Landing page do PassCreatIve

## Objetivo

Criar a landing page estática do PassCreatIve para **usuários leigos**, capaz
de explicar como criar e decorar senhas importantes (senha mestra do
gerenciador de senhas, backup do autenticador 2FA, criptografia de arquivos)
e converter o visitante no app. A camada técnica aparece em seção própria de
apoio. A página é bilíngue (pt-BR + en-US), usa o design system Nord do app,
não tem servidor nem dependências externas e é gerada pelo mesmo pipeline de
build em `dist/index.html`.

## Decisões fechadas

1. **Público e tom:** usuários leigos primeiro; o aspecto técnico fica em
   seção separada ("Segurança e privacidade"), honesta e sem exageros.
2. **URL e deploy:** arquitetura-alvo é landing na raiz
   (`passcreative.lertsn.im`) e app em `/vault/`; o layout de saída foi
   resolvido depois em [`worker-for-landing.md`](worker-for-landing.md). O
   CTA já aponta para `/vault/`.
3. **CTA único:** a frase **"Quero ter senhas seguras e fortes"** aparece no
   hero e num CTA final antes do footer, ambos apontando para `/vault/`. Sem
   botão no header, sem CTA intermediário e **sem link para a demo** — a demo
   aparece só como prints estáticos.
4. **Idioma:** `pt-BR` e `en-US`, com precedência
   `?lang=` > `localStorage['app:locale']` > navegador > **`en-US`** (fallback
   da landing; o app continua com fallback pt-BR por enquanto). As chaves
   `app:locale` e `app:theme` são as mesmas do app (mesma origem no futuro).
5. **Tema:** seletor Sistema / Claro / Escuro em `app:theme`, padrão Sistema,
   com boot antes do CSS para evitar FOUC.
6. **Base visual:** tokens Nord de `src/css/variables.css` + reset do app;
   nenhuma cor crua no CSS da landing. Reaproveita `src/js/namespace.js`,
   `src/js/i18n.js` e `src/js/theme.js` sem alterá-los.
7. **Conteúdo declarativo:** todo o texto, os dados do card-problema, o
   exemplo do tutorial e as imagens vivem em
   `src/landing/i18n/pt-BR.json` e `en-US.json` (mais `config.json` do
   catálogo). Trocar o exemplo = editar o JSON e rodar o build, que valida as
   mesmas regras de criação do app (fase final não contida nas anteriores,
   fases 0..N-3 < 80% de similaridade, última intermediária ≥ 75%).
8. **Exemplo do tutorial:** por ora o exemplo do Corinthians em `Example.md`
   (7 fases, senha final `D2012O->#Gav=uu=[H][_]<=`), traduzido em en-US e com
   a mesma senha final; regionalização posterior fica fora do escopo. Os
   dados fictícios da demo e os prints existentes **não** são alterados agora.
9. **Card "O problema":** animação de digitação/validação das 4 tentativas
   (`senhafraca` → `SenhaFraca` → `SenhaFraca2708` → `SenhaFraca2708*`) ao
   entrar na viewport, com botão "Repetir"; `prefers-reduced-motion` mostra o
   estado final estático. Ícone + rótulo textual, nunca só cor.
10. **Seções:** header → hero → O problema → Como funciona → Tutorial →
    Aprendizagem (recordação ativa + repetição espaçada com os intervalos
    1, 1, 3, 10, 15, 15, 15 dias) → Segurança e privacidade (modelo em
    camadas; **sem** o rótulo "zero knowledge"; fases intermediárias apenas
    ofuscadas) → FAQ (7 perguntas) → CTA final → footer com GitHub discreto.
11. **Build:** `scripts/build-landing.js` lê o catálogo, valida o exemplo,
    embute catálogo + CSS + JS em um único `dist/index.html`, copia
    os prints usados de `docs/<locale>/` para `dist/assets/<locale>/`
    e é chamado por `scripts/build.js` (`npm run build`).
12. **Fora de escopo:** roteamento/deploy, trocar exemplos/prints da demo e
    READMEs, alinhar o fallback do app para en-US, regionalizar o exemplo
    en-US, animações extras e dependências novas.

## Estrutura da página

1. **Header** — logo, âncoras `Como funciona · Aprendizagem · Segurança ·
   Dúvidas`, seletor de idioma, seletor de tema e link discreto do GitHub.
2. **Hero** — H1 "Senhas fortes que você decora de verdade.", subtítulo com
   os casos de uso, CTA primário e print `Blocked`.
3. **O problema** — card animado com as 4 tentativas e frase de fechamento.
4. **Como funciona** — fases, treino por similaridade (≥ 80% libera;
   75–80% reconhece sem punição), desbloqueio binário e regras de tentativa.
5. **Tutorial "Como criar a sua senha"** — 4 passos, stepper das 7 fases do
   exemplo declarativo com a senha final em mono e a frase do Corinthiano;
   prints `Creation` → `Blocked2` → `Unblocked`.
6. **Aprendizagem** — recordação ativa + repetição espaçada e o cartão com
   os 7 intervalos de Steps.
7. **Segurança e privacidade** — nada sai do navegador, senha final nunca
   armazenada, modelo em camadas (meta em texto plano, fases ofuscadas
   XOR+Base64, cofre em AES-GCM/PBKDF2 600k), backup selado com HMAC-SHA256,
   zero dependências e limitações explícitas.
8. **FAQ** — 7 perguntas: gerenciador?, que senhas?, onde ficam os dados?,
   instalar/internet?, e se esquecer?, grátis?, backup?.
9. **CTA final** — repete a frase do CTA principal.
10. **Footer** — link do GitHub e "funciona offline, sem servidor".

## Objetivos e commits

1. **`docs: add landing page implementation plan`** — este documento.
2. **`feat(landing): add declarative landing content and example catalog`** —
   `src/landing/i18n/config.json`, `pt-BR.json` e `en-US.json` com toda a copy,
   o card-problema, o exemplo do tutorial, os prints e o cronograma.
3. **`feat(landing): add landing page markup, styles and scripts`** —
   `src/landing/index.html`, `src/landing/landing.css` e
   `src/landing/landing.js` com i18n/tema reaproveitados, animação do card,
   stepper, imagens por locale e acessibilidade.
4. **`feat(build): emit landing page artifact and assets`** —
   `scripts/build-landing.js` (validação do exemplo, inline de CSS/JS/i18n,
   cópia dos prints) e chamada no fim de `scripts/build.js`.
5. **`test(landing): cover catalogs, example rules and build output`** —
   `tests/landing.test.js` com paridade de chaves, regras do exemplo,
   fallback en-US, marcação acessível, ausência de cores cruas e verificação
   do artefato gerado em diretório temporário.

## Critérios de aceitação

- `npm test` e `npm run build` passam.
- `dist/index.html` é um único HTML com CSS/JS/catálogo embutidos,
  sem requisições externas, e os prints ficam em `dist/assets/<locale>/`.
- Trocar `tutorial.example.phases` em um catálogo e rodar o build atualiza o
  stepper; exemplo inválido (regras de criação do app) falha o build.
- A landing resolve idioma por `?lang=` > `app:locale` > navegador > en-US,
  troca ao vivo sem reload e persiste `app:locale`; tema resolve por
  `app:theme` > sistema e persiste `app:theme`, com boot antes do CSS.
- `prefers-reduced-motion` desliga a animação do card-problema; o card usa
  ícone + rótulo textual.
- Nenhuma menção a "zero knowledge"; a seção técnica declara o modelo em
  camadas e a ofuscação das fases intermediárias.
- Texto visível fora do catálogo i18n apenas em atributos de fallback
  mínimos; todos os `data-i18n` existem nos dois locales.
- Layout responsivo sem rolagem horizontal; foco visível; alvos de toque
  ≥ 44px nos controles do header e botões.

## Riscos e rollback

- Os prints atuais mostram os exemplos antigos da demo (passphrase) até a
  troca declarativa dos exemplos da demo, que está fora de escopo.
- O CTA aponta para `/vault/`; o app é publicado em `dist/vault/index.html`
  (ver [`worker-for-landing.md`](worker-for-landing.md)).
- O build da landing cresce com os catálogos e os prints; nada é gerado em
  runtime e cada commit é reversível isoladamente.
