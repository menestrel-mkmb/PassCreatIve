# Plano de Implementação: Utilitário Offline de Treino de Senhas Fortes

> **Documento histórico.** Plano original de implementação, mantido para contexto. Não descreve necessariamente o estado atual do código; consulte `README.md` e `docs/security-audit/`.

## Visão Geral da Estrutura

O projeto será um único arquivo `index.html` contendo HTML, CSS embutido (`<style>`) e JavaScript embutido (`<script type="module">`). A organização interna do JS será modularizada via namespaces/comentários, já que não podemos usar ES modules com `<script type="module">` para arquivos separados.

Abaixo, a arquitetura em camadas do código JavaScript:

```
┌─────────────────────────────────────────────────┐
│                   UI Layer                       │
│  (renderização, eventos DOM, modais/ seções)     │
├─────────────────────────────────────────────────┤
│                Service Layer                     │
│  (orquestração: treino, desbloqueio, criação)    │
├─────────────────────────────────────────────────┤
│                 Core Layer                       │
│  ┌──────────┐ ┌──────────┐ ┌──────────────────┐ │
│  │  Crypto  │ │ Similarity│ │   Schedule       │ │
│  │  (AES,   │ │(Levensh-  │ │   (Step          │ │
│  │ PBKDF2,  │ │ tein)     │ │   progression)   │ │
│  │ Obfusca- │ │           │ │                  │ │
│  │ tion)    │ │           │ │                  │ │
│  └──────────┘ └──────────┘ └──────────────────┘ │
├─────────────────────────────────────────────────┤
│              Storage Layer                       │
│  (localStorage read/write para 5 chaves)         │
└─────────────────────────────────────────────────┘
```

---

## Fase 1 — Estrutura HTML e CSS (Layout Base)

### 1.1 Seções/Modais da UI

```
1. #setup-screen       — Criação do cofre (formulário dinâmico de fases)
2. #dashboard          — Dashboard principal (Step, fases visíveis, inputs)
3. #history-panel      — Tabela de histórico de tentativas
4. #advanced-panel     — Exportar / Importar / Excluir cofre
5. #loading-overlay    — Spinner durante PBKDF2
6. #toast-container    — Notificações toast (sucesso/erro/aviso)
7. #modal-confirm      — Modal genérico de confirmação (exclusão, reset)
```

### 1.2 Estados Visuais

- **Estado Inicial (sem cofre):** Mostrar `#setup-screen`.
- **Estado Bloqueado (com cofre, sem desbloqueio na sessão):** Dashboard funcional para treino, ações avançadas ocultas.
- **Estado Desbloqueado (sessão):** Dashboard + ações avançadas visíveis.
- **Estado Concluído (Step 7):** Dashboard com badge "Concluído".

### 1.3 CSS — Sistema de Design

- Paleta: Fundo escuro (`#0f172a`), cards (`#1e293b`), accent (`#38bdf8` para sucesso, `#f59e0b` para aviso, `#ef4444` para erro).
- Tipografia: `system-ui`, monospace para campos de senha.
- Responsivo: Mobile-first, breakpoint em 640px.
- Animações: Transições suaves nos modais, shimmer no loading overlay.

---

## Fase 2 — Storage Layer (`storage.js`)

Implementar todas as funções de acesso ao `localStorage`:

```javascript
// Chaves
const KEYS = {
  META: 'app:meta',
  PHASES_OBF: 'app:phases_obf',
  SALT: 'app:salt',
  VAULT: 'app:vault',
  EXPORT_BACKUP: 'app:export_backup'
};

// Meta (texto puro)
function loadMeta()           // retorna objeto ou null
function saveMeta(meta)       // serializa JSON

// Phases ofuscadas
function loadPhasesObf()      // retorna array ou null (já faz de-ofuscação)
function savePhasesObf(arr)   // ofusca e salva

// Salt
function loadSalt()           // retorna Uint8Array ou null
function saveSalt(salt)       // recebe Uint8Array, salva Base64

// Vault (criptografado)
function loadVaultRaw()       // retorna string Base64 (ciphertext) ou null
function saveVaultRaw(b64)    // salva ciphertext

// Clear all (para exclusão)
function clearAll()

// Backup
function exportAll()          // retorna objeto JSON com todas as 5 chaves
function importAll(json)      // valida estrutura e sobrescreve localStorage
```

Validação da importação: verificar que o JSON tem as chaves `meta`, `phases_obf`, `salt`, `vault` com tipos esperados.

