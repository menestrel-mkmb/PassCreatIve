# 🗺️ Mapa do Projeto: PassCreatIve

O projeto é uma SPA (*Single Page Application*) offline focada em treino cognitivo de senhas, utilizando criptografia nativa do navegador e armazenamento local.

## 📁 Estrutura de Diretórios e Responsabilidades

### 1. Núcleo de Lógica (`/src/js`)
Esta pasta contém a "inteligência" da aplicação, dividida por domínios:

*   **`crypto.js`**: **Camada de Segurança.** Implementa as APIs de `crypto.subtle` para derivação de chaves via PBKDF2 (600k iterações), criptografia/descriptografia AES-GCM do cofre (`app:v:<id>:vault`) e ofuscação XOR + Base64 das fases intermediárias.
*   **`storage.js`**: **Camada de Persistência.** Gerencia múltiplos cofres independentes no `localStorage`, com as chaves namespaced `app:v:<id>:meta`, `app:v:<id>:phases_obf`, `app:v:<id>:salt` e `app:v:<id>:vault`. Mantém `activeVaultId` apenas em memória, lista os ids existentes (sem chave de índice), verifica integridade e faz rollback de escrita.
*   **`similarity.js`**: **Algoritmo de Comparação.** Implementa a distância de Levenshtein para calcular a similaridade entre a tentativa do usuário e as fases intermediárias (limite de 80% para liberar uma fase; 75% para reconhecê-la sem penalidade e para a regra de criação da última intermediária).
*   **`schedule.js`**: **Motor de Progressão.** Contém a matriz de intervalos de dias e a lógica para validar se o usuário pode avançar de um Step para outro.
*   **`services.js`**: **Serviços Gerais.** Lógica de negócio comum, como criação de cofres com id/nome, validações e reset do pool de tentativas.
*   **`services-unlock.js`**: **Orquestrador de Desbloqueio.** Gerencia o fluxo crítico: tenta sempre descriptografar o cofre com a entrada (senha final) e, se a descriptografia falhar, trata a entrada como treino de fase; coordena com `crypto.js` e aplica as regras de penalidade/avanço de Step. Também exporta/importa backups por id, reutilizando um id livre ou gerando um novo.

### 2. Interface do Usuário (`/src/js/ui*`, `/src/css`, `index.html`)
A UI é modularizada para separar a renderização da interação:

*   **`ui-render.js`**: **Renderizador.** Roteia as telas `list | setup | dashboard`, desenha os cards de "Meus Cofres", a barra de progresso dos Steps e as fases liberadas (`maxUnlockedPhase`).
*   **`ui-events.js`**: **Handler de Eventos.** Captura cliques e inputs do usuário, delegando a ação para os serviços correspondentes; cuida de abrir/voltar de cofre, criar, importar, excluir, rebloquear e treinar.
*   **`ui-modals.js`**: **Gestão de Modais.** Confirmações, senha do backup, recomendação de exclusão e confirmação de destruição (com foco preso e fechamento por Escape).
*   **`ui-core.js`**: **Base da UI.** Estado de tela, sessão em memória, status de integridade por cofre, toasts e utilitários de manipulação de elementos.
*   **`index.html`**: Estrutura base da SPA e ponto de entrada para os scripts e estilos.
*   **`/src/css`**: Folhas de estilo para a aparência do utilitário.

### 3. Orquestração e Build (`/scripts`, `src/js/main.js`)
*   **`src/js/main.js`**: **Ponto de Entrada.** Inicializa a aplicação na tela "Meus Cofres", valida a integridade de todos os cofres e reage a mudanças feitas por outra aba (volta para a lista e descarta a sessão ativa).
*   **`/scripts/build.js`**: **Script de Compilação.** Limpa `dist/` e gera o app offline em `dist/vault/index.html`, a demo em `dist/vault/demo.html` e delega a landing a `scripts/build-landing.js`. As listas de CSS/JS do app vêm de `src/css/styles.css` e das tags `<script>` de `src/index.html`; o HTML, CSS, JS, catálogos i18n e o logo SVG ficam embutidos no arquivo único.
*   **`/scripts/build-landing.js` e `/src/landing`**: **Landing Page.** Markup, CSS, JS e catálogos i18n declarativos (`pt-BR`/`en-US`) da landing. O build gera `dist/index.html`, valida o exemplo do tutorial com as regras do app e copia os prints de `docs/<locale>/` para `dist/assets/<locale>/`.
*   **`/src/demo` e `/scripts/demo-template.js`**: **Demo e Fixtures.** `fixtures.js` define os cofres fictícios (pt-BR/en-US), `demo-template.js` os criptografa/valida no build com o crypto real do app, e `seed.js` popula o `localStorage` sob o prefixo `demo_app:` somente quando não há dados da demo. `src/js/namespace.js` centraliza o prefixo das chaves (`app:` em produção, `demo_app:` na demo).

---

## 🔄 Fluxo de Dados Principal

1.  **Seleção $\rightarrow$ `ui-events.js`**: Na lista "Meus Cofres", o usuário abre um cofre (ou cria/importa um novo); o id ativo fica em memória.
2.  **Entrada $\rightarrow$ `ui-events.js`**: Usuário digita uma senha.
3.  **Processamento $\rightarrow$ `services-unlock.js`**: Tenta descriptografar o cofre ativo com a entrada; se falhar, trata a entrada como treino de fase.
4.  **Validação $\rightarrow$ `similarity.js` (Treino) OU `crypto.js` (Final)**: Verifica a precisão da entrada.
5.  **Estado $\rightarrow$ `schedule.js` & `storage.js`**: Atualiza o Step e registra tentativas em `meta.attemptLog` (fundido ao cofre criptografado no próximo desbloqueio), sempre nas chaves `app:v:<id>:*`.
6.  **Feedback $\rightarrow$ `ui-render.js`**: Atualiza a tela com o resultado e libera as fases correspondentes.

## 🛠️ Resumo Técnico para Desenvolvimento
*   **Segurança:** Sem servidor, PBKDF2 + AES-GCM, um cofre independente por id.
*   **Persistência:** `localStorage` namespaced (`app:v:<id>:*`), sem chave de índice; `activeVaultId` só em memória.
*   **Complexidade de Algoritmo:** Levenshtein $\mathcal{O}(nm)$.
*   **Distribuição:** Single File HTML (via `build.js`).
