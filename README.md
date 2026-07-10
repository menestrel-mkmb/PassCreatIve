# Arquitetura Definitiva para o Utilitário Offline de Treino de Senhas Fortes

## 1. Princípios Fundamentais e Modelo de Segurança
A aplicação opera exclusivamente no lado do cliente, sem qualquer comunicação com servidores, garantindo a total soberania dos dados do usuário. O modelo de segurança é **híbrido e pragmático**, equilibrando a necessidade de treino cognitivo (que exige acesso a partes da senha) com a proteção dos dados sensíveis.

- **Segurança em Camadas:** Os dados são divididos em três níveis de proteção: texto puro (não sensível), ofuscação leve (para impedir leitura casual) e criptografia forte (AES-GCM) para o histórico de desbloqueios.
- **Chave Mestra:** A última fase (senha final) é a única chave capaz de descriptografar o cofre. Ela **nunca** é persistida em disco ou memória, sendo usada exclusivamente para derivar a chave criptográfica via PBKDF2.
- **Isolamento Cognitivo:** As fases intermediárias (abreviações e substituições) servem como andaimes para a memorização, mas não concedem privilégios de avanço no calendário de repetição.

---

## 2. Persistência de Dados (LocalStorage)
A aplicação utiliza exclusivamente o `localStorage` do navegador, organizado em cinco chaves distintas, cada uma com um propósito e nível de proteção específico:

| Chave | Estrutura | Proteção | Descrição |
| :--- | :--- | :--- | :--- |
| **`app:meta`** | `{ persona, phase0, totalPhases, currentStep, lastStepChangeDate, createdAt, maxUnlockedPhase, consecutiveFailures, lastAttemptDate }` | **Texto Puro** | Contém a Fase 0 (história motivacional), o estado atual do Step, o calendário de mudanças e o controle de falhas consecutivas. |
| **`app:phases_obf`** | `[ "intermediate_1", "intermediate_2", ..., "intermediate_N-2" ]` | **Ofuscação (XOR + Base64)** | Array com as fases intermediárias (da Fase 1 até a penúltima). A ofuscação protege contra a leitura acidental no DevTools, mas é reversível para cálculo de similaridade sem exigir a senha mestra. |
| **`app:salt`** | `string` (Base64) | Público | Salt aleatório (16 bytes) gerado na criação, utilizado para derivar a chave via PBKDF2. |
| **`app:vault`** | `{ stepLog: [], successfulUnlockTimestamps: [] }` (JSON criptografado) | **Criptografado (AES-GCM)** | Dados sensíveis de progresso. Descriptografado **apenas** com a derivação bem-sucedida da última fase (senha final). |
| **`app:export_backup`** | `{ meta, phases, salt, vault }` | **Idêntico à origem** | Utilizado exclusivamente durante o fluxo de importação/exportação para transferência entre navegadores. |

---

## 3. Fases (Construção Cognitiva) vs. Steps (Progressão Temporal)
A arquitetura separa rigidamente o conteúdo da senha (Fases) do calendário de memorização (Steps), pois atendem a necessidades distintas.

- **Fases (N):** Definidas pelo usuário no ato da criação, com mínimo de 3 e máximo de 10.
  - **Fase 0:** A história original. Armazenada em texto puro para servir de gatilho mnemônico.
  - **Fases 1 a N-2:** Caminho de abreviações e substituições. Ofuscadas e acessíveis para treino por similaridade.
  - **Fase N-1 (Última):** A senha final. Não é armazenada, servindo unicamente como chave mestra.
- **Steps (0 a 7):** Representam o estágio no cronograma de repetição espaçada. A progressão dos Steps **nunca** é influenciada pelo acerto das fases intermediárias.

---

## 4. Mecanismo de Treino (Fases Intermediárias)
O usuário pode, a qualquer momento, tentar reproduzir qualquer fase intermediária (1 a N-2). Este modo é projetado para autoavaliação e liberação gradual de visualização.

1.  **Entrada:** Usuário digita uma tentativa no campo "Modo Treino".
2.  **Processamento:** O sistema desofusca todas as fases intermediárias e calcula a **razão de similaridade de Levenshtein** entre o input e cada uma delas.
3.  **Critério:** Se a similaridade com uma fase específica for **igual ou superior a 75%**:
    - O sistema atualiza a variável `maxUnlockedPhase` para a fase correspondente.
    - A Interface do Usuário (UI) passa a exibir visualmente todas as fases da `0` até a `maxUnlockedPhase`, permitindo que o usuário confira o caminho percorrido.
    - **O Step permanece inalterado.**
4.  **Critério de Falha:** Se nenhuma fase atingir 75%, o sistema informa que não reconheceu a tentativa, incentivando o usuário a revisar a história.

---

## 5. Desbloqueio e Progressão de Steps (Senha Final)
O avanço no calendário de repetição (Steps) é um evento **restrito e binário**, condicionado exclusivamente ao acerto exato da última fase (senha final).

### 5.1. Verificação da Senha
- O sistema pega o input do usuário e tenta derivar a chave PBKDF2 (utilizando o `salt` armazenado) para descriptografar o `app:vault` com AES-GCM.
- **Sucesso (Acerto):** A descriptografia ocorre sem exceções.
- **Falha (Erro):** A descriptografia lança uma exceção (MAC ou padding inválido).

### 5.2. Calendário de Intervalos (Schedule)
A matriz de avanço é fixa e baseada unicamente na data da última mudança de Step (`lastStepChangeDate`):

