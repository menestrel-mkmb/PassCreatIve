<img src="src/assets/logo.svg" alt="PassCreatIve logo" width="72" height="72" align="left">

# PassCreatIve

[Português (Brasil)](README.pt-BR.md) · **English (US)**

Definitive Architecture for the Offline Strong Password Training Utility

## Sample

All images below are captured from the demo with fictional data (`dist/vault/demo.html`), never from personal vaults.

### Vault Creation

The vault creation screen (Setup Screen), where the user sets the number of phases and fills in every field, including the final password confirmation:

![Vault Creation](docs/en-US/Creation.png)

### Locked State (Training Obfuscated Phases)

While the vault is locked, only the Visible Phases (Phase 0 + phases released up to `maxUnlockedPhase`) and the single input field are shown. Here the user trains the intermediate (obfuscated) phases while trying to enter the final password:

![Locked — Phase Training](docs/en-US/Blocked.png)

![Locked 2 — Phase Training](docs/en-US/Blocked2.png)

### Unlocked State (After Entering the Correct Password)

After entering the exact final password, vault decryption succeeds: the input disappears, the phases collapse, and Calendar Progress, History, and Advanced Actions appear:

![Unlocked — State after entering the correct password](docs/en-US/Unblocked.png)

### Light theme

The header selector switches between light, dark, and automatic themes:

![Vault list in the light theme](docs/en-US/Light.png)

### Portuguese interface (pt-BR)

The interface is translated into `pt-BR` and can be switched live from the language selector in the header:

![Unlocked dashboard in Portuguese (pt-BR)](docs/pt-BR/Unblocked.png)

---

## 1. Core Principles and Security Model
The application runs exclusively on the client side, with no communication with servers, guaranteeing full data sovereignty for the user. The security model is **hybrid and pragmatic**, balancing the need for cognitive training (which requires access to parts of the password) with the protection of sensitive data.

- **Layered Security:** Data is split into three protection levels: plain text (non-sensitive), light obfuscation (to prevent casual reading), and strong encryption (AES-GCM) for the unlock history.
- **Master Key:** The last phase (final password) is the only key capable of decrypting the vault. It is **never** persisted to disk; it stays in memory only during an unlocked session (for display and export) and is used to derive the cryptographic key via PBKDF2.
- **Cognitive Isolation:** Intermediate phases (abbreviations and substitutions) serve as scaffolding for memorization, but do not grant calendar advancement privileges.

---

## 2. Data Persistence (LocalStorage)
The application uses `localStorage` exclusively and supports **multiple independent vaults**. Each vault receives a 16-character hexadecimal `id` on creation and occupies four namespaced keys:

| Key | Structure | Protection | Description |
| :--- | :--- | :--- | :--- |
| **`app:v:<id>:meta`** | `{ version, name, kdfIterations, phase0, totalPhases, currentStep, lastStepChangeDate, createdAt, maxUnlockedPhase, consecutiveFailures, lastAttemptDate, attemptLog, integrity }` | **Plain Text** | Contains the vault name, Phase 0 (motivational story), the current Step state, the change calendar, consecutive-failure tracking, the bounded attempt log (`attemptLog`, without the typed text), and the `integrity` hash (SHA-256) that detects corruption of the other keys. |
| **`app:v:<id>:phases_obf`** | `[ "intermediate_1", "intermediate_2", ..., "intermediate_N-2" ]` | **Obfuscation (XOR + Base64)** | Array with the intermediate phases (from Phase 1 to the next-to-last). The obfuscation protects against accidental reading in DevTools, but is reversible to compute similarity without requiring the master password. |
| **`app:v:<id>:salt`** | `string` (Base64) | Public | Random salt (16 bytes) generated on creation, used to derive the key via PBKDF2. |
| **`app:v:<id>:vault`** | `{ stepLog: [], successfulUnlockTimestamps: [], exportToken }` (encrypted JSON) | **Encrypted (AES-GCM)** | Sensitive progress data. Decrypted **only** with the successful derivation of the last phase (final password). The `exportToken` (random, 32 bytes) lives inside the ciphertext and seals the backup (section 7). |

