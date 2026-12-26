import type { Locale } from '../storage/types';

export type VoiceVerbosity = 'off' | 'moves' | 'coach' | 'blindfold';
export type SpeechCategory = 'move' | 'coach' | 'blindfold' | 'ui';

/**
 * Pluggable TTS backend contract (e.g. local neural TTS such as Kokoro-82M in P3).
 * When registered and `isReady()` returns true, `WebSpeechEngine` delegates speech to it
 * and falls back transparently to browser `speechSynthesis` if it returns `false` or throws.
 */
export interface ExternalTtsProvider {
  id: string;
  label: string;
  isReady(): boolean;
  speak(text: string, locale: Locale, rate: number): Promise<boolean>;
  stop(): void;
}

export interface SpeakOptions {
  /** Overrides engine default locale for this utterance. */
  locale?: Locale;
  /** Overrides engine rate for this utterance (clamped to 0.75..1.5). */
  rate?: number;
  /** Cancels any active speech before speaking (default: true for rapid move scrubbing). */
  interrupt?: boolean;
  /** Verbosity category checked against current `VoiceVerbosity`. */
  category?: SpeechCategory;
  /** Speaks even when verbosity is `'off'` or filters out `category` (e.g. explicit preview). */
  force?: boolean;
}

export const VOICE_RATE_MIN = 0.75;
export const VOICE_RATE_MAX = 1.5;
export const DEFAULT_VOICE_RATE = 1.0;

const CHROME_RESUME_INTERVAL_MS = 10_000;

const PREFERRED_LOCALE_TAGS: Record<Locale, readonly string[]> = {
  en: ['en-us', 'en-gb', 'en-ca', 'en-au'],
  es: ['es-es', 'es-mx', 'es-us', 'es-419', 'es-ar', 'es-co'],
};

const QUALITY_VOICE_PATTERN =
  /natural|enhanced|premium|neural|siri|samantha|daniel|karen|moira|monica|paulina|jorge|marisol|elena/i;

function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) return DEFAULT_VOICE_RATE;
  return Math.min(VOICE_RATE_MAX, Math.max(VOICE_RATE_MIN, Math.round(rate * 100) / 100));
}

function normalizeLang(lang: string): string {
  return lang.trim().toLowerCase().replace(/_/g, '-');
}

function matchesLocale(voiceLang: string, locale: Locale): boolean {
  const normalized = normalizeLang(voiceLang);
  return normalized === locale || normalized.startsWith(`${locale}-`);
}

function scoreVoice(voice: SpeechSynthesisVoice, locale: Locale): number {
  let score = 0;
  const lang = normalizeLang(voice.lang || '');

  // Strongly prefer local/offline voices for zero latency and offline-first privacy
  if (voice.localService) {
    score += 100;
  }

  const preferredTags = PREFERRED_LOCALE_TAGS[locale];
  const tagIdx = preferredTags.indexOf(lang);
  if (tagIdx !== -1) {
    score += 24 - tagIdx * 3;
  } else if (lang === locale) {
    score += 12;
  }

  if (QUALITY_VOICE_PATTERN.test(voice.name || '')) {
    score += 15;
  }

  if (voice.default) {
    score += 10;
  }

  return score;
}

function isMobileUserAgent(): boolean {
  if (typeof navigator === 'undefined' || !navigator.userAgent) return false;
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}

/**
 * Zero-dependency browser Web Speech API engine with offline voice prioritization,
 * iOS Safari gesture unlocking, barge-in cancellation, Chrome long-utterance guard,
 * and an external neural TTS plugin slot for future Kokoro-82M integration.
 */
export class WebSpeechEngine {
  private verbosity: VoiceVerbosity = 'off';
  private rate = DEFAULT_VOICE_RATE;
  private locale: Locale = 'en';
  private voices: SpeechSynthesisVoice[] = [];
  private preferredVoiceURI: Partial<Record<Locale, string>> = {};
  private externalProvider: ExternalTtsProvider | null = null;

  private unlocked = false;
  private speaking = false;
  private speakSeq = 0;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private activeResolve: ((completed: boolean) => void) | null = null;
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;

  private voicesListenerAttached = false;
  private unlockListenersAttached = false;
  private readonly handleVoicesChanged: () => void;
  private readonly handleGestureUnlock: () => void;

  constructor() {
    this.handleVoicesChanged = () => {
      this.refreshVoices();
    };
    this.handleGestureUnlock = () => {
      this.unlock();
    };
    this.initBrowserHooks();
  }

  private getSynth(): SpeechSynthesis | null {
    if (typeof window === 'undefined') return null;
    try {
      const synth = window.speechSynthesis;
      if (!synth || typeof synth.speak !== 'function') return null;
      return synth;
    } catch {
      return null;
    }
  }

