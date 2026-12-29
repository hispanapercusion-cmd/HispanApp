import type { Mix, MixLayer } from '../services/mix';
import { AudioSourceMode, PalmaTone, RhythmDefinition } from '../types';
import { AGUDA_LENGTHS, PALMAS_URL, SAMPLE_RATE, SORDA_LENGTHS } from './palmasIndex';
import { CAJON_BANKS, CAJON_SAMPLE_RATE } from './cajonIndex';
import { VOZ_SAMPLE_RATE, VOZ_SETS, type VozLang } from './vozIndex';
import { renderCount, type RenderedCount } from './voiceStretch';

// Convierte un tramo de PCM 16 bits (little-endian) en un AudioBuffer
function createAudioBufferFromPcm16(ctx: AudioContext, pcm: Int16Array, sampleRate = 44100): AudioBuffer {
  const buffer = ctx.createBuffer(1, pcm.length, sampleRate);
  const channelData = buffer.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) {
    channelData[i] = pcm[i] / 32768.0;
  }
  return buffer;
}

// Las muestras se descargan una sola vez (en segundo plano) y se comparten
let palmasDownload: Promise<ArrayBuffer> | null = null;
function downloadPalmas(): Promise<ArrayBuffer> {
  if (!palmasDownload) {
    palmasDownload = fetch(PALMAS_URL).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    });
    palmasDownload.catch(() => {
      palmasDownload = null; // permitir reintentar más tarde
    });
  }
  return palmasDownload;
}

// Las muestras del cajón se descargan solo cuando se activa la capa «Cajón» (y el service worker las guarda)
const cajonDownloads: Record<string, Promise<ArrayBuffer>> = {};
function downloadCajon(bankId: string): Promise<ArrayBuffer> {
  if (!cajonDownloads[bankId]) {
    const p = fetch(CAJON_BANKS[bankId].url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    });
    p.catch(() => {
      delete cajonDownloads[bankId]; // permitir reintentar más tarde
    });
    cajonDownloads[bankId] = p;
  }
  return cajonDownloads[bankId];
}

/** Salida propia de un ejercicio del entrenador: al cerrarla se corta también lo que ya estaba programado */
export interface ExerciseOutput {
  now: () => number;
  tick: (time: number, strong: boolean) => void;
  click: (time: number, strong: boolean) => void;
  hit: (time: number, gain: number) => void;
  close: () => void;
}

interface ScheduledEvent {
  step: number; // >= 0 for pattern steps, <= -100 for count-in steps
  time: number;
  sub?: number; // golpe de cajón dentro del paso (0 = el primero) para iluminar la partitura del cajón a tiempo
}

export interface CountInBeat {
  num: string;
}

// Mapeo exacto 1-a-1 de los 14 golpes de la partitura de Ritmo I (compás de 12) a las 14 tomas del video de Jordan Migues
// Partitura Oficial Pt. 2 (Ebook I - Compás de 12):
// Compás 1: Tiempo 12 [negra], Tiempo 1 [silencio corchea + corchea], Tiempo 2 [negra]
// Compás 2: Tiempo 3 [negra], Tiempo 4 [negra], Tiempo 5 [negra]
// Compás 3: Tiempo 6 [negra], Tiempo 7 [dos corcheas], Tiempo 8 [negra]
// Compás 4: Tiempo 9 [dos corcheas], Tiempo 10 [negra], Tiempo 1 [negra de cierre]
// Volumen de las palmas acentuadas y sin acentuar (velocity)
const ACCENT_GAIN = 1.3;
const NORMAL_GAIN = 0.7;

const RITMO_I_STEP_TO_HIT_INDEX: Record<number, number> = {
  0: 0,   // Golpe 01 (t=0.99s) -> Tiempo 12 ('2' negra)
  3: 1,   // Golpe 02 (t=1.83s) -> Tiempo 1  ('1' corchea a contratiempo)
  4: 2,   // Golpe 03 (t=2.12s) -> Tiempo 2  ('2' negra)
  6: 3,   // Golpe 04 (t=2.67s) -> Tiempo 3  ('3' negra con acento)
  8: 4,   // Golpe 05 (t=3.20s) -> Tiempo 4  ('4' negra)
  10: 5,  // Golpe 06 (t=3.74s) -> Tiempo 5  ('5' negra)
  12: 6,  // Golpe 07 (t=4.29s) -> Tiempo 6  ('6' negra)
  14: 7,  // Golpe 08 (t=4.81s) -> Tiempo 7  ('7' primera corchea)
  15: 8,  // Golpe 09 (t=5.08s) -> Tiempo 7  ('y' segunda corchea)
  16: 9,  // Golpe 10 (t=5.36s) -> Tiempo 8  ('8' negra con acento)
  18: 10, // Golpe 11 (t=5.89s) -> Tiempo 9  ('9' primera corchea)
  19: 11, // Golpe 12 (t=6.16s) -> Tiempo 9  ('y' segunda corchea)
  20: 12, // Golpe 13 (t=6.43s) -> Tiempo 10 ('10' negra remate con acento)
  22: 13, // Golpe 14 (t=6.96s) -> Tiempo 1  ('1' negra remate y cierre)
};

// Mapeo exacto 1-a-1 de los 6 golpes de la partitura de Ritmo VII (Tientos/Farruca en 4/4) a las tomas del video oficial de Jordan Migues
// Partitura Oficial Pt. 2 (Ebook III - Ritmos en 4/4):
// Compás 1: Tiempo 1 [negra acentuada], Tiempo 2 [silencio corchea + corchea], Tiempo 3 [negra acentuada], Tiempo 4 [silencio de negra]
// Compás 2: Tiempo 1 [negra acentuada], Tiempo 2 [silencio corchea + corchea], Tiempo 3 [negra remate final acentuada], Tiempo 4 [silencio de negra]
const RITMO_VII_STEP_TO_HIT_INDEX: Record<number, number> = {
  0: 0,   // Golpe 01 (t=1.14s) -> Compás 1, Tiempo 1 (negra acentuada)
  3: 1,   // Golpe 02 (t=2.64s) -> Compás 1, Tiempo 2 a contratiempo (corchea)
  4: 2,   // Golpe 03 (t=3.17s) -> Compás 1, Tiempo 3 (negra acentuada)
  8: 3,   // Golpe 04 (t=5.64s) -> Compás 2, Tiempo 1 (negra acentuada)
  11: 4,  // Golpe 05 (t=6.14s) -> Compás 2, Tiempo 2 a contratiempo (corchea)
  12: 5,  // Golpe 06 (t=7.11s) -> Compás 2, Tiempo 3 (negra remate final acentuada)
};

