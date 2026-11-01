# PassCreatIve Security and Reliability Audit

Date: 2026-10-29
Branch: `misc/security-audit`

## What this repo does

PassCreatIve is a single-file, offline password-training SPA in plain JavaScript. It stores a mnemonic chain (Fase 0 story, XOR-obfuscated intermediate phases, and an AES-GCM vault) in `localStorage`. The final password is the PBKDF2/AES-GCM key and is not stored. A day-based schedule advances Steps. Backup export/import is sealed with the password and an HMAC token.

There is no server, no money flow, and no background job. The expected load is one person, one browser tab, one small vault per origin, with a 600k-iteration PBKDF2 (roughly 0.2-1 s) per attempt. The only shared state is `localStorage`; concurrency is same-tab async plus the rare second tab.

## Scope read

- `README.md`, `codebase_index.md`, `scripts/build.js`
- `src/index.html`
- All modules in `src/js/`: `storage.js`, `crypto.js`, `worker.js`, `similarity.js`, `schedule.js`, `services.js`, `services-unlock.js`, `ui-core.js`, `ui-modals.js`, `ui-render.js`, `ui-events.js`, `main.js`
- `dist/index.html` was compared against a fresh build and was in sync at audit time
- No tests, `package.json`, or CI existed

CSS was only partly reviewed (modal/loading sections). The app was not run in a browser during the audit.

## Findings

### Must fix

1. **A correct final password can be refused as a "near match"** - `services-unlock.js:35-50`, creation rule `services.js:103-118`.
   Decryption was skipped when an earlier phase scored 75-80% and tied or beat the last intermediate. Creation allows this state, so a valid vault could be permanently unopenable with its real password.

2. **Two saves were fired without waiting; re-lock exposed phases and capped tries at 3** - `ui-events.js:328-345`, `services-unlock.js:157-172`.
   `handleRelock` and the step-penalty path did not await `saveMeta`. The immediate render read the old meta, showing every intermediate phase after "Bloquear" and engaging the 3-try cap early. The penalty UI also showed the old Step.

3. **Storage write failures were swallowed; success was shown anyway** - `storage.js:27-49`, `services.js:157-160`, `services-unlock.js:247-249,370-373`.
   `saveMeta` ended with `.catch(() => {})`. Create/import could write the keys and fail to write meta while still showing a success message. Reload then produced an orphaned vault or an integrity failure.

### Should fix

4. **Day math mixed UTC and local time; two failures on the same evening could count as two days** - `schedule.js:29-31,55-59,83`, `services-unlock.js:126-139`.
   In Brazil (UTC-3), attempts at 20:00 and 22:00 on the same local day stored different dates and triggered the consecutive-failure penalty. Vaults created near midnight also delayed the first advance by roughly 38 hours.

5. **Corruption handling had two dead ends** - `main.js:40-50`, `storage.js:13-21`, `ui-events.js:52-58`.
   Invalid meta JSON with the other keys present opened the normal setup screen with no warning. After the warning path, creating a new vault left `corruptedVault` true, so the user stayed stuck on setup until reload.

6. **Async buttons were not serialized; a double-click could apply the penalty twice** - `ui-events.js:70-85,286-324`, `ui-modals.js:6-24`.
   Surrender, delete, export, and setup could run twice; `showConfirm` added a listener pair per call. Double-clicking "Desistir" ran `revealIntermediatePhases` twice. Surrender could also race an in-flight attempt.

7. **History fields from the decrypted vault were inserted unescaped** - `ui-render.js:201-229`.
   `entry.newStep`, `entry.attemptCount`, and `entry.phaseMatched` were placed in `innerHTML`. A crafted backup could carry HTML/script in `stepLog`.

8. **Backup/local format had no version, no stored KDF parameters, and no shape validation on import** - `services-unlock.js:269-301,336-375`, `crypto.js:4`.
   Changing `PBKDF2_ITERATIONS` would make every existing vault and backup fail. Import accepted decryptable data without checking counts or types.

9. **Failures and surrender were never saved to history** - `services-unlock.js:239-243`, `services.js:193-201`.
   Attempts lived only in `window._sessionLog` and were merged into the vault only on a successful unlock. After surrender, there was no unlock left and reload cleared the log.

10. **No tests for the unlock decision, the schedule, or the backup parser** - no `tests/`, no `package.json`, no CI.

11. **Successful unlock derived the same key twice** - `ui-events.js:94-99`, `services-unlock.js:251-267`.
    `attemptCombined` had already decrypted the vault, then `handleAttempt` called `loadVaultDecrypted` for a second 600k PBKDF2. The fallback could also drop `exportToken`, breaking Export.

### Nice to have

12. **README overclaimed the integrity check and the password memory rule** - `storage.js:51-73`, `README.md:7,124`, `ui-core.js:6`.
    The unkeyed SHA-256 is a corruption check, not authentication, and `sessionPassword` holds the final password in memory while unlocked.

13. **Build lists were duplicated in three places** - `scripts/build.js:24-48`, `src/index.html:277-288`, `src/css/styles.css:6-12`.
    The current `dist` matched, but adding a file to only one list could silently omit it from the shipped single file.

14. **Two tabs could overwrite each other's Step state** - `storage.js:25-32`.
    Saves were serialized only inside one tab; there was no `storage` event listener.

15. **Stale plans and missing build instructions** - `docs/Structure.md:211-266`, `docs/UXImprovement1.md:84-111`, `codebase_index.md:27-29`.
    The plans describe removed functions and a 75% release threshold; the README did not include the build command.

16. **Paste was blocked and modals were not keyboard dialogs** - `ui-render.js:303-311`, `ui-modals.js:92-95`, `index.html:20-79`.
    Password managers could not paste the confirmation phrase, and keyboard focus could leave the modal.

17. **Small dead code and a leftover "Bloquear" button** - `services.js:132-133,162`, `services-unlock.js:251-257`, `ui-render.js:158-173`, `ui-render.js:17-23`, `ui-events.js:264-282`.
    `persona` and unused success/create returns, a dead final-card branch, and the header re-lock button remaining after deleting an unlocked vault.

## Verdict

The crypto boundary is sound for a local-only trainer: AES-GCM, random IV/salt, 600k PBKDF2, sealed backups, and escaped phase rendering. The state machine and persistence were not. Fixing the Must items was required before trusting a real vault.

## Lean result

Roughly 25 lines of app code can be deleted with no dependency changes. The two stale plan documents add about 600 lines if deleted; they were marked historical instead.

## Not checked

- The app was not run in a browser; worker behavior on `file://`, Safari/Firefox support, mobile layout, and real PBKDF2 timings were not verified.
- No tests or performance measurements existed at audit time.
- CSS was only partly read and not visually reviewed.
- `docs/Structure.md` and `docs/UXImprovement1.md` were only partly read.
- The untracked `docs/security-audit/gerar_relatorio.py` report generator and screenshots were not audited.
- Git history was only checked with the last 20 commits and status, not a full secret scan.
