# CadenceLock Lite

Vanilla HTML5, CSS3, and ES6+ JavaScript keystroke dynamics authenticator using `performance.now()` and `localStorage` (no frameworks or external libraries).



## Features

- **Enrollment Mode:** 3 consecutive repetitions of a passphrase (default: `script wars 2026`), averaged via `averageProfiles()`, saved to `localStorage` (`cadenceLock_profile_v1`).
- **Unlock / Verification Mode:** Compares live keystroke intervals against the stored profile with an animated score meter (`animateScoreMeter()`) and `UNLOCKED` / `ACCESS DENIED` output.
- **Tolerance Slider:** Adjustable threshold (`40%–95%`) updating `#tolerance-value`, `#threshold-marker`, and bar match states.
- **Live Cadence Bars:** Animated expected vs. actual interval bars for each `c1 -> c2` pair.
- **Strict Input Hygiene:** Blocks `paste` and `drop`, ignores `event.repeat` and modifier/navigation keys, and pops/resets timestamps on `Backspace`.
- **Optional Features:** **Strict (ms)** vs. **Normalized Rhythm** toggle and last-5 **Attempt History** (`cadenceLock_history_v1`).

## Scoring Algorithm

`getIntervals()` computes consecutive deltas (`timestamps[i] - timestamps[i - 1]`). In Normalized mode, `normalizeIntervals()` divides each delta by the total sum. `calculateSimilarity()` averages per-pair scores:

```js
const diff = Math.abs(act[i] - exp[i]);
const denom = Math.max(exp[i], act[i], eps);
total += Math.max(0, 1 - diff / denom);
eps is 1 (Strict) or 0.0001 (Normalized), returned as a percentage (0.0–100.0).

 Questions
Question 01
handleSyncedKeydown() in app.js keeps timestamps synced with text:

if (e.repeat) return; drops held-key repeats.

IGNORED_KEYS and modifier checks (ctrlKey, metaKey, altKey) skip Shift and other non-character keys.

Backspace calls timestamps.pop() (or timestamps.length = 0 when the full input is selected).

Only e.key.length === 1 pushes performance.now().

JavaScript
function handleSyncedKeydown(e, timestamps, inputEl, onUpdate) {
  if (e.repeat) return;
  if (e.key === "Backspace") {
    const allSelected = inputEl.selectionStart === 0 && inputEl.selectionEnd === inputEl.value.length;
    if (allSelected) timestamps.length = 0;
    else if (timestamps.length > 0) timestamps.pop();
    setTimeout(onUpdate, 0);
    return;
  }
  if (IGNORED_KEYS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.length === 1) {
    timestamps.push(performance.now());
    setTimeout(onUpdate, 0);
  }
}
Question 02
For saved gap 200ms and actual 300ms in Strict mode: diff = 100, denom = 300, 1 - 100 / 300 = 0.6667 -> 66.7%. Dragging the tolerance slider does not change 66.7%; it changes the pass threshold (score >= threshold), marker position, and bar match/mismatch styling.

Checklist
[x] 3-rep custom passphrase enrollment persisted in localStorage

[x] performance.now() latencies ignoring event.repeat

[x] Paste blocked on enrollment and verification inputs

[x] Backspace and clear handled without off-by-one drift

[x] Configurable tolerance/threshold slider

[x] Visual cadence comparison bars

[x] Accessible unlocked/denied feedback with percentage

[x] Responsive, keyboard-accessible desktop layout

[x] (Optional) Normalized Rhythm vs. Strict Millisecond toggle

[x] (Optional) Attempt History log (last 5 attempts)

[ ] Zero console errors verified

[ ] Algorithm documented, media added, and live site deployed


