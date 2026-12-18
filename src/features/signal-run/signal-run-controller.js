import {
  advanceRound,
  bankRound,
  comboMultiplier,
  createPausedRound,
  createRoundState,
  isRoundActive,
  resolveTap,
  resumePausedRound,
  runSummary,
  SIGNAL_RUN_HEAT_MAX,
} from "../../domain/signal-run.js";
import {
  applyRunToProgress,
  createDailySeed,
  createEmptyProfile,
  createEmptyStats,
  createGhostPace,
  equipUnlock,
  formatNumber,
  ghostProgress,
  goalForStreak,
  normalizeProfile,
  purchaseUnlock,
  UNLOCKS,
} from "../../domain/progression.js";
import {
  clearAllSignalRunData,
  clearSignalRunSession,
  loadSignalRunGame,
  saveSignalRunProfile,
  saveSignalRunSession,
  saveSignalRunStats,
} from "../../data/game-repository.js";
import { playCue, prepareAudio } from "../../services/audio-service.js";
import { vibrate } from "../../services/haptics-service.js";
import {
  downloadReminderFile,
  requestNotificationPermission,
} from "../../services/reminder-service.js";

const TICK_MS = 80;
const TIP_MS = 1600;

function element(id) {
  return document.querySelector(`#${id}`);
}