- **No index key:** the vault list is derived from the `app:v:*` keys. Orphaned data shows up as a corrupted vault instead of disappearing.
- **One active vault at a time:** `activeVaultId` lives in memory only. Reloading the page always returns to "My Vaults", and opening/switching vaults resets the attempt pool and revealed phases.
- **Bounded history:** `stepLog` and `successfulUnlockTimestamps` keep the last 500 entries per vault; `attemptLog` keeps the last 50. This limits `localStorage` growth.
- **Capacity:** most browsers offer about 5 MB per origin. Typical usage for 8 to 20 vaults stays in the hundreds of KB to ~1 MB range, with plenty of room.

---

## 3. Phases (Cognitive Construction) vs. Steps (Time Progression)
The architecture strictly separates password content (Phases) from the memorization calendar (Steps), since they serve different needs.

- **Phases (N):** Defined by the user at creation time, with a minimum of 3 and a maximum of 10.
  - **Phase 0:** The original story. Stored in plain text to serve as a mnemonic trigger.
  - **Phases 1 to N-2:** A path of abbreviations and substitutions. Obfuscated and accessible for similarity-based training.
  - **Phase N-1 (Last):** The final password. Not stored; serves solely as the master key.
- **Steps (0 to 7):** Represent the stage in the spaced-repetition schedule. Step progression is **never** influenced by getting intermediate phases right.

---

## 4. Training Mechanism (Intermediate Phases)
The user can, at any time, try to reproduce any intermediate phase (1 to N-2) in the **single input field**. There is no mode selector anymore: the system automatically decides whether the entry is training or a final-password attempt.

1.  **Input:** User types an attempt in the single field (intermediate phase or final password).
2.  **Processing:** Every entry is tested **first as the final password**: the system tries to derive the PBKDF2 key and decrypt the active vault's `app:v:<id>:vault`. Decryption is the only reliable proof of success; if it fails, the entry falls back to phase training.
3.  **Training Criterion (only after decryption fails):**
    - **Strong match (≥ 80%):** the system updates the `maxUnlockedPhase` variable to the corresponding phase and the UI starts showing every phase from `0` up to `maxUnlockedPhase`. **The Step remains unchanged** (training hits carry no penalty).
    - **Near match (75% to < 80%):** the phase is recognized but stays locked — no reveal and **no penalty**; the user only advances when the entry reaches ≥ 80%.
    - **No match (below 75%):** the entry is not recognized as a phase and reveals nothing.
4.  **Failure Criterion:** If decryption fails **and** the entry does not reach **75%** similarity with any phase, the system reports that it did not recognize the attempt — and that counts as a password failure, consuming the attempt pool (section 5.4). A "near" match (75% to < 80%) is not penalized.
5.  **Cost:** every attempt (training or password) consumes 1 slot from the 10-slot session pool — a typo is still a mistake, after all the purpose is to type passwords.

---

## 5. Unlocking and Step Progression (Final Password)
Progressing through the repetition calendar (Steps) is a **restricted and binary** event, conditioned exclusively on entering the exact last phase (final password).

### 5.1. Password Verification
- The system takes the user's input and tries to derive the PBKDF2 key (using the stored `salt`) to decrypt the `app:v:<id>:vault` with AES-GCM.
- **Success (Correct):** Decryption happens without exceptions.
- **Failure (Wrong):** Decryption throws an exception (invalid MAC or padding).
- **Performance:** PBKDF2 derivation (600k iterations) runs in a **Web Worker** (Blob, without breaking the single-file build), keeping the interface responsive; in restricted contexts (e.g., `file://` without worker support), there is an automatic fallback to the main thread.

### 5.2. Interval Calendar (Schedule)
The progression matrix is fixed and based solely on the date of the last Step change (`lastStepChangeDate`):

| From Step | To Step | Minimum Required Days |
| :--- | :--- | :--- |
| 0 | 1 | 1 day |
| 1 | 2 | 1 day |
| 2 | 3 | 3 days |
| 3 | 4 | 10 days |
| 4 | 5 | 15 days |
| 5 | 6 | 15 days |
| 6 | 7 (Complete) | 15 days |

