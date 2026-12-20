(() => {
  "use strict";

  const STORAGE_KEY = "cadenceLock_profile_v1";
  const HISTORY_KEY = "cadenceLock_history_v1";
  const REQUIRED_REPS = 3;

  const IGNORED_KEYS = new Set([
    "Shift", "Control", "Alt", "Meta", "CapsLock", "Tab",
    "Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
    "Home", "End", "PageUp", "PageDown", "Insert", "Delete",
    "Enter", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"
  ]);

  const state = {
    profile: loadJSON(STORAGE_KEY, null),
    history: loadJSON(HISTORY_KEY, []),
    enrollmentSamples: [],
    enrollTimestamps: [],
    verifyTimestamps: [],
    isNormalizedMode: false,
    scoreAnimFrame: null
  };

  const ui = {
    tabEnroll: document.getElementById("tab-enroll"),
    tabVerify: document.getElementById("tab-verify"),
    enrollPanel: document.getElementById("enroll-panel"),
    verifyPanel: document.getElementById("verify-panel"),
    profileStatus: document.getElementById("profile-status"),
    resetProfileBtn: document.getElementById("reset-profile-btn"),

    enrollForm: document.getElementById("enroll-form"),
    enrollTarget: document.getElementById("enroll-passphrase-target"),
    enrollInput: document.getElementById("enroll-input"),
    enrollHint: document.getElementById("enroll-hint"),
    enrollClearBtn: document.getElementById("enroll-clear-btn"),
    currentRepNum: document.getElementById("current-rep-num"),
    repDots: document.querySelectorAll(".rep-dot"),

    verifyForm: document.getElementById("verify-form"),
    verifyInput: document.getElementById("verify-input"),
    verifyHint: document.getElementById("verify-hint"),
    verifyClearBtn: document.getElementById("verify-clear-btn"),
    toleranceSlider: document.getElementById("tolerance-slider"),
    toleranceValue: document.getElementById("tolerance-value"),
    rhythmModeToggle: document.getElementById("rhythm-mode-toggle"),

    liveScoreReadout: document.getElementById("live-score-readout"),
    scoreFill: document.getElementById("score-fill"),
    thresholdMarker: document.getElementById("threshold-marker"),

    verifyResult: document.getElementById("verify-result"),
    resultTitle: document.getElementById("result-title"),
    resultScore: document.getElementById("result-score"),

    cadenceBars: document.getElementById("cadence-bars"),
    attemptHistoryList: document.getElementById("attempt-history")
  };

  const scoreTrack = ui.scoreFill ? ui.scoreFill.parentElement : null;

  // --- Storage ---
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors
    }
  }

  // --- Timing & Scoring ---
  function getIntervals(timestamps) {
    const deltas = [];
    for (let i = 1; i < timestamps.length; i++) {
      deltas.push(Number((timestamps[i] - timestamps[i - 1]).toFixed(2)));
    }
    return deltas;
  }

  function normalizeIntervals(intervals) {
    const total = intervals.reduce((sum, v) => sum + v, 0);
    if (total === 0) return intervals.map(() => 0);
    return intervals.map((v) => v / total);
  }

  function averageProfiles(samples) {
    const len = Math.min(...samples.map((s) => s.length));
    const avg = [];
    for (let i = 0; i < len; i++) {
      const sum = samples.reduce((acc, s) => acc + s[i], 0);
      avg.push(Number((sum / samples.length).toFixed(2)));
    }
    return avg;
  }

  function calculateSimilarity(expectedIntervals, actualIntervals, normalized = false) {
    const len = Math.min(expectedIntervals.length, actualIntervals.length);
    if (!len) return 0;

    const expSlice = expectedIntervals.slice(0, len);
    const actSlice = actualIntervals.slice(0, len);

    const exp = normalized ? normalizeIntervals(expSlice) : expSlice;
    const act = normalized ? normalizeIntervals(actSlice) : actSlice;
    const eps = normalized ? 0.0001 : 1;

    let total = 0;
    for (let i = 0; i < len; i++) {
      const diff = Math.abs(act[i] - exp[i]);
      const denom = Math.max(exp[i], act[i], eps);
      total += Math.max(0, 1 - diff / denom);
    }

    return Number(((total / len) * 100).toFixed(1));
  }

  // --- Hygiene & Feedback Helpers ---
  function setHint(el, msg, type = "") {
    el.textContent = msg;
    el.className = type ? `hint ${type}` : "hint";
  }

  function triggerShake(inputEl) {
    inputEl.classList.remove("shake");
    void inputEl.offsetWidth;
    inputEl.classList.add("shake");
  }

  function blockClipboard(e, inputEl, hintEl) {
    e.preventDefault();
    setHint(hintEl, "Paste/drop blocked! Type manually.", "error");
    triggerShake(inputEl);
  }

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

  // --- Score Meter Animation ---
  function syncThresholdMarker() {
    const val = Number(ui.toleranceSlider.value);
    ui.toleranceValue.textContent = `${val}%`;
    if (ui.thresholdMarker) {
      ui.thresholdMarker.style.left = `${val}%`;
      ui.thresholdMarker.title = `Threshold: ${val}%`;
    }
  }

  function resetScoreMeter() {
    cancelAnimationFrame(state.scoreAnimFrame);
    if (ui.liveScoreReadout) {
      ui.liveScoreReadout.textContent = "0.0%";
      ui.liveScoreReadout.classList.remove("pass", "fail", "pulse");
    }
    if (ui.scoreFill) {
      ui.scoreFill.style.width = "0%";
      ui.scoreFill.classList.remove("fail");
    }
    if (scoreTrack) {
      scoreTrack.setAttribute("aria-valuenow", "0");
    }
  }

  function animateScoreMeter(targetScore, threshold, isFinal = false) {
    cancelAnimationFrame(state.scoreAnimFrame);
    if (!ui.liveScoreReadout || !ui.scoreFill) return;

    const startScore = parseFloat(ui.liveScoreReadout.textContent) || 0;
    const duration = 560;
    const startTime = performance.now();
    const passed = targetScore >= threshold;

    if (scoreTrack) {
      scoreTrack.setAttribute("aria-valuenow", String(Math.round(targetScore)));
    }

    ui.scoreFill.classList.toggle("fail", isFinal && !passed);
    ui.liveScoreReadout.classList.toggle("pass", isFinal && passed);
    ui.liveScoreReadout.classList.toggle("fail", isFinal && !passed);

    ui.liveScoreReadout.classList.remove("pulse");
    void ui.liveScoreReadout.offsetWidth;
    ui.liveScoreReadout.classList.add("pulse");

    function step(now) {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startScore + (targetScore - startScore) * eased;

      ui.liveScoreReadout.textContent = `${current.toFixed(1)}%`;
      ui.scoreFill.style.width = `${Math.min(100, Math.max(0, current)).toFixed(1)}%`;

      if (progress < 1) {
        state.scoreAnimFrame = requestAnimationFrame(step);
      }
    }

    state.scoreAnimFrame = requestAnimationFrame(step);
  }

  // --- UI Renderers ---
  function updateProfileUI() {
    if (state.profile && state.profile.passphrase && state.profile.intervals?.length) {
      ui.profileStatus.textContent = `Enrolled: "${state.profile.passphrase}" (${state.profile.intervals.length} gaps)`;
      ui.profileStatus.className = "status-pill enrolled";
      ui.resetProfileBtn.hidden = false;
    } else {
      ui.profileStatus.textContent = "No rhythm profile saved";
      ui.profileStatus.className = "status-pill not-enrolled";
      ui.resetProfileBtn.hidden = true;
    }
  }

  function updateRepDots() {
    ui.repDots.forEach((dot, idx) => {
      dot.classList.toggle("done", idx < state.enrollmentSamples.length);
    });
    ui.currentRepNum.textContent = String(
      Math.min(state.enrollmentSamples.length + 1, REQUIRED_REPS)
    );
  }

  function renderCadenceBars(text, expectedIntervals, actualIntervals) {
    const expLen = expectedIntervals ? expectedIntervals.length : 0;
    const actLen = actualIntervals.length;

    if (!expLen && !actLen) {
      ui.cadenceBars.innerHTML = `<p class="empty-state">Start typing to view inter-key timing bars.</p>`;
      return;
    }

    const count = Math.max(expLen, actLen);
    const maxVal = Math.max(...(expectedIntervals || []), ...actualIntervals, 250);
    const thresholdRatio = Number(ui.toleranceSlider.value) / 100;
    const frag = document.createDocumentFragment();

    for (let i = 0; i < count; i++) {
      const c1 = text[i] === " " ? "␣" : text[i] || "?";
      const c2 = text[i + 1] === " " ? "␣" : text[i + 1] || "?";
      const exp = expectedIntervals ? expectedIntervals[i] ?? null : null;
      const act = actualIntervals[i] ?? null;

      let matchClass = "match";
      if (exp !== null && act !== null) {
        const pairScore = Math.max(0, 1 - Math.abs(act - exp) / Math.max(exp, act, 1));
        if (pairScore < thresholdRatio) matchClass = "mismatch";
      }

      const expPct = exp !== null ? Math.min(100, (exp / maxVal) * 100) : 0;
      const actPct = act !== null ? Math.min(100, (act / maxVal) * 100) : 0;

      const row = document.createElement("div");
      row.className = "bar-row";
      row.innerHTML = `
        <span class="pair-label">${c1} → ${c2}</span>
        <div class="bar-tracks">
          ${exp !== null ? `<div class="track"><div class="fill expected" style="width:${expPct.toFixed(1)}%"></div></div>` : ""}
          ${act !== null ? `<div class="track"><div class="fill actual ${matchClass}" style="width:${actPct.toFixed(1)}%"></div></div>` : ""}
        </div>
        <span class="bar-values">
          ${exp !== null ? `E:${Math.round(exp)}ms` : ""}${exp !== null && act !== null ? "<br>" : ""}${act !== null ? `A:${Math.round(act)}ms` : ""}
        </span>
      `;
      frag.appendChild(row);
    }

    ui.cadenceBars.innerHTML = "";
    ui.cadenceBars.appendChild(frag);
  }

  function renderHistory() {
    if (!state.history.length) {
      ui.attemptHistoryList.innerHTML = `<li class="empty-state">No unlock attempts recorded yet.</li>`;
      return;
    }

    ui.attemptHistoryList.innerHTML = state.history
      .map(
        (item) => `
          <li class="history-item ${item.unlocked ? "ok" : "fail"}">
            <span>${item.time} · ${item.mode}</span>
            <span>${item.score}%</span>
            <span class="badge-status">${item.unlocked ? "UNLOCKED" : "DENIED"}</span>
          </li>
        `
      )
      .join("");
  }

  function switchMode(mode) {
    const isEnroll = mode === "enroll";
    ui.tabEnroll.classList.toggle("active", isEnroll);
    ui.tabEnroll.setAttribute("aria-selected", String(isEnroll));
    ui.tabVerify.classList.toggle("active", !isEnroll);
    ui.tabVerify.setAttribute("aria-selected", String(!isEnroll));
    ui.enrollPanel.hidden = !isEnroll;
    ui.verifyPanel.hidden = isEnroll;
    ui.verifyResult.hidden = true;
    if (isEnroll) resetScoreMeter();
  }

  // --- Events ---
  ui.tabEnroll.addEventListener("click", () => switchMode("enroll"));
  ui.tabVerify.addEventListener("click", () => switchMode("verify"));

  ui.resetProfileBtn.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY);
    state.profile = null;
    state.enrollmentSamples = [];
    state.enrollTimestamps = [];
    state.verifyTimestamps = [];
    ui.enrollInput.value = "";
    ui.verifyInput.value = "";
    ui.verifyResult.hidden = true;
    resetScoreMeter();
    updateRepDots();
    updateProfileUI();
    renderCadenceBars("", null, []);
    setHint(ui.enrollHint, "Profile cleared. Enroll a new rhythm.");
  });

  [
    [ui.enrollTarget, ui.enrollHint],
    [ui.enrollInput, ui.enrollHint],
    [ui.verifyInput, ui.verifyHint]
  ].forEach(([inputEl, hintEl]) => {
    inputEl.addEventListener("paste", (e) => blockClipboard(e, inputEl, hintEl));
    inputEl.addEventListener("drop", (e) => blockClipboard(e, inputEl, hintEl));
  });

  ui.enrollInput.addEventListener("keydown", (e) => {
    handleSyncedKeydown(e, state.enrollTimestamps, ui.enrollInput, () => {
      if (ui.enrollInput.value.length === 0) state.enrollTimestamps = [];
      renderCadenceBars(ui.enrollInput.value, null, getIntervals(state.enrollTimestamps));
    });
  });

  ui.verifyInput.addEventListener("keydown", (e) => {
    handleSyncedKeydown(e, state.verifyTimestamps, ui.verifyInput, () => {
      if (ui.verifyInput.value.length === 0) {
        state.verifyTimestamps = [];
        resetScoreMeter();
      }
      const actual = getIntervals(state.verifyTimestamps);
      renderCadenceBars(
        ui.verifyInput.value,
        state.profile ? state.profile.intervals : null,
        actual
      );
      if (state.profile && actual.length > 0) {
        const previewScore = calculateSimilarity(
          state.profile.intervals,
          actual,
          state.isNormalizedMode
        );
        animateScoreMeter(previewScore, Number(ui.toleranceSlider.value), false);
      }
    });
  });

  ui.enrollClearBtn.addEventListener("click", () => {
    ui.enrollInput.value = "";
    state.enrollTimestamps = [];
    ui.enrollInput.focus();
    renderCadenceBars("", null, []);
  });

  ui.verifyClearBtn.addEventListener("click", () => {
    ui.verifyInput.value = "";
    state.verifyTimestamps = [];
    ui.verifyResult.hidden = true;
    resetScoreMeter();
    ui.verifyInput.focus();
    renderCadenceBars("", state.profile ? state.profile.intervals : null, []);
  });

  ui.toleranceSlider.addEventListener("input", () => {
    syncThresholdMarker();
    if (state.profile) {
      renderCadenceBars(
        ui.verifyInput.value || state.profile.passphrase,
        state.profile.intervals,
        getIntervals(state.verifyTimestamps)
      );
    }
  });

  ui.rhythmModeToggle.addEventListener("click", () => {
    state.isNormalizedMode = !state.isNormalizedMode;
    ui.rhythmModeToggle.setAttribute("aria-pressed", String(state.isNormalizedMode));
    ui.rhythmModeToggle.textContent = state.isNormalizedMode ? "Normalized Rhythm" : "Strict (ms)";
  });

  // CAPTURE ATTEMPT
  ui.enrollForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const target = ui.enrollTarget.value;
    const typed = ui.enrollInput.value;

    if (target.length < 4) {
      setHint(ui.enrollHint, "Target passphrase must be at least 4 characters.", "error");
      triggerShake(ui.enrollTarget);
      return;
    }

    if (typed !== target) {
      setHint(ui.enrollHint, "Text mismatch! Type the exact passphrase.", "error");
      triggerShake(ui.enrollInput);
      ui.enrollInput.value = "";
      state.enrollTimestamps = [];
      return;
    }

    const intervals = getIntervals(state.enrollTimestamps);
    if (!intervals.length) {
      setHint(ui.enrollHint, "Please type manually so timing is captured.", "error");
      return;
    }

    state.enrollmentSamples.push(intervals);
    ui.enrollInput.value = "";
    state.enrollTimestamps = [];
    updateRepDots();

    if (state.enrollmentSamples.length < REQUIRED_REPS) {
      const left = REQUIRED_REPS - state.enrollmentSamples.length;
      setHint(ui.enrollHint, `Attempt ${state.enrollmentSamples.length} captured! ${left} more needed.`, "success");
      ui.enrollInput.focus();
      return;
    }

    state.profile = {
      passphrase: target,
      intervals: averageProfiles(state.enrollmentSamples),
      createdAt: new Date().toISOString()
    };
    saveJSON(STORAGE_KEY, state.profile);
    state.enrollmentSamples = [];
    updateRepDots();
    updateProfileUI();
    renderCadenceBars(state.profile.passphrase, state.profile.intervals, []);
    setHint(ui.enrollHint, "Profile saved! Switched to Unlock / Verify.", "success");
    switchMode("verify");
    ui.verifyInput.focus();
  });

  // UNLOCK / VERIFY
  ui.verifyForm.addEventListener("submit", (e) => {
    e.preventDefault();

    if (!state.profile || !state.profile.intervals?.length) {
      setHint(ui.verifyHint, "Enroll a rhythm profile first (3 attempts).", "error");
      return;
    }

    const typed = ui.verifyInput.value;
    const threshold = Number(ui.toleranceSlider.value);

    if (typed !== state.profile.passphrase) {
      setHint(ui.verifyHint, "Wrong passphrase text.", "error");
      triggerShake(ui.verifyInput);
      animateScoreMeter(0, threshold, true);
      ui.verifyResult.hidden = false;
      ui.verifyResult.className = "result-banner denied";
      ui.resultTitle.textContent = "ACCESS DENIED — Text Mismatch";
      ui.resultScore.textContent = "0%";
      return;
    }

    const actualIntervals = getIntervals(state.verifyTimestamps);
    const score = calculateSimilarity(
      state.profile.intervals,
      actualIntervals,
      state.isNormalizedMode
    );
    const unlocked = score >= threshold;

    renderCadenceBars(typed, state.profile.intervals, actualIntervals);
    animateScoreMeter(score, threshold, true);

    ui.verifyResult.hidden = false;
    ui.verifyResult.className = `result-banner ${unlocked ? "unlocked" : "denied"}`;
    ui.resultTitle.textContent = unlocked
      ? "UNLOCKED — Rhythm Matched"
      : "ACCESS DENIED — Rhythm Mismatch";
    ui.resultScore.textContent = `${score}% (Req: ${threshold}%)`;
    setHint(
      ui.verifyHint,
      unlocked ? "Welcome back!" : "Try matching your saved rhythm.",
      unlocked ? "success" : "error"
    );

    state.history.unshift({
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      score,
      unlocked,
      mode: state.isNormalizedMode ? "Normalized" : "Strict"
    });
    state.history = state.history.slice(0, 5);
    saveJSON(HISTORY_KEY, state.history);
    renderHistory();

    ui.verifyInput.value = "";
    state.verifyTimestamps = [];
  });

  // Init
  syncThresholdMarker();
  updateProfileUI();
  updateRepDots();
  renderHistory();
  if (state.profile) {
    renderCadenceBars(state.profile.passphrase, state.profile.intervals, []);
  }
})();