| Do Step | Para Step | Dias Mínimos Obrigatórios |
| :--- | :--- | :--- |
| 0 | 1 | 1 dia |
| 1 | 2 | 1 dia |
| 2 | 3 | 3 dias |
| 3 | 4 | 10 dias |
| 4 | 5 | 15 dias |
| 5 | 6 | 15 dias |
| 6 | 7 (Concluído) | 15 dias |

### 5.3. Ações em Caso de Acerto
1.  `consecutiveFailures` é zerado e `lastAttemptDate` é atualizado.
2.  `maxUnlockedPhase` é elevado ao máximo (`N-1`), liberando a visualização de todas as fases.
3.  Calcula-se a diferença em dias entre a data atual e `lastStepChangeDate`.
4.  Se a diferença for **maior ou igual** ao intervalo exigido para o próximo Step, o `currentStep` avança em **+1** e `lastStepChangeDate` é atualizado para a data atual.
5.  O timestamp do desbloqueio é adicionado ao `vault` (que é re-criptografado e salvo).
6.  A UI exibe **todas as fases (0 a N-1)** para que o usuário veja o mapa mental completo.

### 5.4. Ações em Caso de Erro (Incluindo Penalidade)
1.  `maxUnlockedPhase` é definido como `N-2` (exibe todas as fases **exceto a última**) para auxiliar na revisão.
2.  Verifica-se a regra de **falhas consecutivas em dias distintos**:
    - Se `lastAttemptDate` foi **ontem**, incrementa-se `consecutiveFailures` em 1.
    - Caso contrário (se foi hoje ou há mais tempo), `consecutiveFailures` é resetado para 1.
3.  Atualiza-se `lastAttemptDate` para hoje.
4.  **Penalidade (Degradação):** Se `consecutiveFailures` atingir **2**:
    - `currentStep` é decrementado em 1 (nunca abaixo de 0).
    - `lastStepChangeDate` é atualizado para hoje (resetando o calendário).
    - `consecutiveFailures` é zerado para evitar queda em cascata.
    - Se `currentStep` chegar a **0**, um tooltip/modal recomenda fortemente que o usuário delete o cofre e crie uma nova senha, sugerindo que a atual não está sendo memorizada.

---

## 6. Fluxo de Criação do Cofre
1.  Usuário define a quantidade de fases (3 a 10) e preenche todos os campos.
2.  O sistema valida que a última fase (senha) foi digitada corretamente duas vezes.
3.  Gera-se o `salt` aleatório.
4.  As fases intermediárias são ofuscadas (XOR + Base64).
5.  Cria-se o objeto `vault` vazio (com `createdAt`).
6.  O `vault` é criptografado utilizando a derivação PBKDF2 da última fase.
7.  Todos os dados são salvos nas respectivas chaves do `localStorage`.

---

## 7. Funcionalidade de Importação e Exportação (Backup)
Para permitir a migração segura do cofre entre navegadores ou dispositivos, a aplicação oferece rotinas de exportação e importação, porém com uma restrição crítica de segurança.

- **Pré-requisito para Exposição:** Os botões e as opções de "Exportar" e "Importar" **só são exibidos e habilitados** após o usuário ter realizado com sucesso uma tentativa de desbloqueio (ou seja, após ter digitado corretamente a última fase na seção de "Senha Final" da sessão atual).
- **Justificativa:** Esta trava força o usuário a demonstrar que conhece a senha mestra antes de poder manipular os dados brutos. Embora não impeça um ataque offline sofisticado (pois a última fase não está no backup), elimina a vetorização mais simples: a extração do JSON e tentativa de engenharia reversa apenas com as fases ofuscadas.
- **Formato do Backup:** Um arquivo `.json` contendo as cinco chaves brutas do `localStorage` (`meta`, `phases_obf`, `salt`, `vault` e a flag de metadados).
- **Importação:** O usuário seleciona o arquivo `.json`; a aplicação valida a estrutura e sobrescreve as chaves no `localStorage`. A restrição de desbloqueio prévio também se aplica à importação.

---

## 8. Interface do Usuário (UI)
A aplicação é um arquivo HTML único com CSS e JavaScript embutidos, dividido em seções modais:

1.  **Setup Screen:** Formulário dinâmico para criação do cofre.
2.  **Dashboard Principal:**
    - Barra de progresso do Step (0 a 7) com contagem regressiva para o próximo avanço.
    - Exibição da Fase 0 (história) e das fases liberadas até `maxUnlockedPhase`.
    - Campo de input com seletor: "Modo Treino" (Fuzzy para intermediárias) ou "Modo Senha Final" (Descriptografia).
3.  **Painel de Ajuda (Feedback):**
    - Ao errar a senha, exibe as fases de 0 a N-2.
    - Ao acertar, exibe todas as fases de 0 a N-1.
4.  **Histórico:** Tabela com logs de tentativas (data, modo utilizado, similaridade e se houve mudança de Step).
5.  **Ações Avançadas:** Botões de "Exportar", "Importar" e "Excluir Cofre" (exclusão exige a digitação exata da Fase 0 como confirmação).

---

## 9. Restrições Técnicas e Operacionais
- **Arquitetura:** Single Page Application (SPA) compilada em um único arquivo `.html`.
- **Dependências:** Nenhuma biblioteca externa. Utiliza APIs nativas: `crypto.subtle` (PBKDF2, AES-GCM), `TextEncoder`, `localStorage` e algoritmo de Levenshtein implementado inline.
- **Performance:** O PBKDF2 é executado com 600.000 iterações, podendo levar até 1 segundo em dispositivos móveis. A UI deve exibir um indicador de carregamento durante a descriptografia.
- **Estratégia de Cache:** Recomenda-se que o usuário adicione a página aos favoritos ou utilize o recurso "Salvar página como" para garantir a disponibilidade offline.