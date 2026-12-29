// Voz que cuenta los números del reloj (del 1 al 12), en español y en inglés. Es una voz sintética: Kokoro-82M
// (licencia Apache 2.0, permite uso comercial), voces ef_dora (español) y af_heart (inglés).
// PCM 16 bits, mono, 24 kHz (little-endian): tres versiones seguidas de los 12 números (normal, corta y muy corta).
// `leads` = muestras desde el comienzo del archivo hasta la vocal: esa es la parte que tiene que caer en el tiempo.
export const VOZ_SAMPLE_RATE = 24000;
/** Segundos mínimos entre un número y el siguiente para usar cada versión (normal, corta, muy corta) */
export const VOZ_MIN_GAP = [0.44, 0.3, 0];

export type VozLang = 'es' | 'en';
export interface VozSet {
  url: string;
  banks: { lengths: number[]; leads: number[] }[];
}

export const VOZ_SETS: Record<VozLang, VozSet> = {
  es: {
    url: `${import.meta.env.BASE_URL}audio/voz-es.bin`,
    banks: [
      { lengths: [9360, 9840, 9840, 10800, 11520, 9000, 11880, 10320, 9360, 9720, 11021, 11520], leads: [480, 1080, 840, 1080, 830, 1320, 1320, 720, 720, 1320, 340, 960] },
      { lengths: [7680, 8640, 6960, 8510, 8160, 5760, 8520, 8160, 8160, 6480, 8160, 8508], leads: [840, 960, 1080, 452, 1080, 600, 1320, 720, 480, 840, 600, 465] },
      { lengths: [6657, 6240, 6480, 6115, 6740, 5760, 6853, 6212, 6270, 6480, 6013, 6099], leads: [692, 720, 1080, 363, 860, 600, 1107, 462, 376, 840, 307, 363] },
    ],
  },
  en: {
    url: `${import.meta.env.BASE_URL}audio/voz-en.bin`,
    banks: [
      { lengths: [7200, 8160, 9360, 8760, 9360, 8760, 9000, 9120, 9600, 8640, 10560, 9840], leads: [720, 1320, 1320, 1320, 600, 1320, 1320, 480, 360, 1320, 480, 1320] },
      { lengths: [6000, 6960, 7200, 7200, 6960, 7680, 7440, 6960, 7200, 6720, 7200, 7920], leads: [360, 1320, 1080, 1200, 360, 840, 1320, 360, 480, 960, 480, 1320] },
      { lengths: [6000, 6960, 6744, 6720, 6259, 6535, 6851, 6243, 6400, 6240, 6050, 6255], leads: [360, 1320, 1035, 940, 319, 604, 1240, 331, 532, 960, 402, 319] },
    ],
  },
};