// Empalme entre un número y el siguiente (segundos)
const VOICE_FADE = 0.008;
// El 100 % de la voz es lo que antes era el 40 % (0,4²): más fuerte tapaba las palmas y el metrónomo
const VOICE_MAX_GAIN = 0.16;

export class FlamencoAudioEngine {
  private ctx: AudioContext | null = null;
  private timerId: number | null = null;
  private animFrameId: number | null = null;
  private isRunning: boolean = false;
  private bpm: number = 92;
  private rhythm: RhythmDefinition;
  private palmaTone: PalmaTone = 'secas';
  private audioSourceMode: AudioSourceMode = 'jordan';

  // Samples de audio real extraídos directamente de los videos oficiales de Jordan Migues:
  // - jordanAgudaBuffers: 14 muestras de Palma Aguda / Seca (Ritmo I Pt. 2)
  // - jordanSordaBuffers: 6 muestras de Palma Sorda acústica (Ritmo VII Pt. 2)
  private jordanAgudaBuffers: AudioBuffer[] = [];
  private jordanSordaBuffers: AudioBuffer[] = [];
  private isAgudaBuffersLoaded: boolean = false;
  private isSordaBuffersLoaded: boolean = false;
  private isLoadingBuffers: boolean = false;

  // Buffers de ruido pre-generados para síntesis de cero asignaciones de memoria (zero-GC)
  private cachedNoiseSecas: AudioBuffer[] = [];
  private cachedNoiseSordas: AudioBuffer[] = [];
  private cachedNoiseClicks: AudioBuffer[] = [];
  private isSyntheticNoiseReady: boolean = false;

  // Acceso retrocompatible
  private get jordanBuffers(): AudioBuffer[] {
    return this.palmaTone === 'sordas' && this.jordanSordaBuffers.length > 0
      ? this.jordanSordaBuffers
      : this.jordanAgudaBuffers;
  }

  private get isBuffersLoaded(): boolean {
    return this.isAgudaBuffersLoaded || this.isSordaBuffersLoaded;
  }

  // Count-in state (Cuenta previa con voz en español Web Speech API)
  private countInEnabled: boolean = true;
  private palmasEnabled: boolean = true;
  // Capa de cajón: los 24 golpes grabados por Jordan (bajo, agudo y fantasmas), en el orden de la partitura
  private cajonEnabled: boolean = false;
  private cajonBuffers: Record<string, AudioBuffer[]> = {};
  private cajonLoading: Promise<boolean> | null = null;
  private lastCajonPick: Record<string, number> = {};
  // Capa de voz: dice los números del reloj. Una sola voz a la vez: cada número corta el final del anterior.
  private voiceEnabled: boolean = false;
  private voiceLang: VozLang = 'es';
  private voiceTraditional: boolean = false;
  private voiceData: Partial<Record<VozLang, Float32Array>> = {};
  // La vuelta contada, ya adaptada a la velocidad actual (se rehace solo si cambia la velocidad, el ritmo o el idioma)
  private voiceTake: (RenderedCount & { key: string; buffer: AudioBuffer }) | null = null;
  private voiceLoading: Partial<Record<VozLang, Promise<boolean>>> = {};
  private voiceNow: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private atStart: boolean = true;
  private metronomeEnabled: boolean = true;
  private isCountingIn: boolean = false;
  private countInIndex: number = 0;
  private countInBeats: CountInBeat[] = [];
  private runId: number = 0;

  private nextNoteTime: number = 0;
  private currentStep: number = 0;
  private cycleCount: number = 1;
  private visualQueue: ScheduledEvent[] = [];

  private onStepCallback?: (step: number, cycle: number, sub?: number) => void;
  private onCycleCallback?: (cycle: number) => void;
  private onCountInStepCallback?: (num: string, beatIndex: number, totalBeats: number) => void;
  private onSamplesLoadedCallback?: (loaded: boolean) => void;

  constructor(rhythm: RhythmDefinition, bpm: number = 92) {
    this.rhythm = rhythm;
    this.bpm = bpm;
    // Empezar a descargar las palmas cuanto antes (mientras se ve la bienvenida)
    if (typeof window !== 'undefined') downloadPalmas().catch(() => {});
    // Iniciar precarga de buffers de forma silenciosa
    this.preloadSamples();
  }

  // En iPhone, el audio web se silencia con el interruptor de silencio. Marcarlo como "reproducción"
  // (como una app de música) hace que suene igual. Solo existe en Safari reciente; en el resto no hace nada.
  private configureAudioSession() {
    try {
      const nav = navigator as unknown as { audioSession?: { type: string } };
      if (nav.audioSession && nav.audioSession.type !== 'playback') {
        nav.audioSession.type = 'playback';
      }
    } catch {
      // Ignorar
    }
  }

