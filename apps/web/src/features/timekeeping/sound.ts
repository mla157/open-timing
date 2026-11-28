/**
 * The sounds of the timekeeping view: a short beep that confirms a recorded time (Req 17.15) and
 * a lower double tone that warns about an unknown start number (Req 16.3). Made with the Web
 * Audio API, so no audio files have to be cached for offline use.
 */
export type SoundKind = 'confirm' | 'warning';

export interface SoundPlayer {
  /** Plays the sound. Does nothing, and never throws, when the browser cannot play it. */
  play(kind: SoundKind): void;
  /**
   * Call it from a click or key handler. Browsers start audio only after a gesture; the first
   * call prepares the audio context so that later sounds (for example from a key press that is
   * not a gesture of the page) are allowed.
   */
  prepare(): void;
}

interface Tone {
  frequencyHz: number;
  startS: number;
  durationS: number;
}

const TONES: Record<SoundKind, readonly Tone[]> = {
  confirm: [{ frequencyHz: 880, startS: 0, durationS: 0.09 }],
  warning: [
    { frequencyHz: 220, startS: 0, durationS: 0.14 },
    { frequencyHz: 220, startS: 0.2, durationS: 0.14 },
  ],
};

type AudioContextConstructor = new () => AudioContext;

function audioContextConstructor(): AudioContextConstructor | undefined {
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext;
}

export function createWebAudioPlayer(): SoundPlayer {
  let context: AudioContext | undefined;
  const ensure = (): AudioContext | undefined => {
    if (context !== undefined) return context;
    const Constructor = audioContextConstructor();
    if (Constructor === undefined) return undefined;
    try {
      context = new Constructor();
    } catch {
      return undefined;
    }
    return context;
  };
  return {
    prepare() {
      const audio = ensure();
      if (audio?.state === 'suspended') void audio.resume().catch(() => undefined);
    },
    play(kind) {
      try {
        const audio = ensure();
        if (audio === undefined) return;
        if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
        const origin = audio.currentTime;
        for (const tone of TONES[kind]) {
          const oscillator = audio.createOscillator();
          const gain = audio.createGain();
          oscillator.type = 'sine';
          oscillator.frequency.value = tone.frequencyHz;
          const start = origin + tone.startS;
          const end = start + tone.durationS;
          // A short fade avoids a click at the start and the end of the tone.
          gain.gain.setValueAtTime(0, start);
          gain.gain.linearRampToValueAtTime(0.3, start + 0.01);
          gain.gain.setValueAtTime(0.3, end - 0.02);
          gain.gain.linearRampToValueAtTime(0, end);
          oscillator.connect(gain);
          gain.connect(audio.destination);
          oscillator.start(start);
          oscillator.stop(end);
        }
      } catch {
        // A sound is never worth failing a recording for.
      }
    },
  };
}