### 5.3. Actions on Success
1.  `consecutiveFailures` is reset to zero and `lastAttemptDate` is updated.
2.  `maxUnlockedPhase` is raised to the maximum (`N-1`), revealing every phase.
3.  The difference in days between the current date and `lastStepChangeDate` is calculated.
4.  If the difference is **greater than or equal** to the interval required for the next Step, `currentStep` advances by **+1** and `lastStepChangeDate` is updated to the current date.
5.  The unlock timestamp is added to the `vault` (which is re-encrypted and saved).
6.  The UI displays **every phase (0 to N-1)** so the user sees the complete mental map.

### 5.4. Attempt Pool and Actions on Failure
- **Pool of 10 attempts per session:** every attempt (training or password) consumes 1 slot. The pool resets on page reload, on opening/leaving a vault, or after a successful unlock.
- **Final-password cap:** once the last intermediate phase (`N-2`) is released (through training or surrender), the remaining pool is limited to `min(remaining_attempts, 3)` — all that is left is entering the password, there is nothing else to train.
- **Failure from an exhausted pool:** when the pool reaches **0**, the user **has lost**: the UI reveals all intermediate phases, applies `step - 1` (never below 0), and recommends deleting the vault if the Step is 0. Attempts stay at 0 — there are no more attempts this session (reloading the page starts a new session).

1.  `maxUnlockedPhase` is set to `N-2` (shows all phases **except the last**) to help with review — and the 3-attempt cap starts applying.
2.  The **consecutive failures on distinct days** rule is checked:
    - If `lastAttemptDate` was **yesterday**, `consecutiveFailures` is incremented by 1.
    - Otherwise (if it was today or longer ago), `consecutiveFailures` is reset to 1.
3.  `lastAttemptDate` is updated to today.
4.  **Penalty (Degradation):** If `consecutiveFailures` reaches **2** (a rule independent of the pool):
    - `currentStep` is decremented by 1 (never below 0).
    - `lastStepChangeDate` is updated to today (resetting the calendar).
    - `consecutiveFailures` is reset to zero to avoid a cascading drop.
    - If `currentStep` reaches **0**, a modal strongly recommends that the user delete the vault and create a new password.
5.  **Voluntary surrender:** the "Give up and reveal phases" button reveals the intermediate phases, applies the same Step penalty, and **exhausts the pool** (attempts = 0 for the session).

---

## 6. Vault Creation Flow
1.  The user provides an **optional name** (default: `Vault N`), sets the number of phases (3 to 10), and fills in every field.
2.  The system validates that the last phase (password) was typed correctly twice.
3.  **Inference validations** (the fuzzy unlock flow depends on them):
    - The final password **must not be contained** in any earlier phase (phases are abbreviations, not repetitions).
    - The last intermediate phase (`N-2`) must have **≥ 75% similarity** to the final password — that is what allows recognizing "I reached the last step" and triggering the decryption attempt.
4.  A free 16-character hexadecimal `id` and a random `salt` are generated.
5.  Intermediate phases are obfuscated (XOR + Base64).
6.  An empty `vault` object is created (with `createdAt` and `exportToken`).
7.  The `vault` is encrypted using PBKDF2 derivation from the final password.
8.  All data is saved under `app:v:<id>:meta|phases_obf|salt|vault`, and the new vault opens in the locked dashboard.

---

## 7. Import and Export (Backup)
To allow secure migration of a vault between browsers or devices, the application offers export and import routines with a **sealed and tamper-evident** format.

- **Exposure Prerequisite:** the "Export" button on the dashboard only appears after a successful unlock in the session (the password is required to seal the backup). Import is on the **"My Vaults"** screen, available without opening a vault.
- **Backup Format:** a `.json` file with **a single key** — the vault's `id` — whose value is an **opaque string** with encrypted segments at the start and length prefixes (6 hex) for parsing:

  `v2:[6 hex: PBKDF2 iterations][len(vault)][vault][len(meta)][meta][len(fases)][fases][salt][HMAC-SHA256(64 hex)]`

  - **v2 header:** backups generated before this version have no `v2:` prefix and use 600,000 iterations. The header keeps backups readable if the PBKDF2 cost changes in the future; the value is included in the HMAC, so it cannot be tampered with without invalidating the file.
  - **vault:** encrypted with `PBKDF2(password, original_salt)` (AES-GCM), as in the local format.
  - **meta and phases:** encrypted with `PBKDF2(password, metaSalt)`, where `metaSalt = SHA-256("passcreative:meta:" + id)`. The `id` keying the JSON acts as a **second salt** — and is **authenticated by the encryption**: changing the key changes the salt and the file does not decrypt.
  - **HMAC:** `HMAC-SHA256(exportToken, content)`, where `exportToken` is a **random** value generated on creation and stored **inside the encrypted vault** — it is only obtained by decrypting with the password. Any change/mixing of segments invalidates the import.
