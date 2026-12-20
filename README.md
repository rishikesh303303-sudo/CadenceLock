# CadenceLock Lite

A biometric-style keystroke dynamics authenticator that runs entirely in the browser. Users enroll a passphrase rhythm across three repetitions and verify subsequent attempts by matching inter-key timing intervals, not just text. Built with vanilla HTML, CSS and JavaScript: no frameworks, no math libraries, no build step, no backend.

**Live demo:** https://\<your-username\>.github.io/\<repo-name\>/

## Screenshots

I created a screenshots/ folder in this repository and uploaded all project screenshots there (dashboard, search, filter and jump to latest).


## Contents

- [Features](#features)
- [Getting started](#getting-started)
- [Controls](#controls)
- [Technical details](#technical-details)
- [Persistence schema](#persistence-schema)
- [Answers to the project questions](#answers-to-the-project-questions)
- [Testing checklist](#testing-checklist)
- [Project structure](#project-structure)
- [Known limitations](#known-limitations)
- [Tech](#tech)

## Features

### Required checkpoints

- **Enrollment and verification workspace.** Enroll a custom passphrase (default: `script wars 2026`) across 3 consecutive repetitions to compute an average inter-key latency profile, then verify live attempts against a configurable tolerance slider (40% to 95%).
- **High-resolution timing engine.** Uses `performance.now()` instead of `Date.now()` to capture inter-key flight times and computes deterministic similarity scores with an animated progress meter and threshold marker.
- **Strict input hygiene and persistence.** Blocks paste and drop, ignores held-down key repeats (`event.repeat`), skips non-character/modifier keys, pops or resets timestamps on Backspace, and persists profiles in `localStorage`.

### Extra features

- **Live Visual Cadence Comparison.** Staggered, shimmering expected vs. actual interval bars for each `c1 -> c2` character pair, colored as match or mismatch against the current tolerance slider.
- **Scoring mode toggle.** Switch between Strict (ms) mode and Normalized Rhythm mode (relative typing speed).
- **Attempt History.** Persists and displays the last 5 unlock attempts with timestamp, mode, similarity score, and status.
- **Claymorphism UI.** Full-screen light cream theme with 3D extrusive buttons, intrusive inset input fields, kinetic header typography, and responsive desktop/mobile layout.

## Getting started

No installation is needed. Open `index.html` in any modern browser, or serve the folder with a static server such as the VS Code Live Server extension.

To deploy, push the files to a GitHub repository and enable **Settings -> Pages -> Deploy from branch (main, root)**.

## Controls

| Action | How |
| --- | --- |
| Enroll rhythm | Type the target passphrase 3 times in Enrollment mode, then press Enter or click **Capture Attempt** |
| Clear input & timing | Click **Clear** or select all and press Backspace |
| Fix a typo | Press Backspace to pop the last character timestamp |
| Verify rhythm | Switch to **Unlock / Verify**, type the passphrase, and press Enter or click **Unlock / Verify** |
| Adjust strictness | Drag the **Tolerance Threshold** slider (40%-95%) |
| Switch scoring mode | Toggle between **Strict (ms)** and **Normalized Rhythm** |
| Reset profile | Click **Reset Profile** in the status strip |

Clipboard paste and drop are blocked on both enrollment and verification inputs.

## Technical details

All runtime state lives in one object:

```js
const state = {
  profile: loadJSON(STORAGE_KEY, null),
  history: loadJSON(HISTORY_KEY, []),
  enrollmentSamples: [],
  enrollTimestamps: [],
  verifyTimestamps: [],
  isNormalizedMode: false,
  scoreAnimFrame: null
};
```

- `enrollTimestamps` and `verifyTimestamps` store raw `performance.now()` values aligned with printable characters.
- `getIntervals(timestamps)` computes consecutive deltas: `timestamps[i] - timestamps[i - 1]`.
- `averageProfiles(samples)` averages the 3 enrollment interval arrays into one baseline profile.
- `calculateSimilarity(expectedIntervals, actualIntervals, normalized)` slices both arrays to their shared length and averages per-pair scores using `1 - |actual - expected| / max(expected, actual, eps)` clamped at 0.

## Persistence schema

`localStorage` entries (`cadenceLock_profile_v1` and `cadenceLock_history_v1`) use JSON:

```json
{
  "passphrase": "script wars 2026",
  "intervals": [142.5, 118.2, 165.0],
  "createdAt": "2026-12-20T03:12:00.000Z"
}
```

| Field | Meaning |
| --- | --- |
| `passphrase` | Enrolled target string (minimum 4 characters) |
| `intervals` | Averaged inter-key latency deltas in milliseconds across 3 repetitions |
| `createdAt` | ISO timestamp when the profile was saved |

## Answers to the project questions

### Question 01: typing 5 letters, hitting Backspace twice, then holding Shift for a capital letter

`handleSyncedKeydown()` in `app.js` keeps timestamps synced with the visible text in four steps:

1. `if (e.repeat) return;` drops auto-repeat events while Shift or any key is held down.
2. `IGNORED_KEYS` plus `e.ctrlKey || e.metaKey || e.altKey` ignores Shift and other non-printable/modifier keys so they never push a timestamp.
3. On Backspace, if the full input is selected (`selectionStart === 0 && selectionEnd === value.length`), `timestamps.length = 0` clears it; otherwise `timestamps.pop()` removes the last entry (5 -> 4 -> 3).
4. Only `e.key.length === 1` pushes `performance.now()`, so the capital letter adds one timestamp (3 -> 4).

```js
function handleSyncedKeydown(e, timestamps, inputEl, onUpdate) {
  if (e.repeat) return;

  if (e.key === "Backspace") {
    const allSelected =
      inputEl.selectionStart === 0 &&
      inputEl.selectionEnd === inputEl.value.length;

    if (allSelected) {
      timestamps.length = 0;
    } else if (timestamps.length > 0) {
      timestamps.pop();
    }
    setTimeout(onUpdate, 0);
    return;
  }

  if (IGNORED_KEYS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) {
    return;
  }

  if (e.key.length === 1) {
    timestamps.push(performance.now());
    setTimeout(onUpdate, 0);
  }
}
```

### Question 02: saved gap 200ms vs. actual 300ms, and the tolerance slider

In Strict mode (`calculateSimilarity([200], [300], false)`):

- `diff = |300 - 200| = 100`
- `denom = max(200, 300, 1) = 300`
- `pairScore = max(0, 1 - 100 / 300) = 0.6667` -> **66.7%**

Dragging `#tolerance-slider` does **not** recalculate the 66.7% similarity score. It changes the pass/fail threshold (`score >= threshold`), moves `#threshold-marker`, updates `#tolerance-value`, and re-evaluates match vs. mismatch styling on the cadence bars (so 66.7% unlocks at 60% and is denied at 70%).

## Testing checklist

- [x] Allow users to enroll a custom passphrase across 3 successful repetitions and persist the rhythm profile in `localStorage`
- [x] Capture inter-keystroke latencies using `performance.now()` while ignoring `event.repeat` events
- [x] Block pasting into both enrollment and verification inputs
- [x] Handle Backspace and clearing the input without corrupting the timestamp array or causing off-by-one errors
- [x] Provide a configurable tolerance/threshold slider that updates verification strictness
- [x] Display a visual cadence comparison (expected vs. actual beat bars) after or during each attempt
- [x] Display clear, accessible unlocked/denied feedback with a numeric similarity percentage
- [x] Ensure the layout is responsive and keyboard-accessible across desktop screen sizes
- [x] (Optional) Add a toggle between Normalized Rhythm Mode (relative speed) and Strict Millisecond Mode
- [x] (Optional) Add an "Attempt History" log showing the last 5 unlock attempts and their rhythm match scores
- [ ] Validate the HTML, CSS, and JS code with zero console errors
- [ ] Document how your similarity algorithm works, include screenshots or a short screen recording in the README, and deploy the live site

## Project structure

```text
cadencelock-lite/
├── index.html
├── style.css
├── app.js
└── screenshots/
```

## Known limitations

- Passphrase verification requires an exact character match before rhythm scoring is granted.
- Interval comparison slices to the minimum shared length if an attempt's length differs from the enrolled profile.
- Profiles and attempt history are stored locally in `localStorage` with no server-side encryption or multi-device sync.
- Cadence bar labels show character pairs from the current input string, which can desync if a user edits in the middle with arrow keys.

## Tech

Vanilla HTML5, CSS3 and ES6+. Timing uses the Performance API (`performance.now()`). Persistence uses `localStorage`. There are no external dependencies.