---

## Fase 3 — Core Layer

### 3.1 Módulo de Criptografia (`crypto.js`)

```javascript
// Constantes
const PBKDF2_ITERATIONS = 600_000;
const AES_GCM_IV_LENGTH = 12; // 96 bits

// Derivação de chave
async function deriveKey(password, salt)  // PBKDF2 → CryptoKey (AES-GCM)

// Criptografar vault
async function encryptVault(vaultObj, password, salt)
// 1. Gera IV aleatório (12 bytes)
// 2. Deriva chave via deriveKey
// 3. AES-GCM encrypt
// 4. Retorna Base64: IV || ciphertext (concatenado)

// Descriptografar vault
async function decryptVault(ciphertextB64, password, salt)
// 1. Decodifica Base64 → Uint8Array
// 2. Separa IV (12 bytes) do ciphertext
// 3. Deriva chave
// 4. AES-GCM decrypt
// 5. Retorna objeto vault
// Lança exceção se MAC inválido

// Ofuscação (XOR + Base64) — reversível, proteção leve
function obfuscate(plaintext)
// 1. Gera chave XOR determinística a partir de uma seed fixa hardcoded
//    (ex: hash simples do domain ou string fixa)
// 2. XOR byte a byte
// 3. Base64 encode

function deobfuscate(obfuscated)
// 1. Base64 decode
// 2. XOR reverso com mesma seed
// 3. Retorna string
```

**Nota sobre ofuscação:** Como é apenas proteção contra leitura casual (DevTools), uma seed fixa ou derivada de `navigator.userAgent` é suficiente. O documento menciona "XOR + Base64". Vou usar uma seed constante (ex: "s3cr3t_k3y_2024") para o XOR. Isso NÃO é criptografia — está correto pois é apenas anti-leitura-casual.

### 3.2 Módulo de Similaridade (`similarity.js`)

```javascript
// Distância de Levenshtein (implementação clássica com matriz O(n*m))
function levenshteinDistance(a, b)

// Razão de similaridade (0.0 a 1.0)
function similarity(a, b)
// = 1 - (distance / max(a.length, b.length))

// Encontra a melhor correspondência entre input e array de fases
function findBestMatch(input, phases)
// Retorna { index, ratio } da fase mais similar
// ou { index: -1, ratio: 0 } se nenhuma ≥ 0%
```

### 3.3 Módulo de Agendamento (`schedule.js`)

```javascript
// Matriz de progressão
const STEP_SCHEDULE = {
  0: 1,   // Step 0 → 1: 1 dia
  1: 1,   // Step 1 → 2: 1 dia
  2: 3,   // Step 2 → 3: 3 dias
  3: 10,  // Step 3 → 4: 10 dias
  4: 15,  // Step 4 → 5: 15 dias
  5: 15,  // Step 5 → 6: 15 dias
  6: 15   // Step 6 → 7: 15 dias
};

function getDaysRequired(currentStep)        // retorna dias para o próximo step
function canAdvance(currentStep, lastChangeDate) // true/false
function getNextAdvanceDate(currentStep, lastChangeDate) // Data do próximo avanço

// Penalidade
function applyPenalty(meta)
// Decrementa currentStep (mín 0), reseta lastStepChangeDate, zera consecutiveFailures
// Retorna meta atualizado + flag "shouldRecommendDelete" (true se step === 0 após degradação)
```

---

## Fase 4 — Service Layer (`services.js`)

Orquestração dos fluxos principais:

### 4.1 `createVault(persona, phases[])`

```
1. Validar: phases.length entre 3 e 10
2. Validar: última fase != vazia
3. Gerar salt (crypto.getRandomValues, 16 bytes)
4. Separar: phase0 = phases[0], intermediates = phases[1..N-2], final = phases[N-1]
5. Ofuscar intermediárias → salvar app:phases_obf
6. Salvar salt
7. Criar meta inicial: { persona, phase0, totalPhases: N, currentStep: 0,
     lastStepChangeDate: hoje, createdAt: hoje, maxUnlockedPhase: 0,
     consecutiveFailures: 0, lastAttemptDate: null }
8. Salvar meta
9. Criar vault inicial: { stepLog: [], successfulUnlockTimestamps: [] }
10. Criptografar vault com final + salt → salvar app:vault
```

### 4.2 `trainPhase(input)`