- **Import pipeline:** the file must be a JSON object with a single key whose value is a string; invalid JSON/format, malformed length prefixes, invalid salt/HMAC shape, empty segments, trailing bytes, or `iterations` outside `[100_000, 2_000_000]` are blocked as invalid format before any PBKDF2. Only the **vault** is decrypted first to obtain the `exportToken`; an expected crypto failure (`OperationError`) is a wrong-password/corrupted-file hard block, while environment failures open an internal error modal instead of blaming the password. The HMAC is verified in constant time (`crypto.subtle.verify`) before `meta`/`fases` are decrypted: mismatch → **tampered** hard block, never offering reset.
- After a valid HMAC, `meta`/`fases` are decrypted. Invalid structural data (`phase0`, `totalPhases`, `fases`, vault shape/token) is a hard block. Recoverable data (invalid/absent dates, invalid step/tracking/history fields) offers a **reset vault** confirmation: confirming recreates the vault from the same phases and typed password via the normal creation rules (Step 0, empty history, new `id`/`salt`/`exportToken`); cancelling writes nothing. If the phases fail the creation rules, the reset is blocked.
- **Name:** absent, empty or > 60 characters does not block: an automatic name with timestamp replaces it, and the vault can be renamed later from the vault card (renaming re-verifies integrity and refuses tampered vaults).
- **Normal import** always adds, never overwrites:
  - key is a valid and free `id` → reuses the `id`;
  - key is an occupied `id` → generates a new `id`;
  - key is a date (old backup) → generates a new `id`;
  - `maxUnlockedPhase` always reset to zero.
- **Export:** if `meta.kdfIterations` is inside `[100_000, 2_000_000]`, that value goes in the header and the stored vault ciphertext is reused; otherwise (legacy/invalid/out-of-range) the header uses 600,000 and the vault is re-encrypted from the unlocked session with 600,000 so every segment matches the header.
- **Errors:** expected domain errors stay inline/toast; unexpected/internal failures and blocking backup errors open a blocking modal in the user's language, with technical details collapsed. Messages state whether data was saved or nothing was changed.
- **Local integrity:** `meta.integrity = SHA-256(canonical meta without the field + phases_obf + salt + vault)` is a **corruption** check, not authentication — a local editor can recompute the hash. v2 vaults require the field (missing = corrupted); only legacy data without `version` receives the hash automatically on first load. Nothing is deleted automatically: the list shows the "Integrity compromised" badge (or "Could not verify" when the check itself fails) and allows deleting that vault, importing a valid backup, or retrying to open a verification-error vault; tampered/error vaults do not offer Rename.
- **Rationale:** the localStorage dump alone **does not allow replicating a valid export** — without the password there is no way to seal meta/phases (key derived from the id) or recompute the HMAC (the token only exists after decrypting the vault). Offline extraction of the vault ciphertext for brute force remains possible — inherent to the zero-knowledge model (the final password is never stored).

---

## 8. User Interface (UI)
The application is a single HTML file with embedded CSS and JavaScript, split into three screens:

1.  **My Vaults (list):** the initial screen after any reload. Shows one card per vault with name, current Step, creation date, and integrity badge. Actions: **New Vault**, **Import (.json)**, **Open**, and **Delete**. Corrupted vaults show the badge and can only be deleted.
2.  **Setup Screen:** dynamic form for creating a vault, with an optional name and the phases.
3.  **Active Vault Dashboard (visibility by state):**
    - **Locked:** only the **Visible Phases** (Phase 0 + phases released up to `maxUnlockedPhase`) and the **single input field** — no selector; the system detects training × final password automatically. Attempt counter and "Give up and reveal phases" button are visible.
    - **Unlocked:** **Calendar Progress** (Step 0 to 7), **History**, and **Advanced Actions** (export/delete) appear. The input disappears and the phases are **collapsed** (Phase 0 + Final Password, with intermediates inside an expandable `<details>`). The **Lock** button in the vault title bar re-locks the session without reloading the page.
    - The header keeps only the brand and the language/theme selectors. Below it, the vault title bar shows the active vault name centered, the **"← Vaults"** button on the left (which re-locks the vault and returns to the list), and the **Locked/Unlocked** state on the right with the **Lock** button when unlocked. On the setup screen the bar shows only the back button.
