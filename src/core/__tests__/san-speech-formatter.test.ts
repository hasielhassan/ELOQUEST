import { Chess } from 'chess.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatBlindfoldMoveAnnouncement,
  formatEvalForSpeech,
  formatGameStatusForSpeech,
  formatPieceForSpeech,
  formatSanForSpeech,
} from '../audio/SanSpeechFormatter';
import {
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
  WebSpeechEngine,
  type ExternalTtsProvider,
} from '../audio/WebSpeechEngine';
import { extractMoveFacts } from '../training/ChessFactExtractor';

describe('SanSpeechFormatter', () => {
  it('formats regular piece and pawn moves in EN and ES', () => {
    expect(formatSanForSpeech('e4', 'en')).toBe('e4');
    expect(formatSanForSpeech('e4', 'es')).toBe('e4');

    expect(formatSanForSpeech('Nf3', 'en')).toBe('Knight to f3');
    expect(formatSanForSpeech('Nf3', 'es')).toBe('Caballo a f3');

    expect(formatSanForSpeech('Bc4', 'en')).toBe('Bishop to c4');
    expect(formatSanForSpeech('Bc4', 'es')).toBe('Alfil a c4');

    expect(formatSanForSpeech('Qd2', 'en')).toBe('Queen to d2');
    expect(formatSanForSpeech('Qd2', 'es')).toBe('Dama a d2');

    expect(formatSanForSpeech('Kf1', 'en')).toBe('King to f1');
    expect(formatSanForSpeech('Kf1', 'es')).toBe('Rey a f1');

    expect(formatPieceForSpeech('p', 'en')).toBe('Pawn');
    expect(formatPieceForSpeech('p', 'es')).toBe('Peón');
  });

  it('formats piece captures, pawn captures, checks, and checkmates in EN and ES', () => {
    expect(formatSanForSpeech('Nxf7+', 'en')).toBe('Knight takes f7, check');
    expect(formatSanForSpeech('Nxf7+', 'es')).toBe('Caballo por f7, jaque');

    expect(formatSanForSpeech('exd5', 'en')).toBe('e takes d5');
    expect(formatSanForSpeech('exd5', 'es')).toBe('e por d5');

    expect(formatSanForSpeech('exd5+', 'en')).toBe('e takes d5, check');
    expect(formatSanForSpeech('exd5+', 'es')).toBe('e por d5, jaque');

    expect(formatSanForSpeech('Qxf7#', 'en')).toBe('Queen takes f7, checkmate');
    expect(formatSanForSpeech('Qxf7#', 'es')).toBe('Dama por f7, jaque mate');

    // Handles trailing commentary glyphs and en passant cleanly
    expect(formatSanForSpeech('Nxf7+!!', 'en')).toBe('Knight takes f7, check');
    expect(formatSanForSpeech('exd6 e.p.', 'en')).toBe('e takes d6, en passant');
    expect(formatSanForSpeech('exd6 e.p.', 'es')).toBe('e por d6, al paso');
  });

  it('formats file, rank, and full-square disambiguation in EN and ES', () => {
    expect(formatSanForSpeech('Nbd7', 'en')).toBe('Knight from b to d7');
    expect(formatSanForSpeech('Nbd7', 'es')).toBe('Caballo de b a d7');

    expect(formatSanForSpeech('Nbxd7', 'en')).toBe('Knight from b takes d7');
    expect(formatSanForSpeech('Nbxd7', 'es')).toBe('Caballo de b por d7');

    expect(formatSanForSpeech('R1e2', 'en')).toBe('Rook from rank 1 to e2');
    expect(formatSanForSpeech('R1e2', 'es')).toBe('Torre de fila 1 a e2');

    expect(formatSanForSpeech('R1xe2+', 'en')).toBe('Rook from rank 1 takes e2, check');
    expect(formatSanForSpeech('R1xe2+', 'es')).toBe('Torre de fila 1 por e2, jaque');

    expect(formatSanForSpeech('Qh4e1', 'en')).toBe('Queen from h4 to e1');
    expect(formatSanForSpeech('Qh4e1', 'es')).toBe('Dama de h4 a e1');

    expect(formatSanForSpeech('Qh4xe1#', 'en')).toBe('Queen from h4 takes e1, checkmate');
    expect(formatSanForSpeech('Qh4xe1#', 'es')).toBe('Dama de h4 por e1, jaque mate');
  });

  it('formats promotions (plain and capture) in EN and ES', () => {
    expect(formatSanForSpeech('e8=Q#', 'en')).toBe('e8 promotes to Queen, checkmate');
    expect(formatSanForSpeech('e8=Q#', 'es')).toBe('e8 corona a Dama, jaque mate');

    expect(formatSanForSpeech('a1=N+', 'en')).toBe('a1 promotes to Knight, check');
    expect(formatSanForSpeech('a1=N+', 'es')).toBe('a1 corona a Caballo, jaque');

    expect(formatSanForSpeech('exd8=R', 'en')).toBe('e takes d8, promotes to Rook');
    expect(formatSanForSpeech('exd8=R', 'es')).toBe('e por d8, corona a Torre');
  });

  it('formats kingside and queenside castling in EN and ES', () => {
    expect(formatSanForSpeech('O-O', 'en')).toBe('castles kingside');
    expect(formatSanForSpeech('O-O', 'es')).toBe('enroque corto');

    expect(formatSanForSpeech('O-O-O', 'en')).toBe('castles queenside');
    expect(formatSanForSpeech('O-O-O', 'es')).toBe('enroque largo');

    expect(formatSanForSpeech('O-O+', 'en')).toBe('castles kingside, check');
    expect(formatSanForSpeech('O-O+', 'es')).toBe('enroque corto, jaque');

    expect(formatSanForSpeech('0-0-0#', 'en')).toBe('castles queenside, checkmate');
    expect(formatSanForSpeech('0-0-0#', 'es')).toBe('enroque largo, jaque mate');
  });

  it('supports side prefix, MoveFacts context, and explicit gameStatus suffixes', () => {
    expect(formatSanForSpeech('Nf3', 'en', { color: 'w', includeSide: true })).toBe(
      'White plays Knight to f3',
    );
    expect(formatSanForSpeech('c5', 'es', { color: 'b', includeSide: true })).toBe(
      'Negras juegan c5',
    );
    expect(formatSanForSpeech('O-O', 'en', { color: 'w', includeSide: true })).toBe(
      'White castles kingside',
    );
    expect(formatSanForSpeech('Qe7', 'en', { gameStatus: 'stalemate' })).toBe(
      'Queen to e7, stalemate',
    );
    expect(formatGameStatusForSpeech('draw', 'es')).toBe('tablas');

    // Integrate real Tier 0 MoveFacts for captured-piece enrichment
    const fenBefore = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2';
    const chess = new Chess(fenBefore);
    const mv = chess.move('exd5');
    const facts = extractMoveFacts({
      fenBefore,
      fenAfter: chess.fen(),
      playedUci: 'e4d5',
      playedSan: mv.san,
      evalBeforeCp: 20,
      evalAfterCp: 35,
      quality: 'best',
    });

    expect(
      formatSanForSpeech(mv.san, 'en', {
        facts,
        includeSide: true,
        mentionCapturedPiece: true,
      }),
    ).toBe('White plays e takes Pawn on d5');
    expect(
      formatSanForSpeech(mv.san, 'es', {
        facts,
        includeSide: true,
        mentionCapturedPiece: true,
      }),
    ).toBe('Blancas juegan e por Peón en d5');
  });

  it('formats engine evaluations and mate scores in EN and ES', () => {
    expect(formatEvalForSpeech('+1.4', 'en')).toBe('Plus 1.4, White advantage');
    expect(formatEvalForSpeech('+1.4', 'es')).toBe('Más 1.4, ventaja blanca');

    expect(formatEvalForSpeech('-0.8', 'en')).toBe('Minus 0.8, Black advantage');
    expect(formatEvalForSpeech('-0.8', 'es')).toBe('Menos 0.8, ventaja negra');

    expect(formatEvalForSpeech('0.0', 'en')).toBe('Equal position, 0.0');
    expect(formatEvalForSpeech('0.0', 'es')).toBe('Posición igualada, 0.0');

    expect(formatEvalForSpeech('M3', 'en')).toBe('Mate in 3 for White');
    expect(formatEvalForSpeech('M3', 'es')).toBe('Mate en 3 para Blancas');

    expect(formatEvalForSpeech('-M2', 'en')).toBe('Mate in 2 for Black');
    expect(formatEvalForSpeech('-M2', 'es')).toBe('Mate en 2 para Negras');

    expect(formatEvalForSpeech('M0', 'en')).toBe('Checkmate');
    expect(formatEvalForSpeech('M0', 'es')).toBe('Jaque mate');
  });

  it('formats blindfold move announcements with and without coaching text', () => {
    expect(
      formatBlindfoldMoveAnnouncement(
        { san: 'Nf3', color: 'w', moveNumber: 2 },
        'en',
      ),
    ).toBe('Move 2. White plays Knight to f3.');

    expect(
      formatBlindfoldMoveAnnouncement(
        { san: 'O-O', color: 'b', moveNumber: 6 },
        'es',
      ),
    ).toBe('Jugada 6. Negras juegan enroque corto.');

    expect(
      formatBlindfoldMoveAnnouncement(
        {
          san: 'Nxf7+',
          color: 'w',
          moveNumber: 7,
          coachingText: 'Forks the King and Rook.',
        },
        'en',
      ),
    ).toBe('Move 7. White plays Knight takes f7, check. Forks the King and Rook.');

    expect(
      formatBlindfoldMoveAnnouncement(
        {
          san: 'Nxf7+',
          color: 'w',
          moveNumber: 7,
          coachingText: 'Ataca al Rey y la Torre.',
        },
        'es',
      ),
    ).toBe('Jugada 7. Blancas juegan Caballo por f7, jaque. Ataca al Rey y la Torre.');
  });
});

