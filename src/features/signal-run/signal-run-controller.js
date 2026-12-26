import {
  advanceRound,
  bankRound,
  comboMultiplier,
  createPausedRound,
  createRoundState,
  isRoundActive,
  isUpcomingChainTarget,
  resolveTap,
  resumePausedRound,
  runSummary,
  SIGNAL_RUN_DAILY_TARGETS,
  SIGNAL_RUN_DROP_POINTS,
  SIGNAL_RUN_HEAT_MAX,
} from "../../domain/signal-run.js";
import {
  applyRunToProgress,
  calculateCredits,
  createDailySeed,
  createEmptyProfile,
  createEmptyStats,
  createGhostPath,
  createGhostPace,
  createSeededRandom,
  equipUnlock,
  formatNumber,
  ghostProgress,
  goalForStreak,
  masteryRank,
  nextMasteryHint,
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
import {
  playCue,
  prepareAudio,
  startBackgroundMusic,
  stopBackgroundMusic,
} from "../../services/audio-service.js";
import { vibrate } from "../../services/haptics-service.js";
import { downloadReminderFile } from "../../services/reminder-service.js";
import { createFireGauge } from "./fire-shader.js";

const TICK_MS = 80;
const TIP_MS = 1600;
const FLASH_MS = 700;

function element(id) {
  return document.querySelector(`#${id}`);
}

const VALID_TRANSITIONS = {
  ready: new Set(["live", "paused"]),
  live: new Set(["paused", "result", "ready"]),
  paused: new Set(["live", "ready"]),
  result: new Set(["live", "ready"]),
};

function defaultMonotonicNow() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

export function createSignalRunController({
  announce = () => {},
  showStorageError = () => {},
  now = Date.now,
  monotonicNow = defaultMonotonicNow,
  random = Math.random,
} = {}) {
  const elements = {
    panel: element("signal-run-panel"),
    main: element("game-main"),
    layout: element("game-layout"),
    ready: element("signal-run-ready"),
    live: element("signal-run-live"),
    paused: element("signal-run-paused"),
    resume: element("signal-run-resume"),
    result: element("signal-run-result"),
    readyBest: element("game-ready-best"),
    readyWave: element("game-ready-wave"),
    readyCallout: element("game-ready-callout"),
    readyGhost: element("game-ready-ghost"),
    readyCredits: element("game-ready-credits"),
    readyMastery: element("game-ready-mastery"),
    helpPanel: element("signal-run-help-panel"),
    gridKey: element("ready-grid-key"),
    wave: element("signal-run-wave"),
    score: element("signal-run-score"),
    combo: element("signal-run-combo"),
    comboNote: element("signal-run-combo-note"),
    strikes: element("signal-run-strikes"),
    strikePips: element("signal-run-strike-pips"),
    faults: element("signal-run-faults"),
    heatRow: element("signal-run-heat-row"),
    heatFill: element("signal-run-heat-fill"),
    heatValue: element("signal-run-heat-value"),
    heatFire: element("signal-run-heat-fire"),
    fever: element("signal-run-fever"),
    comboFlash: element("signal-run-combo-flash"),
    tip: element("signal-run-tip"),
    grid: element("signal-run-grid"),
    ghostPace: element("signal-run-ghost-pace"),
    ledger: element("signal-run-ledger"),
    modeEndless: element("signal-run-mode-endless"),
    modeDaily: element("signal-run-mode-daily"),
    practice: element("signal-run-practice"),
    help: element("signal-run-help"),
    pausedWave: element("signal-run-paused-wave"),
    pausedScore: element("signal-run-paused-score"),
    resultKicker: element("signal-run-result-kicker"),
    resultTitle: element("signal-run-result-title"),
    resultCallsign: element("signal-run-callsign"),
    nextHook: element("signal-run-next-hook"),
    again: element("signal-run-again"),
    copy: element("signal-run-copy"),
    finalScore: element("signal-run-final-score"),
    finalWave: element("signal-run-final-wave"),
    finalCombo: element("signal-run-final-combo"),
    finalAccuracy: element("signal-run-final-accuracy"),
    finalCredits: element("signal-run-final-credits"),
    bankBtn: element("signal-run-bank"),
    bankLabel: element("signal-run-bank-label"),
    rankup: element("signal-run-rankup"),
    bonusChips: element("signal-run-bonus-chips"),
    nextUnlockBox: element("signal-run-next-unlock"),
    nextUnlockText: element("signal-run-next-unlock-text"),
    nextUnlockBar: element("signal-run-next-unlock-bar"),
    unlockReady: element("signal-run-unlock-ready"),
    drawerUnlockBadge: element("drawer-unlock-badge"),
    gradeBreakdown: element("signal-run-grade-breakdown"),
    bonusBreakdown: element("signal-run-bonus-breakdown"),
    creditBreakdown: element("signal-run-credit-breakdown"),
    record: element("signal-run-record"),
    nextGoal: element("signal-run-next-goal"),
    dailyGoal: element("daily-goal"),
    dailyStreak: element("daily-streak"),
    goalRunText: element("goal-run-text"),
    goalRunBar: element("goal-run-bar"),
    goalBankText: element("goal-bank-text"),
    goalBankBar: element("goal-bank-bar"),
    goalUnlockText: element("goal-unlock-text"),
    goalUnlockBar: element("goal-unlock-bar"),
    callsign: element("profile-callsign"),
    identityMastery: element("identity-mastery"),
    sideBest: element("signal-run-side-best"),
    sideLast: element("signal-run-side-last"),
    sideRuns: element("signal-run-side-runs"),
    sideWave: element("signal-run-side-wave"),
    shopCredits: element("shop-credits"),
    shopList: element("shop-list"),
    shopSynergy: element("shop-synergy"),
    shopLoadout: element("shop-loadout"),
    sound: element("signal-run-sound"),
    haptics: element("signal-run-haptics"),
    shake: element("signal-run-shake"),
    mute: element("signal-run-mute"),
  };
  const tiles = [...elements.grid.querySelectorAll("[data-tile-index]")];

  function focusTile(index, { scroll = false } = {}) {
    const tile = tiles[index];
    if (!tile) return;
    tiles.forEach((candidate, candidateIndex) => {
      candidate.tabIndex = candidateIndex === index ? 0 : -1;
    });
    try {
      tile.focus({ preventScroll: true });
    } catch {
      tile.focus();
    }
    if (scroll) {
      const target = elements.grid || tile;
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ block: "center", inline: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
      }
    }
  }

  let phase = "ready";
  let round = null;
  let pausedSnapshot = null;
  let stats = createEmptyStats();
  let profile = createEmptyProfile();
  let daily = createDailySeed(now());
  let timerId = null;
  let tipTimerId = null;
  let flashTimerId = null;
  let pendingActions = 0;
  let roundFinalized = false;
  let initialized = false;
  let tipFlags = {
    tap: false,
    charged: false,
    trap: false,
    chain: false,
    fault: false,
    heat: false,
    bank: false,
  };
  let tipQueue = [];
  let mode = "endless";
  let runRandom = null;
  let ghostPath = [];
  let lastMultiplier = 1;
  let metronomeEnabled = false;
  let lastPointerDownAt = 0;
  let fireGauge = null;
  let helpOpen = false;
  let hitStopUntil = 0;
  let ghostPaceCurve = [];
  let lastSummary = null;
  let lastStrikeCount = 0;
  let lastTrapIndex = null;
  let justBoughtId = null;
  let creditRollTimerId = null;

  /**
   * Enforces explicit FSM state transitions so async actions and hotkeys cannot race.
   */
  function transitionTo(nextPhase) {
    if (phase === nextPhase) return true;
    const allowed = VALID_TRANSITIONS[phase];
    if (!allowed || !allowed.has(nextPhase)) return false;
    phase = nextPhase;
    return true;
  }

  function reportError(error, fallback) {
    showStorageError(error?.message || fallback);
  }

  function resetTipFlags() {
    tipFlags = {
      tap: false,
      charged: false,
      trap: false,
      chain: false,
      fault: false,
      heat: false,
      bank: false,
    };
    tipQueue = [];
    if (tipTimerId !== null) window.clearTimeout(tipTimerId);
    tipTimerId = null;
  }

  function ensureDaily() {
    const next = createDailySeed(now());
    if (next.dateKey !== daily.dateKey || ghostPaceCurve.length === 0) {
      daily = next;
      ghostPath = createGhostPath(daily.seed);
      ghostPaceCurve = createGhostPace(daily.seed);
    }
    return daily;
  }

  function hasUnlock(id) {
    return profile.equipped.includes(id);
  }

  function makeRandom() {
    if (mode === "daily") {
      const seeded = createSeededRandom(daily.seed);
      return Object.assign(() => seeded(), {
        getState: seeded.getState,
        setState: seeded.setState,
      });
    }
    return Object.assign(() => random(), {
      getState: () => 0,
      setState: () => {},
    });
  }

  function withRng(result) {
    if (result && result.round && runRandom) {
      result.round = { ...result.round, rngState: runRandom.getState() };
    }
    return result;
  }

  function callsignLabel() {
    return profile.callsign || "Anonymous";
  }

  function reducedMotion() {
    return typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function animateLostHeart(index) {
    if (reducedMotion()) return;
    const heart = elements.strikePips.children[index];
    if (!heart) return;
    heart.classList.remove("is-breaking");
    void heart.offsetWidth;
    heart.classList.add("is-breaking");
    window.setTimeout(() => heart.classList.remove("is-breaking"), 420);
  }

  function showPhase() {
    elements.ready.hidden = phase !== "ready";
    elements.live.hidden = phase !== "live";
    elements.paused.hidden = phase !== "paused";
    elements.result.hidden = phase !== "result";
    elements.main.classList.toggle("is-stage", phase === "live");
    elements.layout.classList.toggle("is-live", phase === "live");
    elements.panel.classList.toggle("is-focused", phase === "live" || phase === "result");
    if (phase === "live" && profile.soundEnabled) startBackgroundMusic();
    else stopBackgroundMusic();
  }

  function renderRecords() {
    const best = stats.bestScore === null ? "—" : formatNumber(stats.bestScore);
    const last = stats.lastScore === null ? "—" : formatNumber(stats.lastScore);
    const deepest = stats.deepestWave > 0 ? String(stats.deepestWave) : "—";
    elements.readyBest.textContent = best;
    elements.readyWave.textContent = deepest;
    elements.sideBest.textContent = best;
    elements.sideLast.textContent = last;
    elements.sideRuns.textContent = String(stats.runsPlayed);
    elements.sideWave.textContent = deepest;
    const rank = masteryRank(stats);
    elements.readyMastery.textContent = rank;
    elements.identityMastery.textContent = rank;
  }

  function renderDaily() {
    ensureDaily();
    elements.gridKey.textContent = daily.key;
    elements.dailyGoal.textContent = goalForStreak(profile.streak);
    elements.dailyStreak.textContent = `${profile.streak} days · ${profile.streakFreezes} freezes`;
    elements.readyCredits.textContent = formatNumber(profile.credits);
    elements.readyGhost.textContent = `Daily pace · ${Math.floor(ghostProgress(ghostPaceCurve, 60_000))} hits in 60s`;
  }

  function renderShop() {
    elements.shopCredits.textContent = formatNumber(profile.credits);
    const activeMods = profile.equipped.filter((id) => id !== "grid");
    if (elements.shopLoadout) {
      elements.shopLoadout.textContent = activeMods.length ? `${activeMods.length} mod${activeMods.length === 1 ? "" : "s"} active` : "No mods active";
    }
    elements.shopList.replaceChildren();
    for (const unlock of UNLOCKS) {
      const owned = profile.unlocks.includes(unlock.id);
      const equipped = profile.equipped.includes(unlock.id);
      const row = document.createElement("div");
      row.className = `shop-item${justBoughtId === unlock.id ? " is-just-bought" : ""}${equipped ? " is-equipped" : ""}${!owned && profile.credits >= unlock.price ? " is-affordable" : ""}`;
      const meta = document.createElement("div");
      meta.className = "shop-item-meta";
      const name = document.createElement("span");
      name.className = "shop-item-name";
      name.textContent = unlock.name;
      const effect = document.createElement("span");
      effect.className = "shop-item-effect";
      effect.textContent = unlock.effect;
      meta.append(name, effect);
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.unlockId = unlock.id;
      button.dataset.action = owned ? "equip" : "buy";
      button.textContent = equipped ? "Active" : owned ? "Equip" : `Buy ${unlock.price}`;
      button.disabled = !owned && profile.credits < unlock.price;
      button.title = unlock.effect;
      button.setAttribute(
        "aria-label",
        `${unlock.name}: ${equipped ? "active, press to unequip" : owned ? "equip" : `buy for ${unlock.price} credits`}. ${unlock.effect}`,
      );
      row.append(meta, button);
      elements.shopList.append(row);
    }
    const bonusPct = activeMods.length * 4;
    elements.shopSynergy.hidden = activeMods.length === 0;
    elements.shopSynergy.textContent =
      activeMods.length > 0
        ? `Loadout bonus: +${bonusPct}% banked credits (${activeMods.length} mod${activeMods.length === 1 ? "" : "s"})`
        : "";
    const canBuyAny = UNLOCKS.some(
      (unlock) => unlock.price > 0 && !profile.unlocks.includes(unlock.id) && profile.credits >= unlock.price,
    );
    if (elements.drawerUnlockBadge) elements.drawerUnlockBadge.hidden = !canBuyAny;
  }

  function renderSettings() {
    elements.sound.checked = profile.soundEnabled;
    elements.haptics.checked = profile.hapticsEnabled;
    elements.shake.checked = profile.shakeEnabled;
    elements.mute.textContent = profile.soundEnabled ? "Mute" : "Sound off";
    elements.mute.setAttribute("aria-pressed", String(!profile.soundEnabled));
    if (elements.callsign.value !== profile.callsign) elements.callsign.value = profile.callsign;
  }

  function renderModes() {
    elements.modeEndless.classList.toggle("is-selected", mode === "endless");
    elements.modeDaily.classList.toggle("is-selected", mode === "daily");
    elements.modeEndless.setAttribute("aria-pressed", String(mode === "endless"));
    elements.modeDaily.setAttribute("aria-pressed", String(mode === "daily"));
    elements.practice.classList.toggle("is-selected", mode === "practice");
    elements.practice.setAttribute("aria-pressed", String(mode === "practice"));
  }

  function renderHelp() {
    elements.helpPanel.hidden = !helpOpen;
    elements.help.setAttribute("aria-expanded", String(helpOpen));
    elements.readyCallout.hidden = mode !== "practice";
    elements.readyCallout.textContent = "Practice clears strikes instead of ending.";
  }

  function renderGoals() {
    const waveTarget = 5;
    const waveValue = round ? round.deepestWave : stats.deepestWave;
    elements.goalRunText.textContent = `Reach wave ${waveTarget}`;
    elements.goalRunBar.style.transform = `scaleX(${Math.min(1, waveValue / waveTarget).toFixed(3)})`;
    const bankDay = profile.streak % 3;
    elements.goalBankText.textContent = `Bank ${bankDay} of 3 days`;
    elements.goalBankBar.style.transform = `scaleX(${(bankDay / 3).toFixed(3)})`;
    const nextUnlock = UNLOCKS.find(
      (unlock) => unlock.price > 0 && !profile.unlocks.includes(unlock.id),
    );
    elements.goalUnlockText.textContent = nextUnlock ? `Unlock ${nextUnlock.name}` : "All unlocks owned";
    const unlockValue = nextUnlock
      ? Math.min(1, profile.credits / nextUnlock.price)
      : 1;
    elements.goalUnlockBar.style.transform = `scaleX(${unlockValue.toFixed(3)})`;
  }

  function applyEquipped() {
    elements.main.classList.toggle("is-halo", hasUnlock("halo"));
    elements.main.classList.toggle("is-prism", hasUnlock("prism"));
    elements.main.classList.toggle("is-overdrive", hasUnlock("overdrive"));
    metronomeEnabled = hasUnlock("metronome");
  }

  function ghostIndexForElapsed(elapsedMs) {
    if (!ghostPath.length) return -1;
    let picked = -1;
    for (const step of ghostPath) {
      if (step.atMs > elapsedMs) break;
      picked = step.index;
    }
    return picked;
  }

  function renderHud() {
    if (!round) return;
    const combo = round.combo;
    const multiplier = comboMultiplier(combo);
    elements.wave.textContent = String(round.wave);
    elements.score.textContent = formatNumber(round.score);
    elements.combo.textContent = `×${multiplier}`;
    elements.comboNote.textContent = `${combo} ${combo === 1 ? "hit" : "hits"}`;
    elements.strikes.textContent = `${round.strikes} / 3`;
    elements.faults.textContent = `${round.faults} faults`;
    const pips = [...elements.strikePips.children];
    pips.forEach((pip, index) => pip.classList.toggle("is-lost", index < round.strikes));
    if (round.strikes > lastStrikeCount) animateLostHeart(round.strikes - 1);
    lastStrikeCount = round.strikes;
    elements.heatFill.style.transform = `scaleX(${(round.heat / SIGNAL_RUN_HEAT_MAX).toFixed(3)})`;
    elements.heatValue.textContent = String(round.heat);
    elements.heatRow.setAttribute("aria-valuenow", String(round.heat));
    elements.heatRow.classList.toggle("is-hot", round.heat >= 80);
    if (round.feverRemainingMs > 0) {
      elements.fever.hidden = false;
      elements.fever.classList.add("is-fever");
      elements.fever.textContent = `2× · ${(round.feverRemainingMs / 1000).toFixed(1)}s`;
    } else {
      elements.fever.hidden = true;
      elements.fever.classList.remove("is-fever");
    }
    elements.main.classList.toggle("is-fever", round.feverRemainingMs > 0);
    elements.ghostPace.hidden = mode !== "daily";
    elements.ghostPace.textContent = `Ghost ${Math.floor(ghostProgress(ghostPaceCurve, monotonicNow() - round.startedAt))}`;
    const summaryNow = runSummary(round);
    const activeModCount = profile.equipped.filter((id) => id !== "grid").length;
    const ledgerActive =
      hasUnlock("ledger") && (summaryNow.strikes === 0 || summaryNow.bestCombo >= 10);
    const synergyActive = activeModCount >= 2;
    const dailyFirstBank = profile.lastBankedDate !== daily.dateKey;
    const projected =
      mode === "practice"
        ? 0
        : calculateCredits({
            ...summaryNow,
            banked: true,
            ledgerActive,
            synergyActive,
            dailyFirstBank,
            loadoutModCount: activeModCount,
          });
    if (elements.bankLabel) {
      elements.bankLabel.textContent =
        mode !== "practice" && projected > 0 ? `Bank +${formatNumber(projected)} cr` : "Bank";
    }
    if (elements.bankBtn) {
      elements.bankBtn.classList.toggle("is-urgent", mode !== "practice" && round.strikes >= 2 && projected > 0);
    }
    elements.ledger.textContent = `Bank now: ${formatNumber(projected)} credits`;
    elements.ledger.hidden = !hasUnlock("ledger");
    if (multiplier > lastMultiplier) {
      if (multiplier % 2 === 0 && profile.soundEnabled) {
        playCue("combo-up", { combo });
      }
      elements.comboFlash.textContent = `×${multiplier}`;
      elements.comboFlash.hidden = false;
      elements.comboFlash.classList.remove("is-combo");
      void elements.comboFlash.offsetWidth;
      elements.comboFlash.classList.add("is-combo");
      if (flashTimerId !== null) window.clearTimeout(flashTimerId);
      flashTimerId = window.setTimeout(() => {
        elements.comboFlash.hidden = true;
        elements.comboFlash.classList.remove("is-combo");
        flashTimerId = null;
      }, FLASH_MS);
    }
    lastMultiplier = multiplier;
  }

  function renderGrid() {
    const interactive = phase === "live" && Boolean(round) && isRoundActive(round);
    const elapsed = round ? monotonicNow() - round.startedAt : 0;
    const ghostIndex = interactive && mode === "daily" ? ghostIndexForElapsed(elapsed) : -1;
    const upcomingChain = interactive && isUpcomingChainTarget(round);
    if (interactive && round.trapIndex !== null && round.trapIndex !== lastTrapIndex) {
      if (profile.soundEnabled) playCue("trap-warn");
      lastTrapIndex = round.trapIndex;
    } else if (!interactive || round.trapIndex === null) {
      lastTrapIndex = null;
    }
    for (const tile of tiles) {
      const index = Number(tile.dataset.tileIndex);
      const row = Math.floor(index / 3) + 1;
      const column = (index % 3) + 1;
      const isTarget = interactive && round.targetIndex === index;
      const isCharged = isTarget && round.chargedIndex === index;
      const isTrap = interactive && round.trapIndex === index;
      const isChainActive = isTarget && round.chainStage === 1;
      const isChainReady = isTarget && upcomingChain;
      const isGhost = ghostIndex === index && !isTarget && !isTrap;
      tile.disabled = !interactive;
      tile.classList.toggle("is-target", isTarget);
      tile.classList.toggle("is-charged", isCharged);
      tile.classList.toggle("is-chain-ready", isChainReady);
      tile.classList.toggle("is-chain", isChainActive);
      tile.classList.toggle("is-trap", isTrap);
      tile.classList.toggle("is-ghost", isGhost);
      const label = tile.querySelector(".tile-label");
      const iconUse = tile.querySelector(".tile-icon use");
      if (isTrap) {
        label.textContent = "TRAP";
        if (iconUse) iconUse.setAttribute("href", "#icon-trap");
      } else if (isTarget) {
        label.textContent = isChainActive ? "1" : isChainReady ? "2×" : isCharged ? "3×" : "Tap";
        if (iconUse) {
          iconUse.setAttribute(
            "href",
            isChainActive || isChainReady ? "#icon-chain" : isCharged ? "#icon-bolt" : "#icon-target",
          );
        }
      } else {
        label.textContent = "";
        if (iconUse) iconUse.setAttribute("href", "#icon-target");
      }
      const description = isTrap
        ? "trap, do not tap"
        : isTarget
          ? `signal, tap now${isChainActive ? " once more" : isChainReady ? " twice" : ""}${isCharged ? ", triple points" : ""}`
          : isGhost
            ? "ghost signal"
            : "empty";
      tile.setAttribute("aria-label", `Row ${row}, column ${column}: ${description}`);
    }
  }

  function advanceTip() {
    const text = tipQueue.shift();
    if (!text) {
      elements.tip.hidden = true;
      return;
    }
    elements.tip.textContent = text;
    elements.tip.hidden = false;
    tipTimerId = window.setTimeout(() => {
      tipTimerId = null;
      advanceTip();
    }, TIP_MS);
  }

  function finishOnboardingIfDone() {
    const keys = Object.keys(tipFlags);
    if (!keys.every((key) => tipFlags[key])) return;
    profile.onboardingDone = true;
    void saveSignalRunProfile(profile).catch((error) =>
      reportError(error, "Onboarding progress could not be saved."),
    );
  }

  function showTip(key, text) {
    if (profile.onboardingDone || tipFlags[key]) return;
    tipFlags[key] = true;
    tipQueue.push(text);
    if (tipTimerId === null) advanceTip();
    finishOnboardingIfDone();
  }

  function renderTips() {
    if (phase !== "live" || !round) {
      elements.tip.hidden = true;
      return;
    }
    if (round.pendingSpawnAt > 0) {
      if (tipTimerId !== null) window.clearTimeout(tipTimerId);
      tipTimerId = null;
      tipQueue = [];
      elements.tip.textContent = "Get ready";
      elements.tip.hidden = false;
      return;
    }
    if (profile.onboardingDone) {
      elements.tip.hidden = true;
      return;
    }
    if (round.hits === 0) showTip("tap", "Tap the lit tile");
    if (round.chargedIndex !== null && round.chargedIndex === round.targetIndex) {
      showTip("charged", "Lime pays 3×.");
    }
    if (round.trapIndex !== null) showTip("trap", "A trap costs a strike.");
    if (round.chainStage === 1) showTip("chain", "Tap the same tile twice.");
    if (round.faults > 0) showTip("fault", "Three faults cost a strike.");
    if (round.heat >= 80) showTip("heat", "Full heat doubles points.");
    if (round.combo >= 5) showTip("bank", "Bank anytime to keep credits.");
  }

  function updateFire() {
    if (!fireGauge) return;
    const active = phase === "live" && Boolean(round) && isRoundActive(round) && !reducedMotion();
    fireGauge.update({
      heat: round ? round.heat : 0,
      fever: Boolean(round && round.feverRemainingMs > 0),
      overdrive: hasUnlock("overdrive"),
      active,
    });
  }

  function render() {
    showPhase();
    renderRecords();
    renderDaily();
    renderShop();
    renderSettings();
    renderModes();
    renderHelp();
    renderGoals();
    applyEquipped();
    if (phase === "live" || phase === "paused") {
      renderHud();
      if (phase === "paused" && pausedSnapshot) {
        elements.pausedWave.textContent = String(pausedSnapshot.wave);
        elements.pausedScore.textContent = formatNumber(pausedSnapshot.score);
      }
    } else {
      elements.main.classList.remove("is-fever");
      elements.heatRow.classList.remove("is-hot");
      elements.fever.hidden = true;
      elements.fever.classList.remove("is-fever");
      elements.comboFlash.hidden = true;
      elements.comboFlash.classList.remove("is-combo");
      elements.ledger.hidden = true;
    }
    renderGrid();
    renderTips();
    updateFire();
    if (phase === "live" && elements.grid && typeof elements.grid.scrollIntoView === "function") {
      window.requestAnimationFrame(() => {
        elements.grid.scrollIntoView({ block: "center", inline: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
      });
    }
  }

  function renderLive() {
    if (phase === "live" && round) {
      renderHud();
      renderGrid();
      renderTips();
      renderGoals();
      updateFire();
      return;
    }
    render();
  }

  function clearTimer() {
    if (timerId !== null) window.clearTimeout(timerId);
    timerId = null;
  }

  function clearCreditRoll() {
    if (creditRollTimerId !== null) window.clearInterval(creditRollTimerId);
    creditRollTimerId = null;
  }

  function scheduleTick(delay = TICK_MS) {
    clearTimer();
    if (phase !== "live") return;
    timerId = window.setTimeout(tick, delay);
  }

  function shake() {
    if (!profile.shakeEnabled || reducedMotion()) return;
    elements.main.classList.remove("is-shake");
    void elements.main.offsetWidth;
    elements.main.classList.add("is-shake");
    window.setTimeout(() => elements.main.classList.remove("is-shake"), 140);
  }

  function flashTile(index, className) {
    if (reducedMotion()) return;
    const tile = tiles[index];
    if (!tile) return;
    tile.classList.add(className);
    window.setTimeout(() => tile.classList.remove(className), 180);
  }

  function applyHitStop(next, at) {
    hitStopUntil = at + 32;
    return {
      ...next,
      pendingSpawnAt: next.pendingSpawnAt > 0 ? next.pendingSpawnAt + 32 : 0,
      targetShownAt: next.targetShownAt + 32,
      targetEndsAt: next.targetEndsAt + 32,
      feverEndsAt: next.feverEndsAt > 0 ? next.feverEndsAt + 32 : 0,
      chainRemainingMs:
        next.chainStage === 1 ? next.chainRemainingMs + 32 : next.chainRemainingMs,
    };
  }

  function burstTile(index, result) {
    const tile = tiles[index];
    if (!tile || reducedMotion()) return;
    const pop = document.createElement("span");
    pop.className = result.bonus ? "score-pop is-bonus" : "score-pop";
    pop.textContent = result.bonus ? `+${result.points} · +4 cr` : `+${result.points}`;
    tile.append(pop);
    window.setTimeout(() => pop.remove(), 540);
    if (result.bonus && elements.bankBtn) {
      elements.bankBtn.classList.remove("is-drop-pulse");
      void elements.bankBtn.offsetWidth;
      elements.bankBtn.classList.add("is-drop-pulse");
      window.setTimeout(() => elements.bankBtn.classList.remove("is-drop-pulse"), 260);
    }
    if (result.nearMiss) {
      const near = document.createElement("span");
      near.className = "score-pop is-near";
      near.textContent = "CLOSE!";
      tile.append(near);
      window.setTimeout(() => near.remove(), 540);
    }
    const surgeOnPerfect = hasUnlock("surge") && result.cause === "perfect";
    const sparkCount = surgeOnPerfect ? 10 : 6;
    if (surgeOnPerfect) {
      const wave = document.createElement("span");
      wave.className = "shockwave";
      tile.append(wave);
      window.setTimeout(() => wave.remove(), 460);
    }
    for (let spark = 0; spark < sparkCount; spark += 1) {
      const dot = document.createElement("i");
      dot.className = `spark spark-${spark}`;
      tile.append(dot);
      window.setTimeout(() => dot.remove(), 440);
    }
  }

  function playFeedback(result) {
    const overdrive = hasUnlock("overdrive");
    if (result.bonus && profile.soundEnabled) playCue("drop");
    if (result.feverStarted) {
      if (profile.soundEnabled) playCue("fever");
      vibrate("fever", profile.hapticsEnabled);
      return;
    }
    if (result.outcome === "hit" || result.outcome === "chain") {
      if (profile.soundEnabled) {
        if (result.outcome === "chain") playCue("chain", { combo: round.combo, overdrive });
        else if (result.charged) playCue("charged");
        else if (result.cause === "perfect") playCue("perfect", { combo: round.combo, overdrive });
        else playCue("hit", { combo: round.combo, overdrive });
      }
      vibrate(result.outcome === "chain" ? "chain" : result.charged ? "charged" : "hit", profile.hapticsEnabled);
      return;
    }
    if (result.outcome === "fault") {
      if (profile.soundEnabled) playCue("fault");
      vibrate("fault", profile.hapticsEnabled);
      return;
    }
    if (result.outcome === "strike") {
      if (profile.soundEnabled) playCue(result.cause === "trap" ? "trap" : "strike");
      vibrate("strike", profile.hapticsEnabled);
      shake();
    }
  }

  function resultCopy(banked) {
    if (mode === "practice") return "Practice";
    if (mode === "daily" && banked) return "Daily complete";
    if (banked) return "Banked";
    return "Three strikes";
  }

  function setResultTheme(summary, isRecord = false) {
    elements.result.classList.toggle("is-bank", Boolean(summary.banked));
    elements.result.classList.toggle("is-record", isRecord);
    elements.result.classList.toggle("is-prism", summary.feverTriggers > 0);
  }

  function chainCountForHits(hits) {
    const chainWaveHits = Math.max(0, Math.min(hits, 60) - 39);
    const redlineHits = hits > 60 ? Math.floor(hits / 2) - 30 : 0;
    return chainWaveHits + redlineHits;
  }

  function animateCreditsRoll(targetCredits) {
    if (creditRollTimerId !== null) window.clearInterval(creditRollTimerId);
    creditRollTimerId = null;
    if (targetCredits <= 0 || reducedMotion()) {
      elements.finalCredits.textContent = formatNumber(targetCredits);
      if (targetCredits > 0 && profile.soundEnabled) playCue("bank-jackpot");
      return;
    }
    const steps = 10;
    let currentStep = 0;
    elements.finalCredits.textContent = "0";
    creditRollTimerId = window.setInterval(() => {
      currentStep += 1;
      const value = Math.round((targetCredits * currentStep) / steps);
      elements.finalCredits.textContent = formatNumber(value);
      if (currentStep < steps) {
        if (profile.soundEnabled) playCue("bank-tick", { step: currentStep });
      } else {
        window.clearInterval(creditRollTimerId);
        creditRollTimerId = null;
        if (profile.soundEnabled) playCue("bank-jackpot");
      }
    }, 38);
  }

  function renderResultRewards(progress, summary) {
    if (elements.rankup) {
      elements.rankup.hidden = !progress?.rankedUp;
      if (progress?.rankedUp) elements.rankup.textContent = `Rank up · ${progress.newRank}`;
    }
    if (elements.bonusChips) {
      elements.bonusChips.replaceChildren();
      const chips = [];
      if (progress?.bonusBreakdown?.dailyBonus > 0) chips.push(`+${progress.bonusBreakdown.dailyBonus} Daily First-Bank`);
      if (progress?.bonusBreakdown?.ledgerBonus > 0) chips.push(`+${progress.bonusBreakdown.ledgerBonus} Ledger (+25%)`);
      if (progress?.bonusBreakdown?.synergyBonus > 0) {
        const modCount = progress.bonusBreakdown.loadoutModCount || 0;
        const pct = modCount > 0 ? modCount * 4 : 5;
        chips.push(`+${progress.bonusBreakdown.synergyBonus} Loadout (${modCount || 2} mod${(modCount || 2) === 1 ? "" : "s"}, +${pct}%)`);
      }
      if (summary?.banked && progress && progress.credits > 0) {
        const lostOnWipe = Math.floor(calculateCredits({ ...summary, banked: true }) / 3);
        const saved = Math.max(0, progress.credits - lostOnWipe);
        if (saved > 0) chips.push(`Saved +${formatNumber(saved)} cr`);
      }
      for (const label of chips) {
        const chip = document.createElement("span");
        chip.className = "bonus-chip";
        chip.textContent = label;
        elements.bonusChips.append(chip);
      }
      elements.bonusChips.hidden = chips.length === 0;
    }
    const nextUnlock = UNLOCKS.find(
      (unlock) => unlock.price > 0 && !profile.unlocks.includes(unlock.id),
    );
    const canBuyAny = UNLOCKS.some(
      (unlock) => unlock.price > 0 && !profile.unlocks.includes(unlock.id) && profile.credits >= unlock.price,
    );
    if (elements.unlockReady) elements.unlockReady.hidden = !canBuyAny;
    if (elements.nextUnlockBox && elements.nextUnlockText && elements.nextUnlockBar) {
      if (!nextUnlock || canBuyAny) {
        elements.nextUnlockBox.hidden = true;
      } else {
        const remaining = Math.max(0, nextUnlock.price - profile.credits);
        elements.nextUnlockBox.hidden = false;
        elements.nextUnlockText.textContent = `${formatNumber(remaining)} cr away from ${nextUnlock.name}`;
        elements.nextUnlockBar.style.transform = `scaleX(${Math.min(1, profile.credits / nextUnlock.price).toFixed(3)})`;
      }
    }
  }

  function renderBreakdown(summary, credits, potentialOverride = null) {
    elements.gradeBreakdown.textContent = `Perfect ${summary.perfectCount} · Good ${summary.goodCount} · Late ${summary.lateCount}`;
    elements.bonusBreakdown.textContent = `3× tiles ${summary.chargedHits} · Chains ${chainCountForHits(summary.hits)} · 2× ${summary.feverTriggers} · Drops ${summary.bonusDrops}`;
    const potential = potentialOverride ?? calculateCredits({ ...summary, banked: true });
    if (potential <= 0) {
      elements.creditBreakdown.hidden = true;
      elements.creditBreakdown.textContent = "";
    } else {
      elements.creditBreakdown.hidden = false;
      elements.creditBreakdown.textContent = summary.banked
        ? `Banked ${formatNumber(credits)} credits (100%)`
        : `3 strikes paid ${formatNumber(credits)} of ${formatNumber(potential)} possible credits`;
    }
  }

  async function finishRound() {
    if (!round || phase !== "live" || roundFinalized) return;
    if (!transitionTo("result")) return;
    roundFinalized = true;
    clearTimer();
    const summary = runSummary(round);

    lastSummary = summary;

    if (mode === "practice") {
      profile.onboardingDone = true;
      void saveSignalRunProfile(profile).catch((error) =>
        reportError(error, "Onboarding progress could not be saved."),
      );
      elements.resultKicker.textContent = "Practice";
      elements.resultTitle.textContent = resultCopy(false);
      elements.finalScore.textContent = formatNumber(summary.score);
      elements.finalWave.textContent = String(summary.deepestWave);
      elements.finalCombo.textContent = String(summary.bestCombo);
      elements.finalAccuracy.textContent = `${Math.round(summary.accuracy * 100)}%`;
      elements.finalCredits.textContent = "—";
      elements.record.hidden = true;
      setResultTheme(summary);
      elements.resultCallsign.textContent = callsignLabel();
      elements.nextGoal.textContent = "Practice mode — no credits earned.";
      elements.nextHook.textContent = nextMasteryHint(stats);
      renderResultRewards(null, summary);
      renderBreakdown(summary, 0);
      render();
      elements.again.focus();
      announce("Practice run ended.");
      return;
    }

    const progress = applyRunToProgress({ stats, profile }, summary, now());
    stats = progress.stats;
    profile = progress.profile;
    elements.resultKicker.textContent = mode === "daily" && summary.banked ? "Daily complete" : summary.banked ? "Banked" : "Run ended";
    elements.resultTitle.textContent = resultCopy(summary.banked);
    elements.resultCallsign.textContent = callsignLabel();
    elements.finalScore.textContent = formatNumber(summary.score);
    elements.finalWave.textContent = String(summary.deepestWave);
    elements.finalCombo.textContent = String(summary.bestCombo);
    elements.finalAccuracy.textContent = `${Math.round(summary.accuracy * 100)}%`;
    elements.finalCredits.textContent = formatNumber(progress.credits);
    elements.record.hidden = !progress.isRecord;
    setResultTheme(summary, progress.isRecord);
    elements.nextGoal.textContent = goalForStreak(profile.streak);
    elements.nextHook.textContent =
      summary.chargedHits === 0
        ? "Next: 3× gold bolt tiles."
        : chainCountForHits(summary.hits) === 0
          ? "Next: double taps at wave 4."
          : nextMasteryHint(stats);
    renderResultRewards(progress, summary);
    renderBreakdown(summary, progress.credits, progress.potentialCredits);
    render();
    if (summary.banked) animateCreditsRoll(progress.credits);
    elements.again.focus();
    announce(summary.banked ? `Banked ${progress.credits} credits.` : "Three strikes.");
    if ((progress.isRecord || progress.rankedUp) && profile.soundEnabled) playCue("record");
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

  function handleAdvance(advanced) {
    if (advanced.outcome === "ignored" || advanced.outcome === "hit" || advanced.outcome === "spawn") return;
    playFeedback(advanced);
    if (advanced.cause === "charged") announce("Lime missed.");
    else if (advanced.cause === "chain") announce("Fault");
    else if (advanced.outcome === "strike") announce("Strike");
    else announce("Fault");
  }

  function checkRunEnd() {
    if (mode === "practice" && round.strikes > 0) {
      round = {
        ...round,
        ended: false,
        endReason: null,
        strikes: 0,
        faults: 0,
        rngState: runRandom.getState(),
      };
      announce("Fault cleared.");
      return false;
    }
    if (mode === "daily" && !round.ended && round.hits >= SIGNAL_RUN_DAILY_TARGETS) {
      void bank();
      return true;
    }
    if (!isRoundActive(round)) {
      void finishRound();
      return true;
    }
    return false;
  }

  function tick() {
    timerId = null;
    if (phase !== "live" || !round) return;
    const current = monotonicNow();
    if (current < hitStopUntil) {
      scheduleTick(hitStopUntil - current);
      return;
    }
    const advanced = withRng(advanceRound(round, current, runRandom));
    round = advanced.round;
    handleAdvance(advanced);
    if (checkRunEnd()) return;
    renderLive();
    scheduleTick();
  }

  async function beginRound({
    practice = mode === "practice",
    dailySprint = mode === "daily",
  } = {}) {
    if (pendingActions > 0 || !initialized) return;
    if (!transitionTo("live")) return;
    pendingActions += 1;
    clearTimer();
    clearCreditRoll();
    ensureDaily();
    mode = practice ? "practice" : dailySprint ? "daily" : "endless";
    runRandom = makeRandom();
    if (mode === "daily") ghostPath = createGhostPath(daily.seed);
    resetTipFlags();
    hitStopUntil = 0;
    lastSummary = null;
    roundFinalized = false;
    pausedSnapshot = null;
    lastMultiplier = 1;
    lastStrikeCount = 0;
    lastTrapIndex = null;
    elements.result.classList.remove("is-bank", "is-record", "is-prism");
    const isFirstRun = stats.runsPlayed === 0 && !profile.onboardingDone && mode !== "practice";
    round = withRng(
      createRoundState({
        now: monotonicNow(),
        random: runRandom,
        randomState: runRandom.getState(),
        warmupHits: isFirstRun ? 3 : 0,
      }),
    );
    if (profile.soundEnabled) void prepareAudio();
    render();
    focusTile(0, { scroll: true });
    announce(mode === "practice" ? "Practice. Get ready." : isFirstRun ? "Warm-up. Get ready." : "Get ready.");
    try {
      await clearSignalRunSession();
    } catch (error) {
      reportError(error, "The previous Pulse Grid session could not be cleared.");
    } finally {
      pendingActions -= 1;
    }
    scheduleTick();
  }

  async function pause() {
    if (phase !== "live" || !round || pendingActions > 0) return;
    const snapshot = createPausedRound(round, monotonicNow(), mode);
    if (!snapshot) {
      void finishRound();
      return;
    }
    if (!transitionTo("paused")) return;
    clearTimer();
    pausedSnapshot = snapshot;
    render();
    elements.resume.focus();
    pendingActions += 1;
    try {
      await saveSignalRunSession(snapshot);
      announce("Paused.");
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
      mode = pausedSnapshot.mode;
      if (mode === "daily") {
        ensureDaily();
        ghostPath = createGhostPath(daily.seed);
      }
      runRandom = makeRandom();
      if (runRandom) runRandom.setState(pausedSnapshot.rngState);
      const resumed = withRng(resumePausedRound(pausedSnapshot, monotonicNow()));
      if (!resumed) {
        transitionTo("ready");
        pausedSnapshot = null;
        render();
        return;
      }
      if (!transitionTo("live")) return;
      round = resumed;
      pausedSnapshot = null;
      hitStopUntil = 0;
      roundFinalized = false;
      lastMultiplier = comboMultiplier(round.combo);
      lastStrikeCount = round.strikes;
      lastTrapIndex = round.trapIndex;
      if (profile.soundEnabled) void prepareAudio();
      render();
      focusTile(round.targetIndex >= 0 ? round.targetIndex : 0, { scroll: true });
      announce("Resumed.");
      scheduleTick();
    } catch (error) {
      reportError(error, "The paused Pulse Grid session could not be resumed.");
    } finally {
      pendingActions -= 1;
    }
  }

  async function restartPausedRound() {
    if (phase !== "paused" || !pausedSnapshot || pendingActions > 0) return;
    const restartMode = pausedSnapshot.mode;
    mode = restartMode;
    await beginRound({
      practice: restartMode === "practice",
      dailySprint: restartMode === "daily",
    });
  }

  function announceTapResult(result, index) {
    if (result.feverStarted) announce("Double points.");
    else if (result.bonus) announce(`Drop +${SIGNAL_RUN_DROP_POINTS}`);
    else if (result.outcome === "chain") announce(`Chain +${result.points}`);
    else if (result.outcome === "hit") {
      if (result.nearMiss) announce(`Close. +${result.points}`);
      else if (result.charged) announce(`Lime +${result.points}`);
      else if (result.cause === "perfect") announce(`Perfect +${result.points}`);
      else announce(`Hit +${result.points}`);
    } else if (result.outcome === "strike") announce("Strike");
    else if (result.outcome === "fault") announce("Fault");
    if (result.outcome === "strike" || result.outcome === "fault") {
      flashTile(index, "is-fault");
    } else if (result.outcome === "hit" || result.outcome === "chain") {
      flashTile(index, "is-hit");
      burstTile(index, result);
    }
  }

  function handleTileInteraction(event) {
    const tile = event.target.closest("[data-tile-index]");
    if (!tile || phase !== "live" || !round || roundFinalized) return;
    if (event.type === "click" && event.detail > 0) return;
    const index = Number(tile.dataset.tileIndex);
    const tapAt = monotonicNow();
    const tapOptions = hasUnlock("magnet") ? { dropChance: 0.24 } : undefined;
    let result = withRng(resolveTap(round, index, tapAt, runRandom, tapOptions));
    if (result.outcome === "ignored" && isRoundActive(round) && tapAt >= round.targetEndsAt) {
      result = withRng(advanceRound(round, tapAt, runRandom));
    }
    if (result.outcome === "ignored") return;
    const scored = result.outcome === "hit" || result.outcome === "chain";
    round = scored ? applyHitStop(result.round, tapAt) : result.round;
    if (scored) {
      if (metronomeEnabled && profile.soundEnabled) playCue("tick");
    }
    playFeedback(result);
    announceTapResult(result, index);
    if (checkRunEnd()) return;
    renderLive();
    if (scored) scheduleTick(Math.max(0, hitStopUntil - monotonicNow()));
  }

  function handlePointerDown(event) {
    if (profile.soundEnabled) void prepareAudio();
    const tile = event.target.closest("[data-tile-index]");
    if (tile) focusTile(Number(tile.dataset.tileIndex));
    lastPointerDownAt = monotonicNow();
    handleTileInteraction(event);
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
    focusTile(next);
  }

  function handleGlobalKeydown(event) {
    if (document.hidden || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (profile.soundEnabled) void prepareAudio();
    if (event.target.matches("input, textarea, select, [contenteditable='true']")) return;
    if (pendingActions > 0) return;
    const key = event.key.toLowerCase();
    if (key === "p") {
      event.preventDefault();
      if (phase === "live" && !roundFinalized) void pause();
      else if (phase === "paused") void resume();
    } else if (key === "b" && phase === "live" && !roundFinalized) {
      event.preventDefault();
      void bank();
    } else if (key === "r" && phase === "result") {
      event.preventDefault();
      void beginRound();
    }
  }

  async function bank() {
    if (phase !== "live" || !round || roundFinalized || pendingActions > 0) return;
    const result = bankRound(round, monotonicNow());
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
      justBoughtId = id;
      if (profile.soundEnabled) playCue("unlock");
      vibrate("fever", profile.hapticsEnabled);
      await updateProfile(result.profile, `${UNLOCKS.find((u) => u.id === id)?.name || "Mod"} unlocked and active.`);
      window.setTimeout(() => {
        if (justBoughtId === id) {
          justBoughtId = null;
          renderShop();
        }
      }, 900);
      return;
    }
    const willEquip = !profile.equipped.includes(id);
    const result = equipUnlock(profile, id);
    const name = UNLOCKS.find((u) => u.id === id)?.name || "Mod";
    await updateProfile(result.profile, willEquip ? `${name} equipped.` : `${name} unequipped.`);
  }

  function handleHelp() {
    helpOpen = !helpOpen;
    renderHelp();
    announce(helpOpen ? "How to play opened." : "How to play closed.");
  }

  async function handleCallsign() {
    await updateProfile({ ...profile, callsign: elements.callsign.value }, "Callsign saved.");
  }

  async function handleCopyCard() {
    if (!lastSummary) return;
    const card = `${callsignLabel()} · ${resultCopy(lastSummary.banked)} · ${formatNumber(lastSummary.score)} points · ${masteryRank(stats)} · Grid ${daily.key}`;
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(card);
      announce("Card copied.");
    } catch {
      announce("Copy unavailable.");
    }
  }

  function handleReminder() {
    const downloaded = downloadReminderFile({ seedKey: daily.key, now: now() });
    announce(
      downloaded
        ? "Calendar reminder file downloaded. Add it to your calendar."
        : "Calendar reminder file could not be created.",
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
      clearCreditRoll();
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
  element("signal-run-restart").addEventListener("click", () => void restartPausedRound());
  element("signal-run-reminder").addEventListener("click", () => void handleReminder());
  elements.modeEndless.addEventListener("click", () => {
    mode = "endless";
    renderModes();
  });
  elements.modeDaily.addEventListener("click", () => {
    mode = "daily";
    ghostPath = createGhostPath(daily.seed);
    renderModes();
  });
  elements.practice.addEventListener("click", () => {
    mode = "practice";
    renderModes();
  });
  elements.help.addEventListener("click", handleHelp);
  elements.copy.addEventListener("click", () => void handleCopyCard());
  elements.callsign.addEventListener("change", () => void handleCallsign());
  element("data-export").addEventListener("click", () => void handleExport());
  element("data-delete").addEventListener("click", () => void handleDelete());
  elements.mute.addEventListener("click", async () => {
    const next = { ...profile, soundEnabled: !profile.soundEnabled };
    if (next.soundEnabled) void prepareAudio();
    await updateProfile(next, next.soundEnabled ? "Sound on." : "Sound off.");
  });
  elements.grid.addEventListener("pointerdown", handlePointerDown);
  elements.grid.addEventListener("click", handleTileInteraction);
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

  for (const [index, tile] of tiles.entries()) {
    tile.tabIndex = index === 0 ? 0 : -1;
  }

  return {
    async init() {
      try {
        const stored = await loadSignalRunGame({
          onCorrupt: (msg) => showStorageError(msg),
        });
        stats = stored.stats;
        profile = stored.profile;
        if (stored.pausedRound) {
          pausedSnapshot = stored.pausedRound;
          mode = pausedSnapshot.mode;
          ghostPath = mode === "daily" ? createGhostPath(daily.seed) : [];
          runRandom = makeRandom();
          runRandom.setState(pausedSnapshot.rngState);
          phase = "paused";
          announce("A paused run is ready.");
        }
        ensureDaily();
      } catch (error) {
        reportError(error, "Pulse Grid data could not be loaded.");
      }
      if (!runRandom) runRandom = makeRandom();
      fireGauge = createFireGauge({ canvas: elements.heatFire });
      initialized = true;
      render();
      if (phase === "paused") elements.resume.focus();
    },
    render,
    pauseOnHidden() {
      if (phase === "live") void pause();
    },
  };
}
