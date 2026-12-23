// Ejercicios de técnica del entrenador (Jordan, 23/12/2026): qué suena en cada tiempo. Aquí no hay sonido ni pantalla.
// Cada ejercicio es una lista de tramos seguidos (un compás, una vuelta o un bloque de 15 s).
export type ExerciseId = 'subdivisiones' | 'soniquete' | 'resistencia';
export type Level = 'low' | 'mid' | 'high';

export interface ExerciseInfo {
  id: ExerciseId;
  min: number;
  max: number;
  step: number;
  bpm: number;
}

export const EXERCISES: ExerciseInfo[] = [
  { id: 'subdivisiones', min: 40, max: 120, step: 5, bpm: 60 },
  { id: 'soniquete', min: 50, max: 220, step: 5, bpm: 90 },
  // De 4 en 4: así cada bloque de 15 segundos tiene un número entero de tiempos
  { id: 'resistencia', min: 40, max: 140, step: 4, bpm: 80 },
];

/** Golpes por tiempo: negras, corcheas, tresillos, semicorcheas, seisillos y fusas, y de vuelta */
export const SUBDIVISION_PATH = [1, 2, 3, 4, 6, 8, 6, 4, 3, 2, 1];
export const SUBDIVISION_REPS = 10;
/** Compás de 12 empezando en el 12 */
export const TWELVE = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
export const FLAM_BEATS = [12, 3, 6, 8, 10];
/** Adelanto de la nota pequeña del flam, en segundos: se oyen dos golpes, no un unísono */
export const FLAM_GRACE = 0.035;
export const RESISTANCE_BLOCKS: Level[] = ['low', 'mid', 'low', 'high'];
export const BLOCK_SECONDS = 15;
export const REST_SECONDS = 30;
/** Resistencia: velocidad de cada nivel a partir de la baja */
export const LEVEL_PLUS: Record<Level, number> = { low: 0, mid: 20, high: 40 };

export interface Section {
  index: number;
  round: number; // repetición, vuelta o serie, desde 0
  part: number; // lugar dentro de la repetición, desde 0
  beats: number;
  perBeat: number; // golpes por tiempo (0 = descanso)
  /** Velocidad fija durante el tramo; sin ella, cada tiempo usa la elegida en ese momento */
  bpm?: number;
  seconds?: number;
}

/** Tramo número `index` del ejercicio, o null si ya terminó */
export function sectionAt(id: ExerciseId, index: number, bpm: number): Section | null {
  if (id === 'subdivisiones') {
    const n = SUBDIVISION_PATH.length;
    const round = Math.floor(index / n);
    return round >= SUBDIVISION_REPS ? null : { index, round, part: index % n, beats: 4, perBeat: SUBDIVISION_PATH[index % n] };
  }
  if (id === 'soniquete') return { index, round: index, part: 0, beats: 12, perBeat: 1 };
  const n = RESISTANCE_BLOCKS.length + 1;
  const part = index % n;
  const round = Math.floor(index / n);
  if (part === n - 1) return { index, round, part, beats: REST_SECONDS, perBeat: 0, bpm: 60, seconds: REST_SECONDS };
  const speed = bpm + LEVEL_PLUS[RESISTANCE_BLOCKS[part]];
  return { index, round, part, beats: Math.round((speed * BLOCK_SECONDS) / 60), perBeat: 4, bpm: speed, seconds: BLOCK_SECONDS };
}

export type Hand = 'D' | 'I';
export const otherHand = (h: Hand): Hand => (h === 'D' ? 'I' : 'D');

export interface ExerciseHit {
  at: number; // segundos desde el comienzo del tiempo (negativo: la nota pequeña del flam)
  gain: number;
}

/** Golpes de un tiempo del tramo */
export function hitsAt(id: ExerciseId, s: Section, beat: number, beatSeconds: number): ExerciseHit[] {
  if (id === 'soniquete') {
    return FLAM_BEATS.includes(TWELVE[beat])
      ? [{ at: -FLAM_GRACE, gain: 0.45 }, { at: 0, gain: 1.1 }]
      : [{ at: 0, gain: 0.5 }];
  }
  return Array.from({ length: s.perBeat }, (_, i) => ({ at: (i * beatSeconds) / s.perBeat, gain: i === 0 ? 0.9 : 0.55 }));
}

/** Mano de cada golpe alternado (D/I) dentro del tramo */
export const handAt = (s: Section, beat: number, hit: number): Hand => ((beat * s.perBeat + hit) % 2 === 0 ? 'D' : 'I');