  // Salida común: todo el sonido pasa por un limitador suave (tanh) antes de llegar a los altavoces. Cuando coinciden
  // palma acentuada + bajo del cajón + «tum» del metrónomo la suma pasa de 1 y se recortaba de golpe (clics, sobre todo
  // en los graves). Con el limitador los picos se redondean y nunca pasan de ~0,92; por debajo de 0,5 casi no cambia nada.
  private masterIn: AudioNode | null = null;
  private out(): AudioNode {
    const ctx = this.ctx as AudioContext;
    if (!this.masterIn) {
      const pre = ctx.createGain();
      pre.gain.value = 0.5; // el limitador mira de -1 a 1: así cubre sumas de hasta 2
      const shaper = ctx.createWaveShaper();
      const n = 4096;
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) curve[i] = 0.95 * Math.tanh(2 * ((i / (n - 1)) * 2 - 1));
      shaper.curve = curve;
      shaper.oversample = '2x';
      pre.connect(shaper);
      shaper.connect(ctx.destination);
      this.masterIn = pre;
    }
    return this.masterIn;
  }

  // Volumen de cada capa: palmas, cajón y metrónomo pasan por su propio control antes del limitador.
  // (la cuenta previa va directa a la salida: siempre se oye igual)
  private mix: Mix = { palmas: 100, cajon: 100, metronome: 100, voice: 100 };
  private buses: Partial<Record<MixLayer, GainNode>> = {};
  // El oído no percibe el volumen en línea recta: al cuadrado, el 50 % suena a «la mitad»
  private mixGain(layer: MixLayer): number {
    const level = (this.mix[layer] / 100) ** 2;
    return layer === 'voice' ? level * VOICE_MAX_GAIN : level;
  }
  private bus(layer: MixLayer): AudioNode {
    let node = this.buses[layer];
    if (!node) {
      node = (this.ctx as AudioContext).createGain();
      node.gain.value = this.mixGain(layer);
      node.connect(this.out());
      this.buses[layer] = node;
    }
    return node;
  }
  /** Volumen de una capa, de 0 a 100 (100 = mezcla original). Cambia suave, sin clics, también mientras suena. */
  public setLayerVolume(layer: MixLayer, value: number) {
    this.mix[layer] = value;
    const node = this.buses[layer];
    if (node && this.ctx) node.gain.setTargetAtTime(this.mixGain(layer), this.ctx.currentTime, 0.02);
  }

  public init() {
    this.configureAudioSession();
    if (!this.ctx) {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtxClass({ latencyHint: 'interactive' });
    }
    // 'suspended' o 'interrupted' (iPhone tras una llamada, Siri o una alarma): hay que reanudar
    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    this.buildSyntheticNoiseBuffers();
    if (!this.isBuffersLoaded && !this.isLoadingBuffers) {
      this.loadJordanSamples();
    }
  }

  // Desbloqueo universal de audio para móviles (iOS Safari / Android Chrome)
  public unlockAudio() {
    this.configureAudioSession();
    if (!this.ctx) {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtxClass({ latencyHint: 'interactive' });
    }
    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    try {
      const buf = this.ctx.createBuffer(1, 1, 22050);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // Ignorar
    }
    this.buildSyntheticNoiseBuffers();
    if (!this.isBuffersLoaded && !this.isLoadingBuffers) {
      this.loadJordanSamples();
    }
  }

  // Precalcula y almacena en memoria los buffers de ruido para síntesis instantánea sin sobrecarga de Garbage Collection
  private buildSyntheticNoiseBuffers() {
    if (this.isSyntheticNoiseReady || !this.ctx) return;
    const sampleRate = this.ctx.sampleRate || 44100;

    // 4 variaciones orgánicas para Palma Seca
    this.cachedNoiseSecas = [];
    const secaDur = 0.068;
    const secaSize = Math.floor(sampleRate * secaDur);
    for (let v = 0; v < 4; v++) {
      const buf = this.ctx.createBuffer(1, secaSize, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < secaSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleRate * 0.011));
      }
      this.cachedNoiseSecas.push(buf);
    }

    // 4 variaciones orgánicas para Palma Sorda
    this.cachedNoiseSordas = [];
    const sordaDur = 0.088;
    const sordaSize = Math.floor(sampleRate * sordaDur);
    for (let v = 0; v < 4; v++) {
      const buf = this.ctx.createBuffer(1, sordaSize, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < sordaSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleRate * 0.019));
      }
      this.cachedNoiseSordas.push(buf);
    }

    // 2 variaciones para ataque transitorio de clicks
    this.cachedNoiseClicks = [];
    const clickDur = 0.016;
    const clickSize = Math.floor(sampleRate * clickDur);
    for (let v = 0; v < 2; v++) {
      const buf = this.ctx.createBuffer(1, clickSize, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < clickSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleRate * 0.0022));
      }
      this.cachedNoiseClicks.push(buf);
    }

    this.isSyntheticNoiseReady = true;
  }

  private async preloadSamples() {
    if (typeof window === 'undefined') return;
    try {
      this.init();
    } catch {
      // Ignorar hasta interacción de usuario
    }
  }

  // Carga de las muestras reales de Jordan Migues desde public/audio/palmas.bin.
  // Mientras llegan, la app usa un sonido de palma sintetizado de respaldo.
  public loadJordanSamples() {
    if (this.isBuffersLoaded || this.isLoadingBuffers) return;
    this.isLoadingBuffers = true;

    downloadPalmas()
      .then((data) => {
        if (!this.ctx) {
          const AudioCtxClass =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          this.ctx = new AudioCtxClass({ latencyHint: 'interactive' });
        }
        const ctx = this.ctx;
        let offset = 0; // en muestras
        const take = (len: number) => {
          const view = new Int16Array(data, offset * 2, len);
          offset += len;
          return createAudioBufferFromPcm16(ctx, view, SAMPLE_RATE);
        };
        this.jordanAgudaBuffers = AGUDA_LENGTHS.map(take);
        this.jordanSordaBuffers = SORDA_LENGTHS.map(take);

        this.isAgudaBuffersLoaded = this.jordanAgudaBuffers.length > 0;
        this.isSordaBuffersLoaded = this.jordanSordaBuffers.length > 0;
        if (this.isBuffersLoaded) this.onSamplesLoadedCallback?.(true);
      })
      .catch((err) => {
        console.warn('No se pudieron cargar las palmas:', err);
      })
      .finally(() => {
        this.isLoadingBuffers = false;
      });
  }

  public setRhythm(rhythm: RhythmDefinition) {
    this.rhythm = rhythm;
    this.currentStep = 0;
    this.atStart = true;
    // La cuenta de vueltas empieza de nuevo con el ritmo (la usa el entrenador progresivo)
    this.cycleCount = 1;
  }

  public setBpm(bpm: number) {
    this.bpm = Math.max(35, Math.min(270, bpm));
  }

  public getBpm(): number {
    return this.bpm;
  }

  /** Metrónomo de fondo: un "tac" en cada número del reloj y un "tum" grave en los círculos rojos */
  public setMetronomeEnabled(enabled: boolean) {
    this.metronomeEnabled = enabled;
  }

  public setCountInEnabled(enabled: boolean) {
    this.countInEnabled = enabled;
  }

  /** Capa de palmas: se pueden silenciar y dejar solo el metrónomo (o al revés) */
  public setPalmasEnabled(enabled: boolean) {
    this.palmasEnabled = enabled;
  }

  /** Capa de cajón: se activa o se silencia (al activarla por primera vez se descargan las muestras) */
  public setCajonEnabled(enabled: boolean) {
    this.cajonEnabled = enabled;
    if (enabled) void this.loadCajonSamples();
  }

  /** Capa de voz que cuenta los números (al activarla por primera vez se descarga) */
  public setVoiceEnabled(enabled: boolean) {
    this.voiceEnabled = enabled;
    if (enabled) void this.loadVoice();
    else this.stopVoice();
  }

  /** Idioma de la voz y cuenta elegida («2, 1, 2» o «12, 1, 2»): la voz dice lo mismo que se ve en el reloj */
  public setVoiceCount(lang: VozLang, traditional: boolean) {
    this.voiceLang = lang;
    this.voiceTraditional = traditional;
    if (this.voiceEnabled) void this.loadVoice();
  }

  /** Descarga y prepara la voz del idioma actual. Devuelve true si quedó lista. */
  public loadVoice(): Promise<boolean> {
    const lang = this.voiceLang;
    if (this.voiceData[lang]) return Promise.resolve(true);
    const pending = this.voiceLoading[lang];
    if (pending) return pending;
    this.init();
    const set = VOZ_SETS[lang];
    const loading = fetch(set.url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((data) => {
        this.voiceData[lang] = Float32Array.from(new Int16Array(data), (v) => v / 32768);
        return true;
      })
      .catch((err) => {
        console.warn('No se pudo cargar la voz:', err);
        return false;
      })
      .finally(() => {
        delete this.voiceLoading[lang];
      });
    this.voiceLoading[lang] = loading;
    return loading;
  }

  /** Descarga y prepara las muestras del cajón. Devuelve true si quedaron listas. */
  public loadCajonSamples(): Promise<boolean> {
    const ids = Object.keys(CAJON_BANKS);
    if (ids.every((id) => this.cajonBuffers[id]?.length)) return Promise.resolve(true);
    if (this.cajonLoading) return this.cajonLoading;
    this.init();
    this.cajonLoading = Promise.all(
      ids.map((id) =>
        downloadCajon(id).then((data) => {
          if (!this.ctx) throw new Error('sin audio');
          const ctx = this.ctx;
          let offset = 0; // en muestras
          this.cajonBuffers[id] = CAJON_BANKS[id].lengths.map((len) => {
            const view = new Int16Array(data, offset * 2, len);
            offset += len;
            return createAudioBufferFromPcm16(ctx, view, CAJON_SAMPLE_RATE);
          });
        })
      )
    )
      .then(() => true)
      .catch((err) => {
        console.warn('No se pudo cargar el cajón:', err);
        return false;
      })
      .finally(() => {
        this.cajonLoading = null;
      });
    return this.cajonLoading;
  }

  /** true si el ritmo está en su punto de partida (no hay nada a medias que reanudar) */
  public isAtStart(): boolean {
    return this.atStart;
  }

  /** Vuelve al principio: la próxima vez que suene empieza desde cero (con cuenta previa) */
  public resetPosition() {
    this.atStart = true;
    this.currentStep = 0;
    this.cycleCount = 1;
  }

  public setPalmaTone(tone: PalmaTone) {
    this.palmaTone = tone;
  }

  public setAudioSourceMode(mode: AudioSourceMode) {
    this.audioSourceMode = mode;
  }

  public getAudioSourceMode(): AudioSourceMode {
    return this.audioSourceMode;
  }

  public areSamplesReady(): boolean {
    return this.isBuffersLoaded && this.jordanBuffers.length > 0;
  }

  public setCallbacks(
    onStep: (step: number, cycle: number, sub?: number) => void,
    onCycle: (cycle: number) => void,
    onCountInStep?: (num: string, beatIndex: number, totalBeats: number) => void,
    onSamplesLoaded?: (loaded: boolean) => void
  ) {
    this.onStepCallback = onStep;
    this.onCycleCallback = onCycle;
    this.onCountInStepCallback = onCountInStep;
    this.onSamplesLoadedCallback = onSamplesLoaded;
  }

  // Cuenta regresiva universal de 3 pulsos para todos los ritmos: 3, 2, 1
  private getRhythmCountInBeats(): CountInBeat[] {
    return [
      { num: '3' },
      { num: '2' },
      { num: '1' },
    ];
  }

  public start(withCountIn: boolean = true) {
    this.init();
    if (this.isRunning) return;

    this.runId++;
    this.isRunning = true;
    // Si estaba en pausa a medias, se reanuda donde quedó y SIN cuenta previa.
    const fromZero = this.atStart;
    if (fromZero) {
      this.cycleCount = 1;
      this.currentStep = 0;
    }
    this.visualQueue = [];
    this.nextNoteTime = (this.ctx?.currentTime || 0) + 0.05;

    // Cuenta previa: solo al arrancar desde cero
    if (fromZero && withCountIn && this.countInEnabled) {
      this.isCountingIn = true;
      this.countInIndex = 0;
      this.countInBeats = this.getRhythmCountInBeats();
    } else {
      this.isCountingIn = false;
      this.countInIndex = 0;
      this.countInBeats = [];
    }

    this.timerId = window.setInterval(() => this.schedulerTick(), 25);
    this.animFrameId = requestAnimationFrame(() => this.renderLoop());

    this.onCycleCallback?.(this.cycleCount);
  }

  public stop() {
    this.runId++;
    this.isRunning = false;
    this.isCountingIn = false;
    this.stopVoice();

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Silencioso
      }
    }

    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    this.visualQueue = [];
  }

  public getIsPlaying(): boolean {
    return this.isRunning;
  }

  public getIsCountingIn(): boolean {
    return this.isCountingIn;
  }

  private getStepDurationSeconds(): number {
    const beatSeconds = 60.0 / this.bpm;
    return beatSeconds / this.rhythm.stepsPerBeat;
  }

  private schedulerTick() {
    if (!this.ctx || !this.isRunning) return;

    const countInBeatDuration = 60.0 / this.bpm;
    const totalSteps = this.rhythm.steps.length;

    // Si la pestaña estuvo en segundo plano, el navegador frena el temporizador y quedan notas atrasadas.
    // En vez de tocarlas todas de golpe, se saltan en silencio para retomar el compás en su sitio.
    while (!this.isCountingIn && this.nextNoteTime < this.ctx.currentTime - 0.05) {
      this.nextNoteTime += this.getStepDurationSeconds();
      this.currentStep++;
      if (this.currentStep >= totalSteps) {
        this.currentStep = 0;
        this.cycleCount++;
        this.onCycleCallback?.(this.cycleCount);
      }
    }

    while (this.nextNoteTime < this.ctx.currentTime + 0.1) {
      if (this.isCountingIn) {
        // Schedule Count-In beat
        const currentIdx = this.countInIndex;
        const time = this.nextNoteTime;
        this.scheduleCountInAudio(currentIdx, time);

        this.visualQueue.push({ step: -100 - currentIdx, time });
        this.nextNoteTime += countInBeatDuration;
        this.countInIndex++;

        if (this.countInIndex >= this.countInBeats.length) {
          // Transition to main pattern seamlessly on the very next beat
          this.isCountingIn = false;
          this.currentStep = 0;
        }
      } else {
        // Schedule pattern step
        this.atStart = false;
        this.scheduleMetronome(this.currentStep, this.nextNoteTime);
        this.scheduleVoice(this.currentStep, this.nextNoteTime);
        this.scheduleStepAudio(this.currentStep, this.nextNoteTime);
        this.scheduleContraAudio(this.currentStep, this.nextNoteTime);
        this.scheduleCajonAudio(this.currentStep, this.nextNoteTime);
        this.visualQueue.push({ step: this.currentStep, time: this.nextNoteTime, sub: 0 });
        // Cajón más fino que las palmas (semicorcheas): un aviso visual por cada golpe de más, a su hora
        const cajonLen = this.cajonEnabled && this.rhythm.cajon ? this.rhythm.cajon.length : 0;
        const subCount = Math.max(this.rhythm.contra ? 2 : 1, Math.round(cajonLen / this.rhythm.steps.length));
        for (let k = 1; k < subCount; k++) {
          this.visualQueue.push({ step: this.currentStep, time: this.nextNoteTime + (k * this.getStepDurationSeconds()) / subCount, sub: k });
        }

        this.nextNoteTime += this.getStepDurationSeconds();
        this.currentStep++;

        if (this.currentStep >= totalSteps) {
          this.currentStep = 0;
          this.cycleCount++;
          this.onCycleCallback?.(this.cycleCount);
        }
      }
    }
  }

  private scheduleCountInAudio(countIndex: number, time: number) {
    if (!this.ctx) return;
    const isLastCount = countIndex === this.countInBeats.length - 1; // true on final count-in pulse

    // Sonido de click limpio y definido en cada pulso de la cuenta
    this.synthesizeClick(time, isLastCount);
  }

  // Metrónomo de fondo: suena en cada número del reloj (en Seguiriyas, sus 5 pulsos). En los círculos rojos
  // (clockAccents) el golpe es grave, "tum"; en el resto, "tac". Una sola lista: lo que se ve es lo que suena.
  private scheduleMetronome(stepIdx: number, time: number) {
    if (!this.ctx || !this.metronomeEnabled) return;
    const spb = this.rhythm.stepsPerBeat || 1;
    if (stepIdx % spb !== 0) return;
    const beat = stepIdx / spb;
    const label = this.rhythm.countsPhon[beat];
    if (label === undefined || label === '·') return;
    const strong = this.rhythm.clockAccents.includes(beat);
    this.synthesizeMetronomeTick(time, strong);
  }

  /** Corta la voz con un fundido corto (sin clic) a partir de `at` */
  private stopVoice(at?: number) {
    if (!this.voiceNow || !this.ctx) return;
    const { source, gain } = this.voiceNow;
    this.voiceNow = null;
    const t = Math.max(at ?? 0, this.ctx.currentTime);
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(1, t);
    gain.gain.linearRampToValueAtTime(0, t + VOICE_FADE);
    source.stop(t + VOICE_FADE + 0.01);
  }

  /** La vuelta contada de este ritmo a la velocidad actual, de corrido (sin separar los números) */
  private getVoiceTake(labels: string[]) {
    const data = this.voiceData[this.voiceLang];
    if (!this.ctx || !data) return null;
    const count = labels.filter((l) => l !== '·').join('-');
    const key = `${this.voiceLang}|${labels.join('')}|${this.bpm}`;
    if (this.voiceTake?.key === key) return this.voiceTake;
    // Tiempos que hay desde cada número hasta el siguiente (los puntos «·» de las Seguiriyas alargan el anterior)
    const beats: number[] = [];
    labels.forEach((l) => (l === '·' ? beats[beats.length - 1]++ : beats.push(1)));
    const gaps = beats.map((b) => (b * 60 * VOZ_SAMPLE_RATE) / this.bpm);
    const set = VOZ_SETS[this.voiceLang];
    const counts = set.versions.find((v) => Math.min(...gaps) >= v.minGap * VOZ_SAMPLE_RATE)?.counts;
    const words = counts?.[count] ?? (counts?.['*'] && count.split('-').map((l) => counts['*'][Number(l) - 1]));
    if (!words) return null;
    const segments = words.map((w) => ({ start: set.words[w][0], vowel: set.words[w][1], end: set.words[w][2] }));
    const render = renderCount(data, segments, gaps, VOZ_SAMPLE_RATE, set.maxStretch);
    // Se repite un poco del comienzo al final: ahí está la consonante del primer número de la vuelta siguiente
    const length = render.samples.length;
    const buffer = this.ctx.createBuffer(1, length + render.leads[0] + Math.round(VOZ_SAMPLE_RATE * 0.05), VOZ_SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    channel.set(render.samples);
    channel.set(render.samples.subarray(0, buffer.length - length), length);
    this.voiceTake = { ...render, key, buffer };
    return this.voiceTake;
  }

  // Voz: cuenta los números del reloj, con la vocal justo en el tiempo. En cada número suena su trozo de la vuelta, que
  // continúa exactamente donde acaba el anterior: por eso se oye ligada aunque se pueda pausar o cambiar la velocidad.
  private scheduleVoice(stepIdx: number, time: number) {
    if (!this.ctx || !this.voiceEnabled) return;
    const spb = this.rhythm.stepsPerBeat || 1;
    if (stepIdx % spb !== 0) return;
    const labels = this.rhythm.has12CountToggle && this.voiceTraditional ? this.rhythm.countsTrad : this.rhythm.countsPhon;
    const beat = stepIdx / spb;
    if (labels[beat] === undefined || labels[beat] === '·') return; // en los puntos (Seguiriyas) no se dice nada
    const take = this.getVoiceTake(labels);
    if (!take) return;
    const position = labels.slice(0, beat).filter((l) => l !== '·').length;
    // Si venía sonando, sigue en el tiempo justo; si es el primer número, entra antes para que se oiga su consonante
    const lead = this.voiceNow ? 0 : take.leads[position] / VOZ_SAMPLE_RATE;
    const vowelAt = (take.cuts[position] + take.leads[position]) / VOZ_SAMPLE_RATE;
    const start = Math.max(time - lead, this.ctx.currentTime);
    this.stopVoice(start);
    const source = this.ctx.createBufferSource();
    source.buffer = take.buffer;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(1, start + VOICE_FADE);
    source.connect(gain);
    gain.connect(this.bus('voice'));
    source.start(start, Math.max(0, vowelAt + start - time)); // si ya no da tiempo, se salta el comienzo para no llegar tarde
    this.voiceNow = { source, gain };
  }

  private synthesizeMetronomeTick(time: number, strong: boolean, dest?: AudioNode) {
    if (!this.ctx) return;
    const t = Math.max(time, this.ctx.currentTime);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = strong ? 'triangle' : 'sine';
    // "tum" grave para los círculos rojos, "tac" agudo y corto para el resto de tiempos
    osc.frequency.setValueAtTime(strong ? 560 : 1500, t);
    osc.frequency.exponentialRampToValueAtTime(strong ? 380 : 1150, t + (strong ? 0.07 : 0.025));
    const peak = strong ? 0.42 : 0.17;
    const len = strong ? 0.11 : 0.04;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(gain);
    gain.connect(dest ?? this.bus('metronome'));
    osc.start(t);
    osc.stop(t + len + 0.02);
  }

  // Click percusivo de metrónomo nítido y profesional (optimizado sin re-alocación de memoria)
  public synthesizeClick(time: number, isAccent: boolean = false, dest?: AudioNode) {
    if (!this.ctx) return;

    // Resonador percusivo tipo woodblock de metrónomo acústico (toque seco de madera sin pitido electrónico)
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(isAccent ? 1200 : 880, time);
    osc.frequency.exponentialRampToValueAtTime(140, time + 0.015);

    gain.gain.setValueAtTime(isAccent ? 0.45 : 0.3, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.018);

    osc.connect(gain);
    gain.connect(dest ?? this.out());
    osc.start(time);
    osc.stop(time + 0.02);

    // Ataque transitorio acústico (usando buffer de ruido precalculado para 0-GC)
    const dur = 0.016;
    let buffer: AudioBuffer | null = null;
    if (this.cachedNoiseClicks.length > 0) {
      buffer = this.cachedNoiseClicks[Math.floor(Math.random() * this.cachedNoiseClicks.length)];
    } else {
      const bufferSize = Math.floor(this.ctx.sampleRate * dur);
      buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * 0.0022));
      }
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(isAccent ? 2400 : 1700, time);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(isAccent ? 0.65 : 0.4, time);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(dest ?? this.out());
    noise.start(time);
    noise.stop(time + dur + 0.005);
  }

  // Reproduce una muestra de audio real de Jordan Migues (sin filtros artificiales para preservar el timbre acústico real)
  private playJordanSample(buffer: AudioBuffer, time: number, isAccent: boolean, gainScale: number = 1) {
    if (!this.ctx) return;

    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const gainNode = this.ctx.createGain();
    // Dinámica: los acentos suenan bastante más fuertes que el resto para que se sienta el groove
    // (las muestras llegan como mucho al 65 % de la escala, así que 1,3 no satura)
    const volume = (isAccent ? ACCENT_GAIN : NORMAL_GAIN) * gainScale;
    const scheduleTime = Math.max(time, this.ctx.currentTime);
    gainNode.gain.setValueAtTime(volume, scheduleTime);

    source.connect(gainNode);
    gainNode.connect(this.bus('palmas'));
    source.start(scheduleTime);
  }

  // Contrapalma (segunda palma de algunos patrones): una posición por medio paso. Suena con el timbre contrario al elegido
  // (sorda si las palmas son brillantes y al revés) para que se distinga de la palma principal. El 1.er golpe es suave y el 2.º fuerte.
  private scheduleContraAudio(stepIdx: number, time: number) {
    const contra = this.rhythm.contra;
    if (!this.ctx || !contra || !this.palmasEnabled) return;
    const half = this.getStepDurationSeconds() / 2;
    for (let k = 0; k < 2; k++) {
      const hit = contra[stepIdx * 2 + k];
      if (!hit || hit === 'R') continue;
      const when = time + k * half;
      const isAccent = hit === 'A';
      const useSorda = this.palmaTone !== 'sordas' && this.jordanSordaBuffers.length > 0;
      const pool = useSorda ? this.jordanSordaBuffers : this.jordanAgudaBuffers;
      const idxs = useSorda ? (isAccent ? [0, 2, 5] : [1, 3, 4]) : isAccent ? [0, 3, 6, 9, 12, 13] : [1, 2, 4, 5, 7, 8, 10, 11];
      const buf = pool[idxs[Math.floor(Math.random() * idxs.length)]];
      if (this.audioSourceMode === 'jordan' && buf) this.playJordanSample(buf, when, isAccent, isAccent ? 0.85 : 0.6);
      else this.synthesizePalma(when, isAccent);
    }
  }

  // Cajón: cada golpe del patrón suena con el golpe grabado en ese mismo lugar de su partitura (si el ritmo tiene banco propio);
  // si no, se elige al azar un golpe grabado del mismo tipo (bajo, agudo o fantasma), sin repetir el anterior.
  // El cajón puede ir más fino que las palmas (p. ej. semicorcheas): entonces hay varios golpes por paso.
  private scheduleCajonAudio(stepIdx: number, time: number) {
    const cajon = this.rhythm.cajon;
    if (!this.ctx || !this.cajonEnabled || !cajon || Object.keys(this.cajonBuffers).length === 0) return;
    const sub = Math.max(1, Math.round(cajon.length / this.rhythm.steps.length));
    const subDur = this.getStepDurationSeconds() / sub;
    for (let k = 0; k < sub; k++) {
      const idx = stepIdx * sub + k;
      const hit = cajon[idx];
      if (!hit || hit === 'R') continue;
      const only = this.rhythm.cajonSamplesFrom;
      const own = only ? undefined : CAJON_BANKS[this.rhythm.id];
      let buffer: AudioBuffer | undefined;
      // (solo con el patrón oficial: los otros patrones de cajón no tienen grabación propia)
      if (own && !this.rhythm.cajonPatternIndex && own.types[idx] === hit && this.cajonBuffers[this.rhythm.id]) {
        buffer = this.cajonBuffers[this.rhythm.id][idx];
      } else {
        const pool: AudioBuffer[] = [];
        Object.entries(CAJON_BANKS).forEach(([id, bank]) => {
          if (only && id !== only) return;
          bank.types.split('').forEach((t, i) => {
            if (t === hit && this.cajonBuffers[id]?.[i]) pool.push(this.cajonBuffers[id][i]);
          });
        });
        if (pool.length === 0) continue;
        let n = Math.floor(Math.random() * pool.length);
        if (pool.length > 1 && n === this.lastCajonPick[hit]) n = (n + 1) % pool.length;
        this.lastCajonPick[hit] = n;
        buffer = pool[n];
      }
      if (!buffer) continue;
      if (this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      const gainNode = this.ctx.createGain();
      const when = Math.max(time + k * subDur, this.ctx.currentTime);
      gainNode.gain.setValueAtTime(0.95, when);
      source.connect(gainNode);
      gainNode.connect(this.bus('cajon'));
      source.start(when);
    }
  }

  /** Sonido de los ejercicios del entrenador: metrónomo y golpes agudos del cajón (con el volumen que eligió cada uno) */
  public openExerciseOutput(): ExerciseOutput {
    this.unlockAudio();
    void this.loadCajonSamples();
    const ctx = this.ctx as AudioContext;
    const master = ctx.createGain();
    master.connect(this.out());
    const hits = ctx.createGain();
    hits.gain.value = this.mixGain('cajon');
    hits.connect(master);
    const ticks = ctx.createGain();
    ticks.gain.value = this.mixGain('metronome');
    ticks.connect(master);
    let last = -1;
    return {
      now: () => ctx.currentTime,
      tick: (time, strong) => this.synthesizeMetronomeTick(time, strong, ticks),
      click: (time, strong) => this.synthesizeClick(Math.max(time, ctx.currentTime), strong, master),
      hit: (time, gain) => {
        const when = Math.max(time, ctx.currentTime);
        const own = this.cajonBuffers.r1;
        // Mientras se descargan las muestras, un golpe de madera sintetizado
        if (!own) return this.synthesizeClick(when, gain > 0.8, hits);
        const pool = own.filter((_, i) => CAJON_BANKS.r1.types[i] === 'A');
        let n = Math.floor(Math.random() * pool.length);
        if (n === last) n = (n + 1) % pool.length;
        last = n;
        const source = ctx.createBufferSource();
        source.buffer = pool[n];
        const node = ctx.createGain();
        node.gain.value = gain;
        source.connect(node);
        node.connect(hits);
        source.start(when);
      },
      close: () => {
        master.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
        window.setTimeout(() => master.disconnect(), 80);
      },
    };
  }

  private scheduleStepAudio(stepIdx: number, time: number) {
    if (!this.ctx) return;
    const hit = this.rhythm.steps[stepIdx];
    if (hit === 'R') return;
    if (!this.palmasEnabled) return;

    const isAccent = hit === 'A';

    // Siempre priorizar las muestras acústicas reales de Jordan Migues
    if (this.audioSourceMode === 'jordan' && (this.jordanAgudaBuffers.length > 0 || this.jordanSordaBuffers.length > 0)) {
      const isSorda = this.palmaTone === 'sordas';

      // --- MODO PALMA SORDA (Grabación real acústica de Jordan Migues de Ritmo VII) ---
      if (isSorda && this.jordanSordaBuffers.length > 0) {
        // En Ritmo VII (Tientos/Farruca en 4/4), mapeo exacto 1-a-1 idéntico a la partitura y video
        if (this.rhythm.id === 'r7') {
          const hitIdx = RITMO_VII_STEP_TO_HIT_INDEX[stepIdx];
          if (hitIdx !== undefined && this.jordanSordaBuffers[hitIdx]) {
            const isCompasAccent = hitIdx === 0 || hitIdx === 2 || hitIdx === 3 || hitIdx === 5;
            this.playJordanSample(this.jordanSordaBuffers[hitIdx], time, isAccent || isCompasAccent);
            return;
          }
        }

        // Para acentos sordos en cualquier compás, usamos los golpes acentuados reales (1, 3, 6)
        if (isAccent) {
          const accentIndices = [0, 2, 5];
          const chosen = accentIndices[Math.floor(Math.random() * accentIndices.length)];
          if (this.jordanSordaBuffers[chosen]) {
            this.playJordanSample(this.jordanSordaBuffers[chosen], time, true);
            return;
          }
        }

        // Para golpes sordos regulares, variaciones humanas naturales (golpes 2, 4, 5)
        const normalIndices = [1, 3, 4];
        const chosen = normalIndices[Math.floor(Math.random() * normalIndices.length)];
        if (this.jordanSordaBuffers[chosen]) {
          this.playJordanSample(this.jordanSordaBuffers[chosen], time, false);
          return;
        }

        // Respaldo de muestra sorda
        this.playJordanSample(this.jordanSordaBuffers[0], time, isAccent);
        return;
      }

      // --- MODO PALMA AGUDA / SECA (Grabación real de Jordan Migues de Ritmo I) ---
      if (!isSorda && this.jordanAgudaBuffers.length > 0) {
        // En Ritmo I (compás de 12), mapeo exacto 1-a-1 idéntico a la partitura y video
        // (solo con el patrón oficial: los otros patrones no tienen grabación propia y usan las palmas sueltas)
        if (this.rhythm.id === 'r1' && !this.rhythm.patternIndex) {
          const hitIdx = RITMO_I_STEP_TO_HIT_INDEX[stepIdx];
          if (hitIdx !== undefined && this.jordanAgudaBuffers[hitIdx]) {
            // Tiempos 12, 3, 6, 8 y 10 del compás de 12
            const isCompasAccent = hitIdx === 0 || hitIdx === 3 || hitIdx === 6 || hitIdx === 9 || hitIdx === 12;
            this.playJordanSample(this.jordanAgudaBuffers[hitIdx], time, isAccent || isCompasAccent);
            return;
          }
        }

        // Para acentos agudos en cualquier compás, usamos los golpes acentuados reales (1, 4, 7, 10, 13, 14)
        if (isAccent) {
          const accentIndices = [0, 3, 6, 9, 12, 13];
          const chosen = accentIndices[Math.floor(Math.random() * accentIndices.length)];
          if (this.jordanAgudaBuffers[chosen]) {
            this.playJordanSample(this.jordanAgudaBuffers[chosen], time, true);
            return;
          }
        }

        // Para golpes agudos regulares, variaciones humanas naturales (golpes 2, 3, 5, 6, 8, 9, 11, 12)
        const normalIndices = [1, 2, 4, 5, 7, 8, 10, 11];
        const chosen = normalIndices[Math.floor(Math.random() * normalIndices.length)];
        if (this.jordanAgudaBuffers[chosen]) {
          this.playJordanSample(this.jordanAgudaBuffers[chosen], time, false);
          return;
        }

        // Respaldo de muestra aguda
        this.playJordanSample(this.jordanAgudaBuffers[0], time, isAccent);
        return;
      }

      // Si por alguna razón se pidió secas pero sólo hay sordas cargadas o viceversa, usar la real disponible
      const fallbackPool = this.jordanAgudaBuffers.length > 0 ? this.jordanAgudaBuffers : this.jordanSordaBuffers;
      if (fallbackPool.length > 0) {
        const pick = fallbackPool[Math.floor(Math.random() * fallbackPool.length)];
        this.playJordanSample(pick, time, isAccent);
        return;
      }
    }

    // Fallback acústico puramente percusivo sin osciladores de tono artificial
    this.synthesizePalma(time, isAccent);
  }

  private renderLoop() {
    if (!this.isRunning || !this.ctx) return;

    const currentTime = this.ctx.currentTime;

    // Protección anti-desincronización si la pestaña estuvo en segundo plano
    if (this.visualQueue.length > 50) {
      this.visualQueue = this.visualQueue.filter((evt) => evt.time >= currentTime - 0.1);
    }

    while (this.visualQueue.length > 0 && this.visualQueue[0].time <= currentTime + 0.015) {
      const evt = this.visualQueue.shift();
      if (evt) {
        if (evt.step <= -100) {
          // Count-in event
          const countIdx = -100 - evt.step;
          const beat = this.countInBeats[countIdx];
          if (beat) {
            this.onCountInStepCallback?.(beat.num, countIdx, this.countInBeats.length);
          }
        } else {
          // Normal pattern step
          this.onStepCallback?.(evt.step, this.cycleCount, evt.sub ?? 0);
        }
      }
    }

    this.animFrameId = requestAnimationFrame(() => this.renderLoop());
  }

  // Síntesis acústica orgánica de palma (ruido multicapa resonante, CERO pitidos de oscilador sintético)
  public synthesizePalma(time: number, isAccent: boolean) {
    if (!this.ctx) return;
    const isSeca = this.palmaTone === 'secas';
    const microClaps = [0, 0.005, 0.01];
    const pool = isSeca ? this.cachedNoiseSecas : this.cachedNoiseSordas;
    const dur = isSeca ? 0.068 : 0.088;

    microClaps.forEach((offset, idx) => {
      if (!this.ctx) return;
      let buffer: AudioBuffer | null = null;
      if (pool.length > 0) {
        buffer = pool[idx % pool.length];
      } else {
        const bufferSize = Math.floor(this.ctx.sampleRate * dur);
        buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        const decay = isSeca ? 0.011 : 0.019;
        for (let i = 0; i < bufferSize; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * decay));
        }
      }

      const src = this.ctx.createBufferSource();
      src.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      const baseFreq = isSeca ? (isAccent ? 1850 : 1400) : (isAccent ? 940 : 750);
      filter.frequency.setValueAtTime(baseFreq, time + offset);
      filter.Q.setValueAtTime(isSeca ? 2.2 : 3.0, time + offset);

      const gain = this.ctx.createGain();
      const volume = (isAccent ? 0.95 : 0.45) / (idx * 0.45 + 1);
      gain.gain.setValueAtTime(volume, time + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, time + offset + dur);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.bus('palmas'));
      src.start(time + offset);
      src.stop(time + offset + dur + 0.01);
    });
  }

  // Interactive beat / group preview
  public previewBeatGroup(startStep: number, length: number) {
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const stepDur = this.getStepDurationSeconds();

    // La vista previa suena siempre, aunque la capa de palmas esté silenciada
    const wasOn = this.palmasEnabled;
    this.palmasEnabled = true;
    for (let i = 0; i < length; i++) {
      this.scheduleStepAudio(startStep + i, now + i * stepDur);
      this.scheduleContraAudio(startStep + i, now + i * stepDur);
      this.scheduleCajonAudio(startStep + i, now + i * stepDur);
    }
    this.palmasEnabled = wasOn;
  }

  // Single tap for Tap Tempo button
  public tapSound() {
    this.init();
    if (!this.ctx) return;

    if (this.audioSourceMode === 'jordan') {
      if (this.palmaTone === 'sordas' && this.jordanSordaBuffers.length > 0) {
        const normalIndices = [1, 3, 4];
        const chosen = normalIndices[Math.floor(Math.random() * normalIndices.length)];
        this.playJordanSample(this.jordanSordaBuffers[chosen], this.ctx.currentTime, false);
        return;
      }
      if (this.palmaTone === 'secas' && this.jordanAgudaBuffers.length > 0) {
        const normalIndices = [1, 2, 4, 5, 7, 8, 10, 11];
        const chosen = normalIndices[Math.floor(Math.random() * normalIndices.length)];
        this.playJordanSample(this.jordanAgudaBuffers[chosen], this.ctx.currentTime, false);
        return;
      }
    }

    this.synthesizePalma(this.ctx.currentTime, false);
  }
}