```
1. Carregar phases_obf → desofuscar
2. Carregar meta
3. Calcular similarity entre input e cada fase intermediária
4. Se bestMatch.ratio >= 0.75:
   - Atualizar meta.maxUnlockedPhase = max(meta.maxUnlockedPhase, bestMatch.index + 1)
   - Salvar meta
   - Adicionar ao vault.stepLog: { date, mode: 'train', similarity: ratio, phaseMatched: index }
   - Retornar { success: true, matchedPhase: index, ratio }
5. Senão:
   - Adicionar ao vault.stepLog ídem (sem phaseMatched)
   - Retornar { success: false, bestRatio }
```

### 4.3 `attemptUnlock(password)`

```
1. Carregar salt, meta, vaultRaw
2. Tentar decryptVault(vaultRaw, password, salt)
3. Se SUCESSO (vault descriptografado):
   a. meta.consecutiveFailures = 0
   b. meta.lastAttemptDate = hoje
   c. meta.maxUnlockedPhase = N-1
   d. Verificar canAdvance(meta.currentStep, meta.lastStepChangeDate)
      - Se sim: meta.currentStep += 1; meta.lastStepChangeDate = hoje
   e. vault.successfulUnlockTimestamps.push(agora)
   f. vault.stepLog.push({ date, mode: 'unlock', success: true, newStep: meta.currentStep })
   g. Salvar meta
   h. Re-criptografar e salvar vault
   i. Marcar sessão como "desbloqueada" (variável em memória: sessionUnlocked = true)
   j. Retornar { success: true, currentStep, advanced: bool, allPhases }

4. Se FALHA (exceção):
   a. meta.maxUnlockedPhase = N-2
   b. Calcular consecutiveFailures:
      - Se lastAttemptDate === ontem → consecutiveFailures++
      - Senão → consecutiveFailures = 1
   c. meta.lastAttemptDate = hoje
   d. Verificar penalidade:
      - Se consecutiveFailures >= 2:
        * Aplicar penalty → currentStep--, reset
        * Se currentStep === 0: flag recommendDelete = true
   e. vault.stepLog.push({ date, mode: 'unlock', success: false })
   f. Salvar meta
   g. Re-criptografar e salvar vault
   h. Retornar { success: false, phasesVisible: phases[0..N-2],
        recommendDelete, currentStep }
```

### 4.4 `exportVault()` e `importVault(jsonData)`

Ambos exigem `sessionUnlocked === true` como pré-condição.

---

## Fase 5 — UI Layer (`ui.js`)

### 5.1 Renderização Condicional

```javascript
function renderApp()
// Verifica se existe app:meta no localStorage
//   NÃO → mostra #setup-screen
//   SIM  → carrega meta, mostra #dashboard
//           se sessionUnlocked → mostra #advanced-panel
//           renderiza barra de Step, fases visíveis, etc.

function renderStepProgress(meta)
// Barra com 8 segmentos (Step 0-7), destaca atual
// Mostra "Próximo avanço em X dias" ou "Disponível agora!"

function renderVisiblePhases(meta, phasesObf, unlockedPhases)
// Fase 0 sempre visível
// Fases 1..maxUnlockedPhase: fetch das ofuscadas
// Se sessionUnlocked && unlock bem-sucedido: mostrar fase N-1 (digitada, em memória)
```

### 5.2 Handlers de Eventos

| Elemento | Evento | Ação |
|---|---|---|
| `#setup-form` | submit | `createVault()` → renderApp() |
| `#btn-train` | click | `trainPhase(input)` → mostrar resultado |
| `#btn-unlock` | click | `attemptUnlock(password)` → loading → resultado |
| `#btn-export` | click | `exportVault()` → download .json |
| `#btn-import` | change (file input) | `importVault()` → renderApp() |
| `#btn-delete` | click | Modal confirmação → `clearAll()` → renderApp() |
| `#mode-selector` | change | Alterna placeholder e comportamento do input |

### 5.3 Feedback Visual

- **Toast notifications:** Sucesso (verde), Erro (vermelho), Aviso (amarelo), Info (azul). Auto-dismiss em 4s.
- **Loading overlay:** Mostrar durante `attemptUnlock()` (PBKDF2 600k iterações).
- **Modal de recomendação:** Se `recommendDelete === true` após penalidade, mostrar modal com sugestão de deletar cofre.

### 5.4 Histórico

Tabela renderizada a partir de `vault.stepLog` (carregado apenas quando sessionUnlocked). Colunas: Data, Modo (Treino/Senha Final), Similaridade (se treino), Sucesso (✓/✗), Mudança de Step (se houve).

