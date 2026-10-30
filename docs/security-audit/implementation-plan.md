# Security Audit Implementation Plan

Source audit: `docs/security-audit/README.md`
Branch: `misc/security-audit`

## Rules

- Keep the fixes small and in the existing layering. No new runtime dependency.
- Every non-trivial decision gets a regression test using Node's built-in `node:test`.
- Run `node scripts/build.js` and the test suite before each commit.
- Commit one phase at a time with Conventional Commits.

## Phase 1 - Must fix

- [ ] Always try to decrypt the final password before treating an input as training.
  - Remove `needsDecrypt`; a failed decrypt is the only reason to fall back to training.
  - Update the README model (section 4).
  - Regression test: earlier phase at 76.9% and last intermediate at 76.9% still calls decrypt.
- [ ] Await every `saveMeta` call that is followed by a render.
  - Make `handleRelock` async and await the save.
  - Await the save after a step penalty.
  - Remove the cap side effect from `getRemainingAttempts`; engage the cap when the last intermediate is released.
  - Regression test: re-lock leaves `maxUnlockedPhase = 0` and the counter at 10.
- [ ] Stop swallowing storage write errors.
  - Keep the save chain alive but return the real rejection to the caller.
  - Create/import must not show success after a failed meta write.
  - Regression test: a throwing `localStorage.setItem` rejects `saveMeta`.

Acceptance: a valid vault can always be opened with its password; "Bloquear" hides phases and keeps the normal attempt pool; storage failures are visible.

Commit: `fix(security): fix unlock detection, relock state and storage errors`

## Phase 2 - Should fix

- [ ] Use local calendar dates for the schedule and consecutive-failure checks.
  - Add one local `YYYY-MM-DD` helper and an `isYesterday` helper.
  - Compare calendar day numbers, not millisecond floors.
  - Make `todayStr`, `canAdvance`, and `getNextAdvanceDate` accept an optional clock for tests.
  - Regression test: 20:00 and 22:00 in UTC-3 are the same local day.
- [ ] Fix corruption recovery.
  - If meta is missing but phases/salt/vault exist, show the corruption warning.
  - Clear `corruptedVault` after a successful create.
  - Confirm before replacing existing keys.
  - Regression test: the storage helper reports leftover data.
- [ ] Serialize async UI actions.
  - Add one busy flag around attempt, surrender, setup, export, delete, and import.
  - Make `showConfirm` ignore a second concurrent call.
  - Regression test: a second surrender call is ignored.
- [ ] Persist attempt history.
  - Move session logs into a bounded `meta.attemptLog`.
  - Merge it into the vault on a successful unlock and clear it.
  - Remove `window._sessionLog`.
  - Regression test: a failed attempt remains in meta after a reload.
- [ ] Escape history details.
  - Use `escapeHtml(detail)` in `renderHistory`.
  - Regression test: an HTML payload in `newStep` is rendered as text.
- [ ] Version and validate the backup/local format.
  - Store `version` and `kdfIterations` in meta.
  - Add a `v2` backup header with iterations; keep reading the old format as 600k.
  - Validate `fases`, `meta`, and `vault` shapes and the phase count before writing.
  - Tests: v2 parse, legacy parse, malformed import rejection.
- [ ] Reuse the decrypted vault after a successful unlock.
  - Return `vault` from `applyUnlockSuccess`; remove `loadVaultDecrypted`.
  - Test: the success path calls decrypt once.
- [ ] Add the test harness.
  - `package.json` with `npm test` -> `node --test`.
  - Small VM-based tests for the pure/browser files; no runtime dependency.

Acceptance: the schedule and penalty follow local days; failures survive a reload; a malformed backup cannot break the app; a correct unlock derives once; the suite is green.

Commit: `fix(security): correct schedule, recovery, history and backup handling`

## Phase 3 - Nice to have

- [ ] Correct README claims.
  - Call `integrity` a corruption check, not authentication.
  - Say the password is held in memory only while unlocked.
- [ ] Derive the build lists from source.
  - Read script tags from `index.html` and imports from `styles.css`.
  - Remove the hardcoded JS/CSS lists.
- [ ] Handle external storage changes.
  - Add a `storage` listener that re-locks and re-renders.
- [ ] Mark old plans as historical and document build/test.
  - Add a header to `docs/Structure.md` and `docs/UXImprovement1.md`.
  - Fix the `main.js` path in `codebase_index.md`.
  - Add Build/Test sections to `README.md`.
- [ ] Improve modal accessibility.
  - Remove the paste blockers on confirmation fields.
  - Add dialog roles, labels, Escape handling, focus trap, and focus restore.
- [ ] Delete dead code and stale UI.
  - Remove `persona`, unused returns, the dead final-card branch, and `loadVaultDecrypted`.
  - Hide the header "Bloquear" button when there is no vault.

Acceptance: docs match behavior; the build cannot silently omit a source file; a second tab cannot leave a stale unlocked view; keyboard users can use the modals; dead code is gone.

Commit: `chore(security): improve docs, build, storage events and accessibility`

## Verification

- `npm test` (or `node --test`) is green.
- `node scripts/build.js` succeeds and `dist/index.html` is rebuilt.
- The test matrix covers the original audit cases: valid password with earlier near-match, re-lock state, local-midnight date boundaries, storage rejection, malformed backup, and history escaping.
- No runtime dependencies added.
