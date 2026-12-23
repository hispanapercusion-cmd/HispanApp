/**
 * «Mi progreso»: segundos practicados y velocidad máxima de cada ritmo EN ESTE DISPOSITIVO (KEY). Igual que la racha
 * (practice.ts), si el alumno tiene cuenta los de sus otros dispositivos se copian aparte (OTHERS_KEY) y se suman al mostrarlos.
 * La velocidad cuenta solo si se mantuvo 1 minuto seguido, para que subir el número sin tocar no valga.
 */
const KEY = 'hispanapp_progress';
const OTHERS_KEY = 'hispanapp_progress_others';
export const HOLD_MS = 60000;

/** s: segundos practicados · b: velocidad máxima mantenida 1 minuto (0 = todavía ninguna) */
export interface RhythmProgress {
  s: number;
  b: number;
}
export type Progress = Record<string, RhythmProgress>;

/** Descarta lo que no tenga la forma esperada (memoria tocada a mano o datos de la nube) */
function clean(raw: unknown): Progress {
  const out: Progress = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^r\d{1,2}$/.test(id) || !v || typeof v !== 'object') continue;
    const { s, b } = v as Partial<RhythmProgress>;
    if (typeof s === 'number' && s > 0) out[id] = { s, b: typeof b === 'number' && b > 0 && b <= 400 ? Math.round(b) : 0 };
  }
  return out;
}

function read(key: string): Progress {
  try {
    return clean(JSON.parse(localStorage.getItem(key) || '{}'));
  } catch {
    return {};
  }
}

function write(key: string, p: Progress) {
  try {
    localStorage.setItem(key, JSON.stringify(p));
  } catch {
    // Ignorar
  }
}

export function addRhythmPractice(rhythmId: string, seconds: number, heldBpm: number) {
  if (!(seconds > 0 && seconds < 3600)) return;
  const own = read(KEY);
  const prev = own[rhythmId] || { s: 0, b: 0 };
  own[rhythmId] = { s: Math.round((prev.s + seconds) * 10) / 10, b: Math.max(prev.b, Math.round(heldBpm)) };
  write(KEY, own);
}

/** Junta lo de este dispositivo guardado en la cuenta con lo local (el mayor de cada dato) y lo devuelve */
export function mergeOwnProgress(saved: unknown): Progress {
  const own = read(KEY);
  for (const [id, v] of Object.entries(clean(saved))) {
    own[id] = { s: Math.max(own[id]?.s || 0, v.s), b: Math.max(own[id]?.b || 0, v.b) };
  }
  write(KEY, own);
  return own;
}

/** Suma de los otros dispositivos del alumno */
export function setOtherProgress(devices: unknown[]) {
  write(OTHERS_KEY, devices.map(clean).reduce(add, {}));
}

export function clearProgress() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(OTHERS_KEY);
  } catch {
    // Ignorar
  }
}

function add(a: Progress, b: Progress): Progress {
  const out = { ...a };
  for (const [id, v] of Object.entries(b)) out[id] = { s: (out[id]?.s || 0) + v.s, b: Math.max(out[id]?.b || 0, v.b) };
  return out;
}

export const getProgress = (): Progress => add(read(KEY), read(OTHERS_KEY));

/** Sigue la velocidad mientras suena y dice cuál se mantuvo durante el último minuto seguido (la menor de ese minuto) */
export function createSpeedTracker(bpm: number, now: number) {
  const start = now;
  let marks = [{ t: now, bpm }];
  let best = 0;
  const check = (t: number) => {
    const from = t - HOLD_MS;
    if (from >= start) {
      // La velocidad que sonaba al empezar ese minuto y las de después
      const first = marks.reduce((k, m, i) => (m.t <= from ? i : k), 0);
      marks = marks.slice(first);
      best = Math.max(best, Math.min(...marks.map((m) => m.bpm)));
    }
    return best;
  };
  return {
    change(next: number, t: number) {
      if (marks[marks.length - 1].bpm === next) return;
      check(t);
      marks.push({ t, bpm: next });
    },
    best: check,
  };
}
