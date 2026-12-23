// Ejercicios de técnica del entrenador (Jordan, 23/12/2026). Aquí no hay sonido ni pantalla: solo qué toca en cada momento.
export type ExerciseId = 'subdivisiones' | 'soniquete' | 'resistencia';
/** Los que van con metrónomo (la resistencia es un reloj en silencio, sin velocidad) */
export type MetronomeExerciseId = Exclude<ExerciseId, 'resistencia'>;

export const EXERCISES: ExerciseId[] = ['subdivisiones', 'soniquete', 'resistencia'];
export const EXERCISE_BPM: Record<MetronomeExerciseId, { min: number; max: number; step: number; bpm: number }> = {
  subdivisiones: { min: 40, max: 120, step: 5, bpm: 60 },
  soniquete: { min: 50, max: 220, step: 5, bpm: 90 },
};

export type Hand = 'D' | 'I';

// --- Subdivisiones ---
/** Golpes por tiempo: negras, corcheas, tresillos, semicorcheas, seisillos y fusas, y de vuelta */
export const SUBDIVISION_PATH = [1, 2, 3, 4, 6, 8, 6, 4, 3, 2, 1];
export const SUBDIVISION_REPS = 10;

// --- Soniquete: compás de 12 empezando en el 12 ---
export const TWELVE = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
export const FLAM_BEATS = [12, 3, 6, 8, 10];
export const isFlam = (beat: number) => FLAM_BEATS.includes(TWELVE[beat]);
/**
 * Mano que golpea en un tiempo. El primer flam va de derecha a izquierda y la izquierda repite hasta el siguiente flam,
 * que va de izquierda a derecha, y así. Como hay 5 flams por vuelta, la vuelta siguiente empieza con la otra mano.
 * (La nota pequeña del flam es siempre la mano contraria.)
 */
export function soniqueteHand(round: number, beat: number): Hand {
  const flams = TWELVE.slice(0, beat + 1).filter((_, i) => isFlam(i)).length - 1;
  return (round * FLAM_BEATS.length + flams) % 2 === 0 ? 'I' : 'D';
}

// --- Resistencia: 4 giros de 15 s y uno de descanso de 30 s, se repite ---
export type Level = 'low' | 'mid' | 'high' | 'rest';
export const ENDURANCE_BLOCKS: { level: Level; seconds: number }[] = [
  { level: 'low', seconds: 15 },
  { level: 'mid', seconds: 15 },
  { level: 'low', seconds: 15 },
  { level: 'high', seconds: 15 },
  { level: 'rest', seconds: 30 },
];
/** Dónde está el reloj a los `seconds` segundos: serie, bloque y parte que queda (de 1 a 0) */
export function enduranceAt(seconds: number) {
  const total = ENDURANCE_BLOCKS.reduce((a, b) => a + b.seconds, 0);
  const round = Math.floor(seconds / total);
  let t = seconds - round * total;
  let part = 0;
  while (part < ENDURANCE_BLOCKS.length - 1 && t >= ENDURANCE_BLOCKS[part].seconds) t -= ENDURANCE_BLOCKS[part++].seconds;
  return { round, part, left: 1 - t / ENDURANCE_BLOCKS[part].seconds };
}

// --- Tramos de los ejercicios con metrónomo (un compás o una vuelta) ---
export interface Section {
  index: number;
  round: number; // repetición o vuelta, desde 0
  part: number; // lugar dentro de la repetición, desde 0
  beats: number;
  perBeat: number; // golpes por tiempo
}

/** Tramo número `index` del ejercicio, o null si ya terminó */
export function sectionAt(id: MetronomeExerciseId, index: number): Section | null {
  if (id === 'soniquete') return { index, round: index, part: 0, beats: 12, perBeat: 1 };
  const n = SUBDIVISION_PATH.length;
  const round = Math.floor(index / n);
  return round >= SUBDIVISION_REPS ? null : { index, round, part: index % n, beats: 4, perBeat: SUBDIVISION_PATH[index % n] };
}

/** Mano de cada golpe alternado (D/I) dentro del tramo */
export const handAt = (s: Section, beat: number, hit: number): Hand => ((beat * s.perBeat + hit) % 2 === 0 ? 'D' : 'I');
