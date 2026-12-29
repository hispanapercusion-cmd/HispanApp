import { PALMAS_METHOD } from '../data/rhythms';
import { EXERCISES, type ExerciseId } from '../audio/exercises';
import type { UserFlamencoLevel } from '../types';
import type { Progress } from './progress';
import { dayKey } from './practice';

/**
 * «Tu práctica de hoy»: una rutina de 10 minutos en 3 pasos (calentar, ritmo del día y un poco más rápido).
 * El ritmo cambia cada vez que se completa una; la velocidad sale de lo que el alumno aguanta y de cómo dijo que le fue.
 * Solo se guarda en el dispositivo.
 */
const KEY = 'hispanapp_daily';
export const STEP_SECONDS = [180, 300, 120];

export interface DailyStep {
  /** Ejercicio del entrenador (solo PRO, al calentar); si no hay, se practica el ritmo a `bpm` */
  exercise?: ExerciseId;
  bpm: number;
  seconds: number;
}
export interface DailyPlan {
  rhythmId: string;
  rhythmIndex: number;
  steps: DailyStep[];
  /** Paso en curso y segundos que le quedan */
  step: number;
  left: number;
  started: boolean;
}
export type Feeling = 'easy' | 'good' | 'hard';

interface Current {
  date: string;
  rhythmId: string;
  steps: DailyStep[];
  step: number;
  left: number;
}
export interface DailyState {
  /** Velocidad final de cada ritmo, ajustada con «¿Cómo te fue?» */
  aims: Record<string, number>;
  /** Último ritmo completado, cuántas prácticas lleva y qué día hizo la última */
  last: string;
  count: number;
  doneOn: string;
  current: Current | null;
}

const EMPTY: DailyState = { aims: {}, last: '', count: 0, doneOn: '', current: null };
const isNum = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;

export function loadDaily(): DailyState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<DailyState>;
    const aims: Record<string, number> = {};
    for (const [id, v] of Object.entries(raw.aims || {})) if (isNum(v, 35, 270)) aims[id] = v;
    const c = raw.current;
    const ok =
      !!c && typeof c.date === 'string' && PALMAS_METHOD.some((r) => r.id === c.rhythmId) && Array.isArray(c.steps) && c.steps.length === STEP_SECONDS.length &&
      c.steps.every((s) => isNum(s?.bpm, 35, 270) && isNum(s.seconds, 1, 3600) && (!s.exercise || EXERCISES.includes(s.exercise))) &&
      Number.isInteger(c.step) && isNum(c.step, 0, STEP_SECONDS.length - 1) && isNum(c.left, 0, 3600);
    return {
      aims,
      last: typeof raw.last === 'string' ? raw.last : '',
      count: isNum(raw.count, 0, 1e6) ? Math.floor(raw.count) : 0,
      doneOn: typeof raw.doneOn === 'string' ? raw.doneOn : '',
      current: ok ? c : null,
    };
  } catch {
    return EMPTY;
  }
}

export function saveDaily(s: DailyState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Ignorar
  }
}

export function clearDaily() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Ignorar
  }
}

const LEVEL_FACTOR: Record<UserFlamencoLevel, number> = { Bajo: 0.7, Medio: 0.85, Alto: 1 };
/** Ritmos de la versión gratis: I y VI */
const FREE = [0, 5];
const round5 = (n: number) => Math.round(n / 5) * 5;

/** Velocidad final de un ritmo: la ajustada, la máxima mantenida 1 minuto o, si no hay ninguna, según el nivel */
function aimFor(state: DailyState, rhythmIndex: number, level: UserFlamencoLevel | undefined, progress: Progress) {
  const { id, bpmRange } = PALMAS_METHOD[rhythmIndex];
  const base = state.aims[id] || progress[id]?.b || round5(bpmRange.default * (LEVEL_FACTOR[level as UserFlamencoLevel] ?? LEVEL_FACTOR.Medio));
  return Math.min(270, Math.max(bpmRange.min + 10, base));
}

/** Práctica de hoy: la que está a medias o, si no hay, una nueva. `running`: en marcha, no se corta aunque pase la medianoche */
export function dailyPlan(state: DailyState, isPro: boolean, level: UserFlamencoLevel | undefined, progress: Progress, running: boolean): DailyPlan {
  const c = state.current;
  if (c && (running || c.date === dayKey(new Date()))) {
    const rhythmIndex = PALMAS_METHOD.findIndex((r) => r.id === c.rhythmId);
    if (isPro || (FREE.includes(rhythmIndex) && !c.steps.some((s) => s.exercise))) {
      return { rhythmId: c.rhythmId, rhythmIndex, steps: c.steps, step: c.step, left: c.left, started: true };
    }
  }
  const order = isPro ? PALMAS_METHOD.map((_, i) => i) : FREE;
  const rhythmIndex = order[(order.findIndex((i) => PALMAS_METHOD[i].id === state.last) + 1) % order.length];
  const { id, bpmRange } = PALMAS_METHOD[rhythmIndex];
  const aim = aimFor(state, rhythmIndex, level, progress);
  // Siempre de menos a más, también en los ritmos lentos
  const work = Math.min(aim - 5, Math.max(bpmRange.min + 5, round5(aim * 0.85)));
  const warm = Math.min(work - 5, Math.max(bpmRange.min, round5(aim * 0.65)));
  const steps: DailyStep[] = [warm, work, aim].map((bpm, i) => ({ bpm, seconds: STEP_SECONDS[i] }));
  if (isPro) steps[0].exercise = EXERCISES[state.count % EXERCISES.length];
  return { rhythmId: id, rhythmIndex, steps, step: 0, left: steps[0].seconds, started: false };
}

export const isDoneToday = (s: DailyState) => s.doneOn === dayKey(new Date());

export const keepPlan = (s: DailyState, p: DailyPlan, step: number, left: number): DailyState => ({
  ...s,
  current: { date: p.started && s.current ? s.current.date : dayKey(new Date()), rhythmId: p.rhythmId, steps: p.steps, step, left },
});

export const completeDaily = (s: DailyState, p: DailyPlan): DailyState => ({
  ...s,
  last: p.rhythmId,
  count: s.count + 1,
  doneOn: s.current?.date ?? dayKey(new Date()), // el día en que la empezó
  current: null,
});

/** Ajusta la próxima vez de ese ritmo: fácil +5 %, bien +2 %, difícil −5 % */
export function applyFeeling(s: DailyState, p: DailyPlan, feeling: Feeling): DailyState {
  const { min, max } = PALMAS_METHOD[p.rhythmIndex].bpmRange;
  const aim = p.steps[p.steps.length - 1].bpm;
  const next = Math.round(aim * { easy: 1.05, good: 1.02, hard: 0.95 }[feeling]);
  return { ...s, aims: { ...s.aims, [p.rhythmId]: Math.max(min + 10, Math.min(Math.max(max, aim), next)) } };
}