4.  **Help Panel (Feedback):**
    - On a wrong password, it reports that the attempt was not recognized (intermediate phases are **never** revealed by a wrong attempt — only by training ≥ 80% or surrender).
    - On success, it shows every phase from 0 to N-1.
5.  **History:** Table with attempt logs (date, mode used, similarity, and whether the Step changed). Attempts — including failures — are stored in `meta.attemptLog` (capped at 50) and merged into the encrypted vault on the next unlock; the persisted history keeps the last 500 entries per vault.
6.  **Advanced Actions:** "Export Vault" and "Delete Vault" buttons (deletion requires typing the exact Phase 0 as confirmation; corrupted vaults use a simple confirmation).

---

## 9. Technical and Operational Constraints
- **Architecture:** Single Page Application (SPA) compiled into a single `.html` file.
- **Dependencies:** No external libraries. Uses native APIs: `crypto.subtle` (PBKDF2, AES-GCM), `TextEncoder`, `localStorage`, and an inline Levenshtein algorithm.
- **Performance:** PBKDF2 runs with 600,000 iterations in a **Web Worker** (Blob, with fallback to the main thread), and can take up to 1 second on mobile devices — the interface stays responsive and the button shows "Verifying…" during the operation.
- **Cache Strategy:** Users are encouraged to bookmark the page or use "Save page as" to ensure offline availability.

---

## 10. Demo (fictional data)
The build also generates `dist/vault/demo.html`, a copy of the app that writes only to keys prefixed with `demo_app:` in `localStorage` — real `app:*` keys are never read or modified. If no demo data is saved, an embedded seed creates three fictional vaults (in `pt-BR` or `en-US`) with sample phases, history, and progress.

- `demo.html?reset=1` deletes only the `demo_app:*` keys and recreates the initial template.
- `demo.html?lang=en-US&reset=1` recreates the template with the English fictional data.
- The seed's dark theme and locale (`pt-BR` by default) are independent of the browser; the header selectors keep working.
- The demo vault passwords and phases are listed in [`docs/demo.md`](docs/demo.md).

## 11. Build and Tests
- **Single-command build:** `node scripts/build.js` (or `npm run build`) cleans `dist/` and generates:
  - `dist/index.html` + `dist/assets/<locale>/` — landing page (single-file HTML + localized prints);
  - `dist/vault/index.html` — the offline app;
  - `dist/vault/demo.html` — the demo with fictional data.
- **Tests:** `npm test` (Node 18+) uses the native `node --test` runner, with no runtime dependencies.
- The app CSS and JS lists are read from `src/css/styles.css` and the `<script>` tags in `src/index.html`; the build fails if any file in `src/js` or `src/css` is left unreferenced.
- The landing page content and tutorial example live in `src/landing/i18n/` and are validated by `scripts/build-landing.js` (called by `scripts/build.js`).
- The demo template is generated at build time (`scripts/demo-template.js`) using the app's own encryption and phase validation, so the fictional vaults pass the integrity check.

## 12. Deploy (Cloudflare Pages)
The build output in `dist/` is a static site ready for Cloudflare Pages:
- **Framework preset:** None
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Root directory:** repository root (default)
- **Production branch:** `main`
- **Node:** the default v3 build image (Node 22) works; the build only uses Node built-ins (Node 18+).

Routes: `/` serves the landing page, `/vault/` serves the app, and `/vault/demo.html` serves the demo. The landing and the app must share the same origin (e.g. `passcreative.lertsn.im`) to keep the existing `app:v:*` vaults in `localStorage` and the shared `app:locale`/`app:theme` preferences. Without a `404.html`, Cloudflare Pages falls back to the root `index.html` (the landing) for unknown routes.
