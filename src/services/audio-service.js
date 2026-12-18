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

function playTone({ frequency, duration, volume, type = "sine" }) {
  if (!audioContext || audioContext.state !== "running") return false;
  try {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.frequency.value = frequency;
    oscillator.type = type;
    gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      volume,
      audioContext.currentTime + 0.015,
    );
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      audioContext.currentTime + duration,
    );
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration + 0.01);
    return true;
  } catch {
    return false;
  }
}

export function playSignalRunHit(multiplier = 1) {
  const pitch = Math.min(1.3, 1 + Math.max(0, Math.min(4, multiplier - 1)) * 0.06);
  playTone({
    frequency: 600 * pitch,
    duration: 0.11,
    volume: 0.085,
    type: "triangle",
  });
  window.setTimeout(() => {
    playTone({
      frequency: 900 * pitch,
      duration: 0.1,
      volume: 0.055,
      type: "sine",
    });
  }, 55);
}

export function playSignalRunRecord() {
  [660, 830, 990].forEach((frequency, index) => {
    window.setTimeout(() => {
      playTone({
        frequency,
        duration: 0.13,
        volume: 0.055,
        type: "triangle",
      });
    }, index * 75);
  });
}