  private initBrowserHooks(): void {
    const synth = this.getSynth();
    if (synth) {
      this.refreshVoices();
      if (!this.voicesListenerAttached) {
        this.voicesListenerAttached = true;
        if (typeof synth.addEventListener === 'function') {
          synth.addEventListener('voiceschanged', this.handleVoicesChanged);
        } else {
          synth.onvoiceschanged = this.handleVoicesChanged;
        }
      }
    }

    if (!this.unlockListenersAttached && typeof window !== 'undefined') {
      this.unlockListenersAttached = true;
      window.addEventListener('pointerdown', this.handleGestureUnlock, {
        once: true,
        passive: true,
      });
      window.addEventListener('keydown', this.handleGestureUnlock, {
        once: true,
        passive: true,
      });
    }
  }

  /**
   * Returns true if browser Web Speech API synthesis is available in this environment.
   */
  isNativeSpeechSupported(): boolean {
    return this.getSynth() !== null && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  /**
   * Returns true if either a ready external TTS provider or native Web Speech API is available.
   */
  isSupported(): boolean {
    if (this.externalProvider) {
      try {
        if (this.externalProvider.isReady()) return true;
      } catch {
        // Ignore broken provider readiness probe and fall back to native support check
      }
    }
    return this.isNativeSpeechSupported();
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  getVerbosity(): VoiceVerbosity {
    return this.verbosity;
  }

  setVerbosity(verbosity: VoiceVerbosity): void {
    this.verbosity = verbosity;
    if (verbosity === 'off') {
      this.stop();
    }
  }

  getRate(): number {
    return this.rate;
  }

  setRate(rate: number): void {
    this.rate = clampRate(rate);
  }

  getLocale(): Locale {
    return this.locale;
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
  }

  /**
   * Registers (or clears with `null`) an external TTS provider such as Kokoro-82M.
   */
  registerExternalProvider(provider: ExternalTtsProvider | null): void {
    if (this.externalProvider && this.externalProvider !== provider) {
      try {
        this.externalProvider.stop();
      } catch {
        // Ignore external provider stop errors
      }
    }
    this.externalProvider = provider;
  }

  getExternalProvider(): ExternalTtsProvider | null {
    return this.externalProvider;
  }

  getActiveEngineLabel(): string {
    if (this.externalProvider) {
      try {
        if (this.externalProvider.isReady()) {
          return this.externalProvider.label;
        }
      } catch {
        // Fall through to native label
      }
    }
    return this.isNativeSpeechSupported() ? 'Web Speech' : 'Unavailable';
  }

  /**
   * Reloads voices from `window.speechSynthesis.getVoices()`.
   */
  refreshVoices(): SpeechSynthesisVoice[] {
    const synth = this.getSynth();
    if (!synth || typeof synth.getVoices !== 'function') {
      this.voices = [];
      return this.voices;
    }
    try {
      const list = synth.getVoices();
      this.voices = Array.isArray(list) ? list : [];
    } catch {
      this.voices = [];
    }
    return this.voices;
  }

  /**
   * Lists loaded voices, optionally filtered to a specific ELOQUEST locale (`'en'` or `'es'`)
   * and sorted with local offline voices first.
   */
  getAvailableVoices(locale?: Locale): SpeechSynthesisVoice[] {
    if (this.voices.length === 0) {
      this.refreshVoices();
    }
    if (!locale) {
      return [...this.voices];
    }
    return this.voices
      .filter((v) => matchesLocale(v.lang || '', locale))
      .sort((a, b) => scoreVoice(b, locale) - scoreVoice(a, locale));
  }

  /**
   * Optionally pins a preferred `voiceURI` for a locale (pass `null` to restore auto-selection).
   */
  setPreferredVoiceURI(locale: Locale, voiceURI: string | null): void {
    if (voiceURI) {
      this.preferredVoiceURI[locale] = voiceURI;
    } else {
      delete this.preferredVoiceURI[locale];
    }
  }

  /**
   * Selects the best available voice for `locale`, prioritizing `localService === true` offline voices.
   */
  selectVoice(locale: Locale): SpeechSynthesisVoice | null {
    const candidates = this.getAvailableVoices(locale);
    if (candidates.length === 0) return null;

    const pinnedUri = this.preferredVoiceURI[locale];
    if (pinnedUri) {
      const pinned = candidates.find((v) => v.voiceURI === pinnedUri);
      if (pinned) return pinned;
    }

    return candidates[0] ?? null;
  }

  /**
   * Returns whether a speech request in `category` is permitted by the current `verbosity`.
   */
  shouldSpeak(category?: SpeechCategory, force?: boolean): boolean {
    if (force) return true;
    if (this.verbosity === 'off') return false;
    if (!category || category === 'ui') return true;
    if (this.verbosity === 'moves') {
      return category === 'move';
    }
    if (this.verbosity === 'coach') {
      return category === 'move' || category === 'coach';
    }
    // 'blindfold' speaks moves, coach lines, and blindfold announcements
    return true;
  }

  /**
   * Unlocks `speechSynthesis` inside a user gesture (required by iOS/iPadOS Safari
   * before async move callbacks can speak).
   */
  unlock(): void {
    if (this.unlocked) return;
    const synth = this.getSynth();
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;

    try {
      this.unlocked = true;
      if (synth.speaking || synth.pending) {
        return;
      }
      const primer = new SpeechSynthesisUtterance('');
      primer.volume = 0;
      primer.rate = 1;
      synth.speak(primer);
    } catch {
      // Allow retry on next user gesture if the browser blocked the primer
      this.unlocked = false;
    }
  }

  private clearKeepAliveTimer(): void {
    if (this.keepAliveTimer !== null) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }

  private startKeepAliveTimer(synth: SpeechSynthesis): void {
    this.clearKeepAliveTimer();
    if (isMobileUserAgent()) return;

    // Chrome desktop can silently suspend long utterances after ~14s.
    // Periodically nudging pause/resume (or resume when paused) keeps synthesis alive.
    this.keepAliveTimer = setInterval(() => {
      try {
        if (!this.speaking || !synth.speaking) {
          this.clearKeepAliveTimer();
          return;
        }
        if (synth.paused && typeof synth.resume === 'function') {
          synth.resume();
        } else if (typeof synth.pause === 'function' && typeof synth.resume === 'function') {
          synth.pause();
          synth.resume();
        }
      } catch {
        this.clearKeepAliveTimer();
      }
    }, CHROME_RESUME_INTERVAL_MS);
  }

  private settleActive(completed: boolean): void {
    this.clearKeepAliveTimer();
    this.activeUtterance = null;
    this.speaking = false;
    const resolve = this.activeResolve;
    this.activeResolve = null;
    if (resolve) {
      resolve(completed);
    }
  }

  /**
   * Immediately stops any active speech (both external TTS providers and Web Speech API).
   */
  stop(): void {
    this.speakSeq += 1;
    this.settleActive(false);

    if (this.externalProvider) {
      try {
        this.externalProvider.stop();
      } catch {
        // Ignore external provider stop errors
      }
    }

    const synth = this.getSynth();
    if (synth && typeof synth.cancel === 'function') {
      try {
        synth.cancel();
      } catch {
        // Ignore browser cancellation errors
      }
    }
  }

  /**
   * Speaks `text` using the active external TTS provider (if ready) or native `speechSynthesis`.
   * Resolves to `true` when spoken to completion, or `false` when skipped, interrupted, or unavailable.
   */
  async speak(text: string, opts?: SpeakOptions): Promise<boolean> {
    const cleaned = text.trim();
    if (!cleaned) return false;
    if (!this.shouldSpeak(opts?.category, opts?.force)) return false;

    const shouldInterrupt = opts?.interrupt !== false;
    if (shouldInterrupt) {
      this.stop();
    }

    const seq = ++this.speakSeq;
    const locale = opts?.locale ?? this.locale;
    const rate = opts?.rate !== undefined ? clampRate(opts.rate) : this.rate;

    // 1. Try ready external neural TTS provider first (e.g., P3 Kokoro-82M)
    const provider = this.externalProvider;
    if (provider) {
      let providerReady = false;
      try {
        providerReady = provider.isReady();
      } catch {
        providerReady = false;
      }

      if (providerReady) {
        this.speaking = true;
        try {
          const spoken = await provider.speak(cleaned, locale, rate);
          if (seq !== this.speakSeq) {
            return false;
          }
          if (spoken) {
            this.speaking = false;
            return true;
          }
        } catch {
          if (seq !== this.speakSeq) {
            return false;
          }
          // Fall through to native Web Speech API
        }
        this.speaking = false;
      }
    }

    // 2. Native browser Web Speech API fallback
    const synth = this.getSynth();
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
      return false;
    }

    if (seq !== this.speakSeq) {
      return false;
    }

    return new Promise<boolean>((resolve) => {
      const voice = this.selectVoice(locale);
      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.lang = voice?.lang || (locale === 'es' ? 'es-ES' : 'en-US');
      if (voice) {
        utterance.voice = voice;
      }
      utterance.rate = rate;
      utterance.pitch = 1;
      utterance.volume = 1;

      this.activeUtterance = utterance;
      this.speaking = true;

      const finish = (completed: boolean) => {
        if (this.activeUtterance === utterance) {
          this.settleActive(completed);
        } else {
          resolve(completed);
        }
      };

      this.activeResolve = resolve;

      utterance.onend = () => {
        finish(true);
      };
      utterance.onerror = () => {
        finish(false);
      };

      try {
        this.startKeepAliveTimer(synth);
        synth.speak(utterance);
      } catch {
        finish(false);
      }
    });
  }

  /**
   * Stops playback and detaches browser event listeners (useful for tests or teardown).
   */
  dispose(): void {
    this.stop();
    const synth = this.getSynth();
    if (synth && this.voicesListenerAttached) {
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', this.handleVoicesChanged);
      } else if (synth.onvoiceschanged === this.handleVoicesChanged) {
        synth.onvoiceschanged = null;
      }
    }
    this.voicesListenerAttached = false;

    if (typeof window !== 'undefined' && this.unlockListenersAttached) {
      window.removeEventListener('pointerdown', this.handleGestureUnlock);
      window.removeEventListener('keydown', this.handleGestureUnlock);
    }
    this.unlockListenersAttached = false;
  }
}

export const webSpeechEngine = new WebSpeechEngine();
