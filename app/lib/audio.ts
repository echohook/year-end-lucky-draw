// Optional self-hosted audio files under /public/sfx/.
// Falls back seamlessly to zero-dependency Web Audio synthesis if absent.
const LOCAL_ROLL_SOUND_URL = "/sfx/roll.mp3";
const LOCAL_FANFARE_URL = "/sfx/fanfare.mp3";

let rollTickIndex = 0;

export async function loadLocalAudioBuffers(context: AudioContext): Promise<{
  rollSound: AudioBuffer | null;
  fanfare: AudioBuffer | null;
}> {
  async function tryLoad(url: string): Promise<AudioBuffer | null> {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.startsWith("audio/")) return null;
      const buffer = await response.arrayBuffer();
      return await context.decodeAudioData(buffer);
    } catch {
      return null;
    }
  }

  const [rollSound, fanfare] = await Promise.all([
    tryLoad(LOCAL_ROLL_SOUND_URL),
    tryLoad(LOCAL_FANFARE_URL),
  ]);
  return { rollSound, fanfare };
}

export function playRollTick(context: AudioContext, progress: number, muted: boolean) {
  if (muted) return;
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const notes = [0, 4, 7, 12, 7, 4];
  const semitone = notes[rollTickIndex % notes.length];
  const baseFrequency = 430 - progress * 105;
  const frequency = baseFrequency * Math.pow(2, semitone / 12);
  oscillator.type = rollTickIndex % 3 === 2 ? "sine" : "triangle";
  oscillator.frequency.setValueAtTime(frequency, now);
  oscillator.frequency.exponentialRampToValueAtTime(
    frequency * (progress > 0.72 ? 0.96 : 1.035),
    now + 0.07,
  );
  gain.gain.setValueAtTime(0.075 * (1 - progress * 0.3), now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.08);
  rollTickIndex += 1;
}

export function playSlotStopChime(context: AudioContext, muted: boolean) {
  if (muted) return;
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(880, now);
  oscillator.frequency.exponentialRampToValueAtTime(1174.66, now + 0.12);
  gain.gain.setValueAtTime(0.11, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.3);
}

export function playFinalCheer(context: AudioContext, muted: boolean) {
  if (muted) return;
  const now = context.currentTime;
  const buffer = context.createBuffer(1, context.sampleRate * 2.3, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / data.length);
  }
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const crowdGain = context.createGain();
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.frequency.value = 1150;
  filter.Q.value = 0.7;
  crowdGain.gain.setValueAtTime(0.0001, now);
  crowdGain.gain.exponentialRampToValueAtTime(0.19, now + 0.18);
  crowdGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.3);
  source.connect(filter).connect(crowdGain).connect(context.destination);
  source.start(now);

  [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, now + index * 0.08);
    gain.gain.setValueAtTime(0.0001, now + index * 0.08);
    gain.gain.exponentialRampToValueAtTime(0.13, now + 0.08 + index * 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.15 + index * 0.08);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now + index * 0.08);
    oscillator.stop(now + 1.25 + index * 0.08);
  });
}

export function playCelebrationFanfare(
  context: AudioContext,
  fanfare: AudioBuffer | null,
  muted: boolean,
) {
  if (muted) return;
  if (!fanfare) {
    playFinalCheer(context, muted);
    return;
  }
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = fanfare;
  gain.gain.setValueAtTime(0.88, context.currentTime);
  source.connect(gain).connect(context.destination);
  source.start();
}

export function startRollingSound(
  context: AudioContext,
  rollSound: AudioBuffer | null,
  durationMs: number,
  muted: boolean,
): AudioBufferSourceNode | null {
  if (muted || !rollSound) return null;
  const source = context.createBufferSource();
  const gain = context.createGain();
  const now = context.currentTime;
  const durationSec = durationMs / 1000;
  source.buffer = rollSound;
  source.loop = true;
  source.playbackRate.setValueAtTime(1.08, now);
  source.playbackRate.linearRampToValueAtTime(0.82, now + durationSec);
  gain.gain.setValueAtTime(0.58, now);
  gain.gain.setValueAtTime(0.58, now + Math.max(0, durationSec - 0.18));
  gain.gain.linearRampToValueAtTime(0.0001, now + durationSec);
  source.connect(gain).connect(context.destination);
  source.start(now);
  source.stop(now + durationSec + 0.02);
  return source;
}
