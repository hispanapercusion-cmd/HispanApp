// Volumen de cada capa de sonido (0 a 100). Se recuerda en este dispositivo. 100 = la mezcla original.
export type MixLayer = 'palmas' | 'cajon' | 'metronome' | 'voice';
export type Mix = Record<MixLayer, number>;

const KEY = 'hispanapp_mix';
export const MIX_MIN = 10; // para silenciar del todo está el botón de cada capa
const DEFAULT_MIX: Mix = { palmas: 100, cajon: 100, metronome: 100, voice: 100 };

export function loadMix(): Mix {
  const mix = { ...DEFAULT_MIX };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    (Object.keys(mix) as MixLayer[]).forEach((k) => {
      const v = saved?.[k];
      if (typeof v === 'number' && Number.isFinite(v)) mix[k] = Math.min(100, Math.max(MIX_MIN, Math.round(v)));
    });
  } catch {
    // Ignorar
  }
  return mix;
}

export function saveMix(mix: Mix) {
  try {
    localStorage.setItem(KEY, JSON.stringify(mix));
  } catch {
    // Ignorar
  }
}