---

## Fase 6 — Integração e Fluxo Completo

### 6.1 Inicialização (`main.js` ou inline no `<script>`)

```javascript
document.addEventListener('DOMContentLoaded', () => {
  renderApp();
  attachEventHandlers();
});
```

### 6.2 Diagrama de Estados da Sessão

```
                    ┌──────────┐
                    │  START   │
                    └────┬─────┘
                         │
              localStorage.has('app:meta')?
                    ┌────────┴────────┐
                    │                 │
                   NÃO               SIM
                    │                 │
                    ▼                 ▼
            ┌────────────┐   ┌───────────────┐
            │ SETUP      │   │ DASHBOARD     │
            │ (criação)  │   │ session=false │
            └─────┬──────┘   └──────┬────────┘
                  │                 │
          createVault()     attemptUnlock()
                  │            ┌────┴────┐
                  ▼            │         │
            ┌───────────┐   SUCESSO   FALHA
            │ DASHBOARD │     │         │
            │ session=T │     ▼         ▼
            └───────────┘ ┌──────┐ ┌──────────┐
                          │DASH  │ │DASH c/   │
                          │full  │ │penalidade│
                          └──────┘ └──────────┘
```

---

## Fase 7 — Testes e Edge Cases

### 7.1 Cenários a Cobrir

| Cenário | Descrição |
|---|---|
| Criação mínima | 3 fases (Fase 0: história, Fase 1: intermediária única, Fase 2: senha final) |
| Criação máxima | 10 fases (Fase 0 + 8 intermediárias + senha final) |
| Treino com match exato | Similaridade 100% → libera fase |
| Treino com match parcial | Similaridade 80% → libera, 70% → não libera |
| Desbloqueio com senha correta | Vault descriptografa, Step avança se calendário permitir |
| Desbloqueio com senha errada | Não revela fases, gerencia falhas consecutivas |
| Penalidade ativada | 2 falhas consecutivas em dias distintos → Step degrada |
| Penalidade no Step 0 | Modal "recomende deletar" |
| Falha no mesmo dia | Não incrementa consecutiveFailures (reset para 1) |
| Falha após intervalo | Se pulou um dia sem tentar → reset para 1 |
| Importação sem desbloqueio | Bloqueada (botão oculto) |
| Exportação sem desbloqueio | Bloqueada (botão oculto) |
| localStorage corrompido | Tratar JSON.parse exceptions, mostrar erro e sugerir reset |
| PBKDF2 em dispositivo lento | Loading overlay cobre o tempo de espera |

### 7.2 Validações

- `totalPhases` entre 3 e 10 no setup
- Nenhuma fase vazia
- Última fase digitada duas vezes e confere
- Arquivo de importação com estrutura válida
- Exclusão exige digitar Fase 0 exatamente

---

## Estrutura de Arquivos Proposta

```
/
├── index.html          # Arquivo único da aplicação
│   ├── <style>         # CSS embutido (~200-300 linhas)
│   └── <script>        # JS embutido (~600-800 linhas)
│       ├── // === STORAGE LAYER ===
│       ├── // === CRYPTO MODULE ===
│       ├── // === SIMILARITY MODULE ===
│       ├── // === SCHEDULE MODULE ===
│       ├── // === SERVICE LAYER ===
│       ├── // === UI LAYER ===
│       └── // === INIT ===
└── README.md           # Já existe com a arquitetura
```

---

## Ordem de Implementação Recomendada

| Ordem | O quê | Por quê |
|:---:|:---|:---|
| **1** | Estrutura HTML + CSS base | Ter a UI visível para testar cada módulo |
| **2** | Storage layer | Base para tudo, testável via DevTools console |
| **3** | Similarity (Levenshtein) | Pode ser testado de forma isolada |
| **4** | Crypto (PBKDF2 + AES-GCM + ofuscação) | Mais complexo, testar com vetores conhecidos |
| **5** | Schedule (step progression + penalty) | Lógica pura, fácil de testar |
| **6** | Service layer (orquestração) | Integra todos os módulos anteriores |
| **7** | UI layer (renderização + eventos) | Conecta services ao DOM |
| **8** | Import/Export + Ações avançadas | Funcionalidades condicionais |
| **9** | Testes manuais edge cases | Validar cenários da tabela acima |
| **10** | Polimento CSS responsivo + animações | Último retoque visual |