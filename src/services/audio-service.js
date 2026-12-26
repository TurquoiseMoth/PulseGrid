const MUSIC_URL = new URL("../../Final_Combo_Run.mp3", import.meta.url).href;
const MUSIC_LEVEL = 0.16;
const MUSIC_DUCK_LEVEL = 0.105;
const MUSIC_FADE_SECONDS = 0.24;

let audioContext = null;
let effectsBus = null;
let musicBus = null;
let musicElement = null;
let musicSource = null;
let musicWanted = false;
let musicGeneration = 0;
let duckTimerId = null;

function initializeAudioGraph() {
  const AudioContextConstructor =
    globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioContextConstructor) return false;

  audioContext ??= new AudioContextConstructor();
  if (!effectsBus) {
    const compressor = audioContext.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;
    compressor.connect(audioContext.destination);

    effectsBus = audioContext.createGain();
    effectsBus.gain.value = 0.82;
    effectsBus.connect(compressor);

    musicBus = audioContext.createGain();
    musicBus.gain.value = 0;
    musicBus.connect(compressor);
  }
  return true;
}

function ensureMusicElement() {
  if (musicElement) return true;
  if (typeof globalThis.Audio !== "function") return false;

  musicElement = new globalThis.Audio();
  musicElement.src = MUSIC_URL;
  musicElement.loop = true;
  musicElement.preload = "none";
  musicElement.volume = MUSIC_LEVEL;
  return true;
}

function connectMusic() {
  if (!audioContext || !musicBus || !musicElement || musicSource) return;
  musicSource = audioContext.createMediaElementSource(musicElement);
  musicSource.connect(musicBus);
  musicElement.volume = 1;
}

function fadeMusicTo(level, seconds = MUSIC_FADE_SECONDS) {
  if (!audioContext || !musicBus) return;
  const parameter = musicBus.gain;
  const now = audioContext.currentTime;
  parameter.cancelScheduledValues(now);
  parameter.setValueAtTime(parameter.value, now);
  parameter.linearRampToValueAtTime(level, now + seconds);
}

export async function prepareAudio() {
  try {
    const available = initializeAudioGraph();
    if (!available) return false;
    if (audioContext.state === "suspended") await audioContext.resume();
    return audioContext.state === "running";
  } catch {
    return false;
  }
}

export function startBackgroundMusic() {
  if (musicWanted || !ensureMusicElement()) return;
  musicWanted = true;
  const generation = ++musicGeneration;

  let hasAudioGraph = false;
  try {
    hasAudioGraph = initializeAudioGraph();
    if (hasAudioGraph) connectMusic();
  } catch (error) {
    musicWanted = false;
    console.error("Pulse Grid audio could not be initialized.", error);
    return;
  }

  musicElement.preload = "auto";
  const audioReady = hasAudioGraph ? prepareAudio() : Promise.resolve(false);
  let playback;
  try {
    playback = musicElement.play();
  } catch (error) {
    musicWanted = false;
    console.error("Pulse Grid background music could not be played.", error);
    return;
  }

  void Promise.all([audioReady, playback])
    .then(([audioRunning]) => {
      if (!musicWanted || generation !== musicGeneration) return;
      if (hasAudioGraph && !audioRunning) return;
      fadeMusicTo(MUSIC_LEVEL, 0.9);
    })
    .catch((error) => {
      if (generation !== musicGeneration) return;
      musicWanted = false;
      console.error("Pulse Grid background music could not be played.", error);
    });
}

export function stopBackgroundMusic() {
  if (!musicWanted) return;
  musicWanted = false;
  const generation = ++musicGeneration;
  if (duckTimerId !== null) clearTimeout(duckTimerId);
  duckTimerId = null;
  fadeMusicTo(0);
  setTimeout(() => {
    if (musicWanted || generation !== musicGeneration || !musicElement) return;
    musicElement.pause();
    if (musicBus && audioContext) {
      musicBus.gain.cancelScheduledValues(audioContext.currentTime);
      musicBus.gain.setValueAtTime(0, audioContext.currentTime);
    }
  }, MUSIC_FADE_SECONDS * 1000 + 30);
}

function duckMusic() {
  if (!musicWanted || !audioContext || !musicBus) return;
  const now = audioContext.currentTime;
  const parameter = musicBus.gain;
  parameter.cancelScheduledValues(now);
  parameter.setValueAtTime(parameter.value, now);
  parameter.linearRampToValueAtTime(MUSIC_DUCK_LEVEL, now + 0.025);
  if (duckTimerId !== null) clearTimeout(duckTimerId);
  duckTimerId = setTimeout(() => {
    duckTimerId = null;
    if (musicWanted) fadeMusicTo(MUSIC_LEVEL, 0.22);
  }, 280);
}

