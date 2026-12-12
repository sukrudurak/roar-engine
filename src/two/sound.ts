/**
 * Sound for 2D games (Web Audio). Downloaded the first time a game calls scene.sound().
 * @internal
 */
import type { Sound } from '../types2d';

/** An audio context that was closed (scene ended) or not allowed yet rejects; that is expected, not an error. */
const quietAudio = () => undefined;

let ctx: AudioContext | undefined;
let quiet = false;
const cache = new Map<string, Promise<AudioBuffer>>();

/** One shared audio system for the whole page. Browsers start it after the first click or key. */
function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    if (quiet) ctx.suspend().catch(quietAudio);
    const wake = () => { if (!quiet) ctx?.resume().catch(quietAudio); };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
  }
  return ctx;
}

/** Turn every sound on the page off or back on (Game.muted uses this). */
export function muteAll(on: boolean): void {
  quiet = on;
  if (ctx) (on ? ctx.suspend() : ctx.resume()).catch(quietAudio);
}

function load(url: string): Promise<AudioBuffer> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`[Roar.js] Could not load the sound "${url}" (${r.status}).`);
        return r.arrayBuffer();
      })
      .then((b) => audio().decodeAudioData(b));
    cache.set(url, p);
  }
  return p;
}

export interface SoundHandle extends Sound {
  /** @internal stop everything when the scene ends */
  dispose(): void;
}

export async function makeSound(url: string, opts: { loop?: boolean; volume?: number }): Promise<SoundHandle> {
  const ac = audio();
  const buffer = await load(url);
  const gain = ac.createGain();
  gain.gain.value = opts.volume ?? 1;
  gain.connect(ac.destination);
  const playing = new Set<AudioBufferSourceNode>();

  const stop = () => {
    for (const s of playing) {
      try { s.stop(); } catch { /* already ended */ }
    }
    playing.clear();
  };

  return {
    play(p = {}) {
      if (ac.state === 'suspended') ac.resume().catch(quietAudio);
      // A looping sound plays once at a time; short effects can overlap (coins, jumps).
      if (opts.loop) stop();
      const src = ac.createBufferSource();
      src.buffer = buffer;
      src.loop = !!opts.loop;
      src.playbackRate.value = p.rate ?? 1;
      let out: AudioNode = gain;
      if (p.volume !== undefined) {
        const g = ac.createGain();
        g.gain.value = p.volume;
        g.connect(gain);
        out = g;
      }
      src.connect(out);
      src.onended = () => playing.delete(src);
      playing.add(src);
      src.start();
    },
    stop,
    volume(v: number) {
      gain.gain.value = v;
    },
    dispose() {
      stop();
      gain.disconnect();
    },
  };
}
