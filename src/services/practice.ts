/**
 * Registro de práctica: segundos practicados por día EN ESTE DISPOSITIVO (KEY). Si el alumno tiene cuenta, los de sus otros
 * dispositivos se guardan aparte (OTHERS_KEY, copia de la nube: ver account.ts) y las estadísticas suman los dos.
 * Un día cuenta para la racha cuando se practica al menos 1 minuto.
 */
const KEY = 'hispanapp_practice';
const OTHERS_KEY = 'hispanapp_practice_others';
export const DAY_GOAL_SECONDS = 60;
// Diez años (unos 90 KB como mucho): la racha se calcula con estos días, así que borrar antes la cortaría
const KEEP_DAYS = 3650;

export type Days = Record<string, number>;

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const addDays = (d: Date, n: number) => {
  const c = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  c.setDate(c.getDate() + n);
  return c;
};

function read(key: string = KEY): Days {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '{}');
    const days: Days = {};
    if (raw && typeof raw.days === 'object' && raw.days) {
      for (const [k, v] of Object.entries(raw.days)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && v > 0) days[k] = v;
      }
    }
    return days;
  } catch {
    return {};
  }
}

function write(key: string, days: Days) {
  try {
    localStorage.setItem(key, JSON.stringify({ days }));
  } catch {
    // Ignorar
  }
}

/** Junta los días de este dispositivo guardados en la cuenta con los locales (el mayor de cada día) y los devuelve */
export function mergeOwnDays(saved: Days): Days {
  const days = read();
  let changed = false;
  for (const [k, v] of Object.entries(saved)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && v > (days[k] || 0)) {
      days[k] = v;
      changed = true;
    }
  }
  if (changed) write(KEY, days);
  return days;
}

/** Guarda la práctica hecha en los otros dispositivos del alumno */
export function setOtherDays(days: Days) {
  write(OTHERS_KEY, days);
}

/** Quita la práctica de este dispositivo (al cerrar sesión: ya está en la cuenta) */
export function clearPractice() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(OTHERS_KEY);
  } catch {
    // Ignorar
  }
}

export interface PracticeStats {
  /** Días seguidos con al menos 1 minuto (cuenta hoy, o hasta ayer si hoy aún no se practicó) */
  streak: number;
  todaySeconds: number;
  /** Minutos de los últimos 7 días, hoy incluido */
  weekMinutes: number;
  /** Minutos de los 7 días anteriores a esos */
  prevWeekMinutes: number;
  /** Últimos 7 días, del más antiguo a hoy */
  last7: { date: Date; done: boolean; isToday: boolean }[];
}

export function getPracticeStats(now: Date = new Date()): PracticeStats {
  const days = read();
  for (const [k, v] of Object.entries(read(OTHERS_KEY))) days[k] = (days[k] || 0) + v;
  const done = (d: Date) => (days[dayKey(d)] || 0) >= DAY_GOAL_SECONDS;
  let streak = 0;
  let cursor = done(now) ? now : addDays(now, -1);
  while (done(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(now, i - 6);
    return { date, done: done(date), isToday: i === 6 };
  });
  const weekSeconds = last7.reduce((sum, d) => sum + (days[dayKey(d.date)] || 0), 0);
  let prevSeconds = 0;
  for (let i = 7; i < 14; i++) prevSeconds += days[dayKey(addDays(now, -i))] || 0;
  return { streak, todaySeconds: days[dayKey(now)] || 0, weekMinutes: Math.round(weekSeconds / 60), prevWeekMinutes: Math.round(prevSeconds / 60), last7 };
}

export function addPracticeSeconds(seconds: number, now: Date = new Date()): PracticeStats {
  if (seconds > 0 && seconds < 3600) {
    const days = read();
    const key = dayKey(now);
    days[key] = Math.round(((days[key] || 0) + seconds) * 10) / 10;
    const oldest = dayKey(addDays(now, -KEEP_DAYS));
    for (const k of Object.keys(days)) if (k < oldest) delete days[k];
    write(KEY, days);
  }
  return getPracticeStats(now);
}