function playTone({
  frequency,
  duration,
  volume,
  type = "sine",
  delay = 0,
}) {
  if (!audioContext || audioContext.state !== "running" || !effectsBus) return false;
  try {
    const startAt = audioContext.currentTime + delay;
    const oscillator = audioContext.createOscillator();
    const envelope = audioContext.createGain();
    oscillator.frequency.value = frequency;
    oscillator.type = type;
    envelope.gain.setValueAtTime(0.0001, startAt);
    envelope.gain.linearRampToValueAtTime(volume, startAt + 0.009);
    envelope.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    oscillator.connect(envelope);
    envelope.connect(effectsBus);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration + 0.01);
    return true;
  } catch {
    return false;
  }
}

function playSequence(notes, { duration, volume, interval, type = "triangle" }) {
  notes.forEach((frequency, index) => {
    playTone({
      frequency,
      duration,
      volume,
      type,
      delay: index * interval,
    });
  });
}

export function playCue(name, options = {}) {
  const combo = Math.max(0, Math.min(20, Math.floor(options.combo ?? 0)));
  const pitch = 1 + combo * 0.025;
  const overdrive = Boolean(options.overdrive);
  if (name !== "tick" && name !== "bank-tick") duckMusic();

  switch (name) {
    case "hit":
      playTone({ frequency: 587.33 * pitch, duration: 0.085, volume: 0.064, type: "triangle" });
      playTone({ frequency: 1174.66 * pitch, duration: 0.045, volume: 0.016, delay: 0.006 });
      if (overdrive) playTone({ frequency: 880 * pitch, duration: 0.07, volume: 0.024, type: "sine", delay: 0.01 });
      break;
    case "perfect":
      playSequence([783.99, 987.77, 1174.66].map((frequency) => frequency * pitch), {
        duration: 0.105,
        volume: 0.052,
        interval: 0.045,
      });
      if (overdrive) playTone({ frequency: 1567.98 * pitch, duration: 0.11, volume: 0.025, type: "sine", delay: 0.06 });
      break;
    case "charged":
      playSequence([392, 587.33, 783.99, 1174.66], {
        duration: 0.14,
        volume: 0.055,
        interval: 0.035,
      });
      break;
    case "chain":
      playSequence([659.25, 880, 1318.51].map((frequency) => frequency * pitch), {
        duration: 0.075,
        volume: 0.05,
        interval: 0.04,
      });
      break;
    case "tick":
      playTone({ frequency: 1174.66, duration: 0.032, volume: 0.016, type: "sine" });
      break;
    case "fault":
      playTone({ frequency: 220, duration: 0.1, volume: 0.045, type: "triangle" });
      playTone({ frequency: 164.81, duration: 0.12, volume: 0.035, type: "sine", delay: 0.035 });
      break;
    case "strike":
      playTone({ frequency: 164.81, duration: 0.18, volume: 0.06, type: "triangle" });
      playTone({ frequency: 110, duration: 0.2, volume: 0.045, type: "sine", delay: 0.055 });
      break;
    case "trap":
      playTone({ frequency: 196, duration: 0.07, volume: 0.055, type: "sawtooth" });
      playTone({ frequency: 98, duration: 0.22, volume: 0.06, type: "sawtooth", delay: 0.05 });
      break;
    case "trap-warn":
      playTone({ frequency: 311.13, duration: 0.038, volume: 0.022, type: "sawtooth" });
      break;
    case "drop":
      playSequence([1174.66, 1567.98, 2093], {
        duration: 0.07,
        volume: 0.032,
        interval: 0.045,
        type: "sine",
      });
      break;
    case "fever":
      playSequence([523.25, 659.25, 783.99, 1046.5, 1318.51], {
        duration: 0.15,
        volume: 0.05,
        interval: 0.065,
      });
      break;
    case "bank":
      playSequence([523.25, 659.25, 783.99, 1046.5], {
        duration: 0.17,
        volume: 0.05,
        interval: 0.075,
      });
      break;
    case "bank-tick": {
      const step = Math.max(0, Math.min(18, Math.floor(options.step ?? 0)));
      playTone({
        frequency: 660 * (1 + step * 0.045),
        duration: 0.045,
        volume: 0.036,
        type: "triangle",
      });
      break;
    }
    case "bank-jackpot":
      playSequence([523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98], {
        duration: 0.19,
        volume: 0.056,
        interval: 0.05,
        type: "triangle",
      });
      break;
    case "unlock":
      playSequence([587.33, 739.99, 880, 1174.66], {
        duration: 0.16,
        volume: 0.055,
        interval: 0.055,
        type: "triangle",
      });
      break;
    case "combo-up":
      playSequence([659.25, 880, 1174.66], {
        duration: 0.09,
        volume: 0.042,
        interval: 0.035,
        type: "sine",
      });
      break;
    case "record":
      playSequence([783.99, 987.77, 1174.66, 1567.98], {
        duration: 0.16,
        volume: 0.052,
        interval: 0.07,
      });
      break;
    default:
      break;
  }
}