export function createSignalRunController({
  announce = () => {},
  showStorageError = () => {},
  now = Date.now,
  random = Math.random,
} = {}) {
  const elements = {
    main: element("game-main"),
    ready: element("signal-run-ready"),
    live: element("signal-run-live"),
    paused: element("signal-run-paused"),
    result: element("signal-run-result"),
    readyBest: element("game-ready-best"),
    readyLast: element("game-ready-last"),
    readyWave: element("game-ready-wave"),
    readyGoal: element("game-ready-goal"),
    readyGhost: element("game-ready-ghost"),
    readyCredits: element("game-ready-credits"),
    gridKey: element("ready-grid-key"),
    wave: element("signal-run-wave"),
    score: element("signal-run-score"),
    combo: element("signal-run-combo"),
    comboNote: element("signal-run-combo-note"),
    strikes: element("signal-run-strikes"),
    faults: element("signal-run-faults"),
    heatFill: element("signal-run-heat-fill"),
    heatValue: element("signal-run-heat-value"),
    fever: element("signal-run-fever"),
    tip: element("signal-run-tip"),
    grid: element("signal-run-grid"),
    ghostPace: element("signal-run-ghost-pace"),
    pausedWave: element("signal-run-paused-wave"),
    pausedScore: element("signal-run-paused-score"),
    resultKicker: element("signal-run-result-kicker"),
    resultTitle: element("signal-run-result-title"),
    finalScore: element("signal-run-final-score"),
    finalWave: element("signal-run-final-wave"),
    finalCombo: element("signal-run-final-combo"),
    finalAccuracy: element("signal-run-final-accuracy"),
    finalCredits: element("signal-run-final-credits"),
    record: element("signal-run-record"),
    nextGoal: element("signal-run-next-goal"),
    dailyGoal: element("daily-goal"),
    dailyStreak: element("daily-streak"),
    sideBest: element("signal-run-side-best"),
    sideLast: element("signal-run-side-last"),
    sideRuns: element("signal-run-side-runs"),
    sideWave: element("signal-run-side-wave"),
    shopCredits: element("shop-credits"),
    shopList: element("shop-list"),
    slot0: element("shop-equipped-0"),
    slot1: element("shop-equipped-1"),
    sound: element("signal-run-sound"),
    haptics: element("signal-run-haptics"),
    shake: element("signal-run-shake"),
    mute: element("signal-run-mute"),
  };
  const tiles = [...elements.grid.querySelectorAll("[data-tile-index]")];

  let phase = "ready";
  let round = null;
  let pausedSnapshot = null;
  let stats = createEmptyStats();
  let profile = createEmptyProfile();
  let daily = createDailySeed(now());
  let timerId = null;
  let tipTimerId = null;
  let pendingActions = 0;
  let roundFinalized = false;
  let initialized = false;
  let hitTimes = [];
  let tipFlags = { tap: false, charged: false, trap: false };

  function reportError(error, fallback) {
    showStorageError(error?.message || fallback);
  }

  function ensureDaily() {
    const next = createDailySeed(now());
    if (next.dateKey !== daily.dateKey) daily = next;
    return daily;
  }

  function currentGhostPace() {
    return profile.ghostPace.length ? profile.ghostPace : createGhostPace(daily.seed);
  }

  function reducedMotion() {
    return typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function showPhase() {
    elements.ready.hidden = phase !== "ready";
    elements.live.hidden = phase !== "live";
    elements.paused.hidden = phase !== "paused";
    elements.result.hidden = phase !== "result";
  }

  function renderRecords() {
    const best = stats.bestScore === null ? "—" : formatNumber(stats.bestScore);
    const last = stats.lastScore === null ? "—" : formatNumber(stats.lastScore);
    const deepest = stats.deepestWave > 0 ? String(stats.deepestWave) : "—";
    elements.readyBest.textContent = best;
    elements.readyLast.textContent = last;
    elements.readyWave.textContent = deepest;
    elements.sideBest.textContent = best;
    elements.sideLast.textContent = last;
    elements.sideRuns.textContent = String(stats.runsPlayed);
    elements.sideWave.textContent = deepest;
  }

  function renderDaily() {
    ensureDaily();
    elements.gridKey.textContent = daily.key;
    elements.dailyGoal.textContent = goalForStreak(profile.streak);
    elements.dailyStreak.textContent = `${profile.streak} days · ${profile.streakFreezes} freezes`;
    elements.readyGoal.textContent = goalForStreak(profile.streak);
    elements.readyCredits.textContent = formatNumber(profile.credits);
    elements.readyGhost.textContent = `Daily ghost · ${Math.floor(ghostProgress(currentGhostPace(), 60_000))} hits`;
  }

  function renderShop() {
    elements.shopCredits.textContent = formatNumber(profile.credits);
    elements.slot0.textContent = UNLOCKS.find((item) => item.id === profile.equipped[0])?.name || "Empty";
    elements.slot1.textContent = UNLOCKS.find((item) => item.id === profile.equipped[1])?.name || "Empty";
    elements.shopList.replaceChildren();
    for (const unlock of UNLOCKS) {
      const owned = profile.unlocks.includes(unlock.id);
      const equipped = profile.equipped.includes(unlock.id);
      const row = document.createElement("div");
      row.className = "shop-item";
      const name = document.createElement("span");
      name.textContent = unlock.name;
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.unlockId = unlock.id;
      button.dataset.action = owned ? "equip" : "buy";
      button.textContent = equipped ? "Equipped" : owned ? "Equip" : String(unlock.price);
      button.disabled = equipped || (!owned && profile.credits < unlock.price);
      button.setAttribute(
        "aria-label",
        `${unlock.name}: ${equipped ? "equipped" : owned ? "equip" : `${unlock.price} credits`}`,
      );
      row.append(name, button);
      elements.shopList.append(row);
    }
  }

  function renderSettings() {
    elements.sound.checked = profile.soundEnabled;
    elements.haptics.checked = profile.hapticsEnabled;
    elements.shake.checked = profile.shakeEnabled;
    elements.mute.textContent = profile.soundEnabled ? "Mute" : "Sound off";
    elements.mute.setAttribute("aria-pressed", String(!profile.soundEnabled));
  }

  function renderHud() {
    if (!round) return;
    const combo = round.combo;
    elements.wave.textContent = String(round.wave);
    elements.score.textContent = formatNumber(round.score);
    elements.combo.textContent = `×${comboMultiplier(combo)}`;
    elements.comboNote.textContent = `${combo} ${combo === 1 ? "hit" : "hits"}`;
    elements.strikes.textContent = `${round.strikes} / 3`;
    elements.faults.textContent = `${round.faults} faults`;
    elements.heatFill.style.transform = `scaleX(${(round.heat / SIGNAL_RUN_HEAT_MAX).toFixed(3)})`;
    elements.heatValue.textContent = String(round.heat);
    if (round.feverRemainingMs > 0) {
      elements.fever.hidden = false;
      elements.fever.textContent = `Prism ×2 · ${(round.feverRemainingMs / 1000).toFixed(1)}s`;
    } else {
      elements.fever.hidden = true;
    }
    elements.main.classList.toggle("is-fever", round.feverRemainingMs > 0);
    elements.ghostPace.textContent = `Ghost ${Math.floor(ghostProgress(currentGhostPace(), now() - round.startedAt))}`;
  }

  function renderGrid() {
    const interactive = phase === "live" && Boolean(round) && isRoundActive(round);
    for (const tile of tiles) {
      const index = Number(tile.dataset.tileIndex);
      const row = Math.floor(index / 3) + 1;
      const column = (index % 3) + 1;
      const isTarget = interactive && round.targetIndex === index;
      const isCharged = isTarget && round.chargedIndex === index;
      const isTrap = interactive && round.trapIndex === index;
      const isChain = isTarget && round.chainStage === 1;
      tile.disabled = !interactive;
      tile.classList.toggle("is-target", isTarget);
      tile.classList.toggle("is-charged", isCharged);
      tile.classList.toggle("is-trap", isTrap);
      const label = tile.querySelector(".tile-label");
      const mark = tile.querySelector(".tile-mark");
      if (isTrap) {
        label.textContent = "X";
        mark.hidden = true;
      } else if (isTarget) {
        label.textContent = isChain ? "2" : isCharged ? "3×" : "Tap";
        mark.hidden = false;
      } else {
        label.textContent = "";
        mark.hidden = false;
      }
      const description = isTrap
        ? "trap, do not tap"
        : isTarget
          ? `signal, tap now${isChain ? " twice" : ""}${isCharged ? ", triple points" : ""}`
          : "empty";
      tile.setAttribute("aria-label", `Row ${row}, column ${column}: ${description}`);
      tile.tabIndex = index === 0 ? 0 : -1;
    }
  }

  function showTip(key, text) {
    if (profile.onboardingDone || tipFlags[key]) return;
    tipFlags[key] = true;
    elements.tip.textContent = text;
    elements.tip.hidden = false;
    if (tipTimerId !== null) window.clearTimeout(tipTimerId);
    tipTimerId = window.setTimeout(() => {
      elements.tip.hidden = true;
      tipTimerId = null;
    }, TIP_MS);
    if (tipFlags.tap && tipFlags.charged && tipFlags.trap) {
      profile.onboardingDone = true;
      void saveSignalRunProfile(profile).catch((error) =>
        reportError(error, "Onboarding progress could not be saved."),
      );
    }
  }

  function renderTips() {
    if (phase !== "live" || !round || profile.onboardingDone) {
      elements.tip.hidden = true;
      return;
    }
    if (round.hits === 0) showTip("tap", "Tap the pulse");
    if (round.chargedIndex !== null && round.chargedIndex === round.targetIndex) {
      showTip("charged", "Lime pays 3×.");
    }
    if (round.trapIndex !== null) showTip("trap", "Black X costs a strike.");
  }

  function render() {
    showPhase();
    renderRecords();
    renderDaily();
    renderShop();
    renderSettings();
    if (phase === "live" || phase === "paused") {
      renderHud();
      if (phase === "paused" && pausedSnapshot) {
        elements.pausedWave.textContent = String(pausedSnapshot.wave);
        elements.pausedScore.textContent = formatNumber(pausedSnapshot.score);
      }
    } else {
      elements.main.classList.remove("is-fever");
      elements.fever.hidden = true;
    }
    renderGrid();
    renderTips();
  }

  function clearTimer() {
    if (timerId !== null) window.clearTimeout(timerId);
    timerId = null;
  }

  function scheduleTick() {
    clearTimer();
    if (phase !== "live") return;
    timerId = window.setTimeout(tick, TICK_MS);
  }

  function shake() {
    if (!profile.shakeEnabled || reducedMotion()) return;
    elements.main.classList.remove("is-shake");
    void elements.main.offsetWidth;
    elements.main.classList.add("is-shake");
    window.setTimeout(() => elements.main.classList.remove("is-shake"), 140);
  }

  function flashTile(index, className) {
    const tile = tiles[index];
    if (!tile) return;
    tile.classList.add(className);
    window.setTimeout(() => tile.classList.remove(className), 180);
  }

  function playFeedback(result) {
    if (result.feverStarted) {
      if (profile.soundEnabled) playCue("fever");
      vibrate("fever", profile.hapticsEnabled);
      return;
    }
    if (result.outcome === "hit" || result.outcome === "chain") {
      if (profile.soundEnabled) {
        if (result.outcome === "chain") playCue("chain", { combo: round.combo });
        else if (result.charged) playCue("charged");
        else if (result.cause === "perfect") playCue("perfect", { combo: round.combo });
        else playCue("hit", { combo: round.combo });
      }
      vibrate(result.outcome === "chain" ? "chain" : "hit", profile.hapticsEnabled);
      return;
    }
    if (result.outcome === "fault") {
      if (profile.soundEnabled) playCue("fault");
      vibrate("fault", profile.hapticsEnabled);
      return;
    }
    if (result.outcome === "strike") {
      if (profile.soundEnabled) playCue("strike");
      vibrate("strike", profile.hapticsEnabled);
      shake();
    }
  }

  function resultCopy(progress, summary) {
    const ghostHits = Math.floor(ghostProgress(currentGhostPace(), 60_000));
    if (summary.banked) return `Banked ${formatNumber(summary.score)}`;
    if (ghostHits > summary.hits) return `Ghost ${ghostHits} — you reached ${summary.hits}`;
    return `Three strikes at ${formatNumber(summary.score)}`;
  }

  async function finishRound() {
    if (!round || phase !== "live" || roundFinalized) return;
    roundFinalized = true;
    clearTimer();
    const summary = runSummary(round);
    const progress = applyRunToProgress(
      { stats, profile },
      { ...summary, hitTimes },
      now(),
    );
    stats = progress.stats;
    profile = progress.profile;
    phase = "result";
    elements.resultKicker.textContent = summary.banked ? "Banked" : "Run ended";
    elements.resultTitle.textContent = resultCopy(progress, summary);
    elements.finalScore.textContent = formatNumber(summary.score);
    elements.finalWave.textContent = String(summary.deepestWave);
    elements.finalCombo.textContent = String(summary.bestCombo);
    elements.finalAccuracy.textContent = `${Math.round(summary.accuracy * 100)}%`;
    elements.finalCredits.textContent = formatNumber(progress.credits);
    elements.record.hidden = !progress.isRecord;
    elements.nextGoal.textContent = goalForStreak(profile.streak);
    render();
    announce(summary.banked ? `Banked ${summary.score}.` : "Three strikes.");
    if (progress.isRecord && profile.soundEnabled) playCue("record");
    try {
      await Promise.all([
        saveSignalRunStats(stats),
        saveSignalRunProfile(profile),
        clearSignalRunSession(),
      ]);
    } catch (error) {
      reportError(error, "The Pulse Grid result could not be saved.");
    }
  }

  function tick() {
    timerId = null;
    if (phase !== "live" || !round) return;
    const current = now();
    const advanced = advanceRound(round, current, random);
    round = advanced.round;
    if (advanced.outcome !== "ignored" && advanced.outcome !== "hit") {
      playFeedback(advanced);
      if (advanced.cause === "charged") announce("Lime missed.");
      else if (advanced.cause === "chain") announce("Fault");
      else announce("Strike");
    }
    if (!isRoundActive(round)) {
      void finishRound();
      return;
    }
    render();
    scheduleTick();
  }

  async function beginRound() {
    if (pendingActions > 0 || !initialized) return;
    pendingActions += 1;
    clearTimer();
    ensureDaily();
    hitTimes = [];
    tipFlags = { tap: false, charged: false, trap: false };
    roundFinalized = false;
    pausedSnapshot = null;
    round = createRoundState({ now: now(), random });
    phase = "live";
    if (profile.soundEnabled) void prepareAudio();
    render();
    announce("Tap the pulse.");
    try {
      await clearSignalRunSession();
    } catch (error) {
      reportError(error, "The previous Pulse Grid session could not be cleared.");
    } finally {
      pendingActions -= 1;
    }
    scheduleTick();
  }

  async function pause(reason = "paused") {
    if (phase !== "live" || !round || pendingActions > 0) return;
    const snapshot = createPausedRound(round, now());
    if (!snapshot) {
      void finishRound();
      return;
    }
    clearTimer();
    pausedSnapshot = snapshot;
    phase = "paused";
    render();
    pendingActions += 1;
    try {
      await saveSignalRunSession(snapshot);
      announce(reason === "hidden" ? "Paused." : "Paused.");
    } catch (error) {
      reportError(error, "The paused Pulse Grid session could not be saved.");
    } finally {
      pendingActions -= 1;
    }
  }

  async function resume() {
    if (phase !== "paused" || !pausedSnapshot || pendingActions > 0) return;
    pendingActions += 1;
    try {
      await clearSignalRunSession();
      if (document.hidden) {
        await saveSignalRunSession(pausedSnapshot);
        return;
      }
      const resumed = resumePausedRound(pausedSnapshot, now());
      if (!resumed) {
        phase = "ready";
        pausedSnapshot = null;
        render();
        return;
      }
      round = resumed;
      pausedSnapshot = null;
      phase = "live";
      roundFinalized = false;
      if (profile.soundEnabled) void prepareAudio();
      render();
      announce("Resumed.");
      scheduleTick();
    } catch (error) {
      reportError(error, "The paused Pulse Grid session could not be resumed.");
    } finally {
      pendingActions -= 1;
    }
  }

  async function quitRound() {
    if (phase !== "paused" || !pausedSnapshot) return;
    const resumed = resumePausedRound(pausedSnapshot, now());
    if (!resumed) {
      phase = "ready";
      pausedSnapshot = null;
      render();
      return;
    }
    round = { ...resumed, ended: true, endReason: "quit" };
    phase = "live";
    pausedSnapshot = null;
    await finishRound();
  }

  function announceTapResult(result, index) {
    if (result.feverStarted) announce("Prism.");
    else if (result.outcome === "chain") announce(`Chain +${result.points}`);
    else if (result.outcome === "hit") {
      if (result.charged) announce(`Lime +${result.points}`);
      else if (result.cause === "perfect") announce(`Perfect +${result.points}`);
      else announce(`Hit +${result.points}`);
    } else if (result.outcome === "strike") announce("Strike");
    else if (result.outcome === "fault") announce("Fault");
    if (result.outcome === "strike" || result.outcome === "fault") {
      flashTile(index, "is-fault");
    } else if (result.outcome === "hit" || result.outcome === "chain") {
      flashTile(index, "is-hit");
    }
  }

  function handleTileClick(event) {
    const tile = event.target.closest("[data-tile-index]");
    if (!tile || phase !== "live" || !round) return;
    const index = Number(tile.dataset.tileIndex);
    const result = resolveTap(round, index, now(), random);
    if (result.outcome === "ignored") return;
    round = result.round;
    hitTimes.push(now() - round.startedAt);
    playFeedback(result);
    announceTapResult(result, index);
    if (!isRoundActive(round)) {
      void finishRound();
      return;
    }
    render();
  }

  function handleGridKeydown(event) {
    if (phase !== "live") return;
    const current = Number(
      event.target.closest("[data-tile-index]")?.dataset.tileIndex,
    );
    if (!Number.isInteger(current)) return;
    let next = current;
    if (event.key === "ArrowRight") next = Math.min(8, current + 1);
    else if (event.key === "ArrowLeft") next = Math.max(0, current - 1);
    else if (event.key === "ArrowDown") next = Math.min(8, current + 3);
    else if (event.key === "ArrowUp") next = Math.max(0, current - 3);
    else return;
    event.preventDefault();
    tiles[next].focus();
  }

  function handleGlobalKeydown(event) {
    if (document.hidden || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.matches("input, textarea, select, [contenteditable='true']")) return;
    const key = event.key.toLowerCase();
    if (key === "p") {
      event.preventDefault();
      if (phase === "live") void pause();
      else if (phase === "paused") void resume();
    } else if (key === "b" && phase === "live") {
      event.preventDefault();
      void bank();
    }
  }

  async function bank() {
    if (phase !== "live" || !round) return;
    const result = bankRound(round, now());
    round = result.round;
    if (profile.soundEnabled) playCue("bank");
    vibrate("hit", profile.hapticsEnabled);
    await finishRound();
  }

  async function updateProfile(next, message) {
    profile = normalizeProfile(next);
    render();
    if (message) announce(message);
    try {
      await saveSignalRunProfile(profile);
    } catch (error) {
      reportError(error, "Pulse Grid settings could not be saved.");
    }
  }

  async function handleShopClick(event) {
    const button = event.target.closest("button[data-unlock-id]");
    if (!button || button.disabled) return;
    const id = button.dataset.unlockId;
    if (button.dataset.action === "buy") {
      const result = purchaseUnlock(profile, id);
      if (!result.ok) {
        announce("Not enough credits.");
        return;
      }
      await updateProfile(result.profile, "Unlocked.");
      return;
    }
    const slot = profile.equipped.includes(id) ? 0 : profile.equipped.length < 2 ? profile.equipped.length : 0;
    const result = equipUnlock(profile, id, slot);
    await updateProfile(result.profile, "Equipped.");
  }

  async function handleReminder() {
    const permission = await requestNotificationPermission();
    const downloaded = downloadReminderFile({ seedKey: daily.key, now: now() });
    profile.reminderOptIn = permission === "granted";
    await updateProfile(
      profile,
      downloaded ? "Calendar file ready." : permission === "granted" ? "Daily reminder on." : "Notifications unavailable.",
    );
  }

  async function handleExport() {
    const payload = JSON.stringify({ stats, profile, exportedAt: now() }, null, 2);
    if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return;
    try {
      const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "pulse-grid-data.json";
      link.hidden = true;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      announce("Data exported.");
    } catch {
      announce("Export unavailable.");
    }
  }

  async function handleDelete() {
    if (typeof window.confirm === "function" && !window.confirm("Delete local Pulse Grid data?")) return;
    try {
      await clearAllSignalRunData();
      stats = createEmptyStats();
      profile = createEmptyProfile();
      phase = "ready";
      round = null;
      pausedSnapshot = null;
      clearTimer();
      render();
      announce("Local data deleted.");
    } catch (error) {
      reportError(error, "Local data could not be deleted.");
    }
  }

  element("signal-run-play").addEventListener("click", () => void beginRound());
  element("signal-run-again").addEventListener("click", () => void beginRound());
  element("signal-run-bank").addEventListener("click", () => void bank());
  element("signal-run-pause").addEventListener("click", () => void pause());
  element("signal-run-resume").addEventListener("click", () => void resume());
  element("signal-run-restart").addEventListener("click", () => void quitRound());
  element("signal-run-reminder").addEventListener("click", () => void handleReminder());
  element("data-export").addEventListener("click", () => void handleExport());
  element("data-delete").addEventListener("click", () => void handleDelete());
  elements.mute.addEventListener("click", async () => {
    const next = { ...profile, soundEnabled: !profile.soundEnabled };
    if (next.soundEnabled) void prepareAudio();
    await updateProfile(next, next.soundEnabled ? "Sound on." : "Sound off.");
  });
  elements.grid.addEventListener("click", handleTileClick);
  elements.grid.addEventListener("keydown", handleGridKeydown);
  document.addEventListener("keydown", handleGlobalKeydown);
  elements.shopList.addEventListener("click", (event) => void handleShopClick(event));
  elements.sound.addEventListener("change", async () => {
    const next = { ...profile, soundEnabled: elements.sound.checked };
    if (next.soundEnabled) void prepareAudio();
    await updateProfile(next);
  });
  elements.haptics.addEventListener("change", async () => {
    await updateProfile({ ...profile, hapticsEnabled: elements.haptics.checked });
  });
  elements.shake.addEventListener("change", async () => {
    await updateProfile({ ...profile, shakeEnabled: elements.shake.checked });
  });

  return {
    async init() {
      try {
        const stored = await loadSignalRunGame();
        stats = stored.stats;
        profile = stored.profile;
        if (stored.pausedRound) {
          pausedSnapshot = stored.pausedRound;
          phase = "paused";
          announce("A paused run is ready.");
        }
      } catch (error) {
        reportError(error, "Pulse Grid data could not be loaded.");
      }
      initialized = true;
      render();
    },
    render,
    pauseOnHidden() {
      if (phase === "live") void pause("hidden");
    },
  };
}