describe('WebSpeechEngine', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('degrades silently and safely when window.speechSynthesis is unavailable', async () => {
    const engine = new WebSpeechEngine();
    engine.setVerbosity('coach');

    expect(engine.isNativeSpeechSupported()).toBe(false);
    expect(engine.isSupported()).toBe(false);
    expect(engine.getAvailableVoices('en')).toEqual([]);
    expect(engine.selectVoice('es')).toBeNull();
    expect(engine.getActiveEngineLabel()).toBe('Unavailable');

    // None of these should throw in SSR / Node / unsupported browsers
    expect(() => engine.unlock()).not.toThrow();
    expect(() => engine.stop()).not.toThrow();
    await expect(engine.speak('Knight to f3', { locale: 'en' })).resolves.toBe(false);

    engine.dispose();
  });

  it('clamps rate bounds and enforces verbosity gates', async () => {
    const engine = new WebSpeechEngine();

    engine.setRate(0.2);
    expect(engine.getRate()).toBe(VOICE_RATE_MIN);

    engine.setRate(3.0);
    expect(engine.getRate()).toBe(VOICE_RATE_MAX);

    engine.setRate(Number.NaN);
    expect(engine.getRate()).toBe(1.0);

    engine.setRate(1.15);
    expect(engine.getRate()).toBe(1.15);

    engine.setVerbosity('off');
    expect(engine.shouldSpeak('move')).toBe(false);
    expect(engine.shouldSpeak('move', true)).toBe(true);

    engine.setVerbosity('moves');
    expect(engine.shouldSpeak('move')).toBe(true);
    expect(engine.shouldSpeak('coach')).toBe(false);
    expect(engine.shouldSpeak('blindfold')).toBe(false);

    engine.setVerbosity('coach');
    expect(engine.shouldSpeak('move')).toBe(true);
    expect(engine.shouldSpeak('coach')).toBe(true);
    expect(engine.shouldSpeak('blindfold')).toBe(false);

    engine.setVerbosity('blindfold');
    expect(engine.shouldSpeak('move')).toBe(true);
    expect(engine.shouldSpeak('coach')).toBe(true);
    expect(engine.shouldSpeak('blindfold')).toBe(true);

    engine.dispose();
  });

  it('delegates to a ready ExternalTtsProvider and cancels it on stop', async () => {
    const engine = new WebSpeechEngine();
    engine.setVerbosity('coach');
    engine.setRate(1.2);

    const speakSpy = vi.fn(async () => true);
    const stopSpy = vi.fn();
    const provider: ExternalTtsProvider = {
      id: 'kokoro-82m',
      label: 'Kokoro-82M Neural',
      isReady: () => true,
      speak: speakSpy,
      stop: stopSpy,
    };

    engine.registerExternalProvider(provider);
    expect(engine.isSupported()).toBe(true);
    expect(engine.getActiveEngineLabel()).toBe('Kokoro-82M Neural');

    const ok = await engine.speak('Caballo por f7, jaque', { locale: 'es', category: 'move' });
    expect(ok).toBe(true);
    expect(speakSpy).toHaveBeenCalledWith('Caballo por f7, jaque', 'es', 1.2);

    engine.stop();
    expect(stopSpy).toHaveBeenCalled();

    engine.dispose();
  });

  it('selects offline localService voices, refreshes on voiceschanged, and supports barge-in cancel', async () => {
    class FakeUtterance {
      text: string;
      lang = '';
      voice: SpeechSynthesisVoice | null = null;
      rate = 1;
      pitch = 1;
      volume = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;

      constructor(text: string) {
        this.text = text;
      }
    }

    const voicesChangedHandlers: Array<() => void> = [];
    const spokenUtterances: FakeUtterance[] = [];
    let currentVoices: SpeechSynthesisVoice[] = [
      {
        name: 'Cloud English',
        lang: 'en-US',
        localService: false,
        default: true,
        voiceURI: 'cloud-en',
      } as SpeechSynthesisVoice,
    ];

    const cancelSpy = vi.fn();
    const speakSpy = vi.fn((u: FakeUtterance) => {
      spokenUtterances.push(u);
    });

    const fakeSynth = {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => currentVoices,
      speak: speakSpy,
      cancel: cancelSpy,
      pause: vi.fn(),
      resume: vi.fn(),
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'voiceschanged') voicesChangedHandlers.push(cb);
      }),
      removeEventListener: vi.fn(),
    };

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('window', {
      speechSynthesis: fakeSynth,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const engine = new WebSpeechEngine();
    engine.setVerbosity('coach');
    expect(engine.isSupported()).toBe(true);

    // Simulate asynchronous browser voiceschanged adding local offline EN + ES voices
    currentVoices = [
      ...currentVoices,
      {
        name: 'Samantha',
        lang: 'en-US',
        localService: true,
        default: false,
        voiceURI: 'local-en-samantha',
      } as SpeechSynthesisVoice,
      {
        name: 'Cloud Spanish',
        lang: 'es-ES',
        localService: false,
        default: true,
        voiceURI: 'cloud-es',
      } as SpeechSynthesisVoice,
      {
        name: 'Monica',
        lang: 'es-ES',
        localService: true,
        default: false,
        voiceURI: 'local-es-monica',
      } as SpeechSynthesisVoice,
    ];

    for (const cb of voicesChangedHandlers) cb();

    expect(engine.selectVoice('en')?.voiceURI).toBe('local-en-samantha');
    expect(engine.selectVoice('es')?.voiceURI).toBe('local-es-monica');

    // First utterance starts
    const p1 = engine.speak('Knight to f3', { locale: 'en', category: 'move' });
    expect(spokenUtterances).toHaveLength(1);
    expect(spokenUtterances[0].voice?.voiceURI).toBe('local-en-samantha');

    // Barge-in second utterance cancels first immediately and settles p1 as false
    const p2 = engine.speak('Caballo por f7, jaque', { locale: 'es', category: 'move' });
    await expect(p1).resolves.toBe(false);
    expect(cancelSpy).toHaveBeenCalled();
    expect(spokenUtterances).toHaveLength(2);
    expect(spokenUtterances[1].voice?.voiceURI).toBe('local-es-monica');

    // Finish second utterance
    spokenUtterances[1].onend?.();
    await expect(p2).resolves.toBe(true);

    engine.dispose();
  });
});
