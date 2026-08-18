# 🗺️ Mapa do Projeto: PassCreatIve

O projeto é uma SPA (*Single Page Application*) offline focada em treino cognitivo de senhas, utilizando criptografia nativa do navegador e armazenamento local.

## 📁 Estrutura de Diretórios e Responsabilidades

### 1. Núcleo de Lógica (`/src/js`)
Esta pasta contém a "inteligência" da aplicação, dividida por domínios:

*   **`crypto.js`**: **Camada de Segurança.** Implementa as APIs de `crypto.subtle` para derivação de chaves via PBKDF2 (600k iterações) e criptografia/descriptografia AES-GCM do cofre (`app:vault`).
*   **`storage.js`**: **Camada de Persistência.** Gerencia a leitura e escrita no `localStorage`, manipulando as chaves `app:meta`, `app:phases_obf`, `app:salt` e `app:vault`.
*   **`similarity.js`**: **Algoritmo de Comparação.** Implementa a distância de Levenshtein para calcular a similaridade entre a tentativa do usuário e as fases intermediárias (limite de 80% para liberar uma fase; 75% para reconhecê-la sem penalidade e para a regra de criação da última intermediária).
*   **`schedule.js`**: **Motor de Progressão.** Contém a matriz de intervalos de dias e a lógica para validar se o usuário pode avançar de um Step para outro.
*   **`services.js`**: **Serviços Gerais.** Lógica de negócio comum, como a ofuscação XOR + Base64 das fases intermediárias e validações básicas.
*   **`services-unlock.js`**: **Orquestrador de Desbloqueio.** Gerencia o fluxo crítico: verifica se é "Modo Treino" ou "Senha Final", coordena com `crypto.js` para abrir o cofre e aplica as regras de penalidade/avanço de Step.

### 2. Interface do Usuário (`/src/js/ui*`, `/src/css`, `index.html`)
A UI é modularizada para separar a renderização da interação:

*   **`ui-render.js`**: **Renderizador.** Responsável por atualizar o DOM, desenhar a barra de progresso dos Steps e exibir as fases liberadas (`maxUnlockedPhase`).
*   **`ui-events.js`**: **Handler de Eventos.** Captura cliques e inputs do usuário, delegando a ação para os serviços correspondentes.
*   **`ui-modals.js`**: **Gestão de Telas.** Controla a visibilidade dos modais (Setup, Dashboard, Ajuda e Backup).
*   **`ui-core.js`**: **Base da UI.** Configurações globais da interface e utilitários de manipulação de elementos.
*   **`index.html`**: Estrutura base da SPA e ponto de entrada para os scripts e estilos.
*   **`/src/css`**: Folhas de estilo para a aparência do utilitário.

### 3. Orquestração e Build (`/scripts`, `main.js`)
*   **`main.js`**: **Ponto de Entrada.** Inicializa a aplicação, verifica se existe um cofre salvo no `localStorage` e decide qual tela exibir (Setup ou Dashboard).
*   **`/scripts/build.js`**: **Script de Compilação.** Como o projeto visa ser um arquivo único para facilitar o uso offline, este script agrupa o HTML, CSS e JS em um único arquivo distribuível na pasta `/dist`.

---

## 🔄 Fluxo de Dados Principal

1.  **Entrada $\rightarrow$ `ui-events.js`**: Usuário digita uma senha.
2.  **Processamento $\rightarrow$ `services-unlock.js`**: Decide se a tentativa é para treino ou desbloqueio real.
3.  **Validação $\rightarrow$ `similarity.js` (Treino) OU `crypto.js` (Final)**: Verifica a precisão da entrada.
4.  **Estado $\rightarrow$ `schedule.js` & `storage.js`**: Atualiza o Step ou registra logs de tentativa no cofre criptografado.
5.  **Feedback $\rightarrow$ `ui-render.js`**: Atualiza a tela com o resultado e libera as fases correspondentes.

## 🛠️ Resumo Técnico para Desenvolvimento
*   **Segurança:** Sem servidor, PBKDF2 + AES-GCM.
*   **Persistência:** `localStorage`.
*   **Complexidade de Algoritmo:** Levenshtein $\mathcal{O}(nm)$.
*   **Distribuição:** Single File HTML (via `build.js`).
