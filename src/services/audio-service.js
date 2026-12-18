let audioContext = null;

export async function prepareAudio() {
  const AudioContextConstructor =
    globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioContextConstructor) return false;
  try {
    audioContext ??= new AudioContextConstructor();
    if (audioContext.state === "suspended") await audioContext.resume();
    return audioContext.state === "running";
  } catch {
    return false;
  }
}

function playTone({ frequency, duration, volume, type = "sine", delay = 0 }) {
  if (!audioContext || audioContext.state !== "running") return false;
  try {
    const startAt = audioContext.currentTime + delay;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.frequency.value = frequency;
    oscillator.type = type;
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration + 0.01);
    return true;
  } catch {
    return false;
  }
}

function sequence(notes) {
  notes.forEach((note, index) => {
    window.setTimeout(() => playTone(note), index * (note.gap ?? 0));
  });
}

export function playCue(name, options = {}) {
  const combo = Math.max(0, Math.min(20, Math.floor(options.combo ?? 0)));
  const pitch = 1 + combo * 0.025;
  switch (name) {
    case "hit":
      playTone({ frequency: 620 * pitch, duration: 0.09, volume: 0.07, type: "triangle" });
      break;
    case "perfect":
      playTone({ frequency: 760 * pitch, duration: 0.09, volume: 0.075, type: "triangle" });
      playTone({ frequency: 980 * pitch, duration: 0.08, volume: 0.04, delay: 0.05 });
      break;
    case "charged":
      playTone({ frequency: 520, duration: 0.1, volume: 0.07, type: "square" });
      playTone({ frequency: 780, duration: 0.12, volume: 0.06, delay: 0.06 });
      break;
    case "chain":
      playTone({ frequency: 680, duration: 0.06, volume: 0.06, type: "triangle" });
      playTone({ frequency: 1020, duration: 0.07, volume: 0.05, delay: 0.045 });
      break;
    case "fault":
      playTone({ frequency: 180, duration: 0.11, volume: 0.06, type: "sawtooth" });
      break;
    case "strike":
      sequence([
        { frequency: 260, duration: 0.12, volume: 0.075, type: "sawtooth" },
        { frequency: 190, duration: 0.16, volume: 0.07, type: "sawtooth", gap: 90 },
      ]);
      break;
    case "fever":
      [660, 830, 990, 1320].forEach((frequency, index) => {
        playTone({ frequency, duration: 0.14, volume: 0.055, type: "triangle", delay: index * 0.07 });
      });
      break;
    case "bank":
      [523, 659, 784].forEach((frequency, index) => {
        playTone({ frequency, duration: 0.16, volume: 0.055, delay: index * 0.08 });
      });
      break;
    case "record":
      [660, 830, 990].forEach((frequency, index) => {
        playTone({ frequency, duration: 0.13, volume: 0.055, type: "triangle", delay: index * 0.075 });
      });
      break;
    default:
      break;
  }
}

export function playSignalRunHit(multiplier = 1) {
  playCue("hit", { combo: multiplier - 1 });
}

export function playSignalRunRecord() {
  playCue("record");
}
