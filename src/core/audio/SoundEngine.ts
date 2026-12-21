export type SoundType =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'brilliant'
  | 'success'
  | 'error'
  | 'click'
  | 'victory';

/**
 * Zero-dependency Web Audio API tactile sound synthesizer.
 * Works 100% offline with crisp wooden board acoustics and clean UI cues.
 */
class WebAudioSoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;

  setEnabled(value: boolean): void {
    this.enabled = value;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
    endFreq?: number,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  play(sound: SoundType): void {
    if (!this.enabled) return;
    try {
      switch (sound) {
        case 'move':
          // Tactile wooden piece tap
          this.tone(195, 0.065, 'triangle', 0.22, 0, 95);
          break;
        case 'capture':
          // Punchier woody snap
          this.tone(260, 0.075, 'triangle', 0.28, 0, 82);
          this.tone(540, 0.045, 'sine', 0.12, 0.015, 220);
          break;
        case 'castle':
          this.tone(195, 0.06, 'triangle', 0.2, 0, 95);
          this.tone(235, 0.065, 'triangle', 0.22, 0.09, 110);
          break;
        case 'check':
          this.tone(660, 0.11, 'sine', 0.16, 0);
          this.tone(880, 0.13, 'triangle', 0.16, 0.06);
          break;
        case 'brilliant':
          this.tone(523.25, 0.12, 'triangle', 0.16, 0);
          this.tone(659.25, 0.12, 'triangle', 0.16, 0.065);
          this.tone(783.99, 0.14, 'triangle', 0.16, 0.13);
          this.tone(1046.5, 0.24, 'sine', 0.18, 0.2);
          break;
        case 'success':
          this.tone(587.33, 0.11, 'triangle', 0.15, 0);
          this.tone(880, 0.18, 'sine', 0.16, 0.08);
          break;
        case 'error':
          this.tone(210, 0.12, 'sawtooth', 0.09, 0, 150);
          this.tone(155, 0.18, 'sawtooth', 0.08, 0.09, 120);
          break;
        case 'click':
          this.tone(420, 0.03, 'sine', 0.07, 0, 280);
          break;
        case 'victory':
          this.tone(523.25, 0.14, 'triangle', 0.16, 0);
          this.tone(659.25, 0.14, 'triangle', 0.16, 0.1);
          this.tone(783.99, 0.16, 'triangle', 0.18, 0.2);
          this.tone(1046.5, 0.34, 'triangle', 0.2, 0.3);
          break;
      }
    } catch {
      // Ignore Web Audio autoplay blocks until first gesture
    }
  }
}

export const soundEngine = new WebAudioSoundEngine();
