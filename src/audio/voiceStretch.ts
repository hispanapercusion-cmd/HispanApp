// Adapta una vuelta contada a la velocidad elegida SIN separar las palabras: estira o aprieta la grabación entera
// (técnica WSOLA, no cambia el tono) y hace caer la vocal de cada número en su tiempo.

export interface VoiceSegment {
  /** Muestra donde empieza el número (con su consonante), donde empieza su vocal y donde empieza el número siguiente */
  start: number;
  vowel: number;
  end: number;
}

export interface RenderedCount {
  samples: Float32Array;
  /** Muestra donde empieza cada número (la última posición es el final de la vuelta) */
  cuts: number[];
  /** Cuánto antes del tiempo empieza cada número, en muestras */
  leads: number[];
}

/**
 * @param gaps muestras que hay desde cada número hasta el siguiente
 * @param maxStretch cuánto se puede alargar la voz; en tempos más lentos queda un silencio hasta el número siguiente
 */
export function renderCount(
  source: Float32Array,
  segments: VoiceSegment[],
  gaps: number[],
  sampleRate: number,
  maxStretch: number
): RenderedCount {
  const n = segments.length;
  const leads = segments.map((s, i) => {
    const natural = s.end - s.vowel + (s.vowel - s.start);
    return Math.round((s.vowel - s.start) * Math.min(1, Math.max(0.55, gaps[i] / natural)));
  });
  const beats: number[] = [];
  gaps.reduce((t, gap) => (beats.push(t), t + gap), leads[0]);
  const total = Math.round(gaps.reduce((a, b) => a + b, 0));
  const cuts = beats.map((b, i) => Math.round(b - leads[i]));
  cuts.push(total);

  // Mapa de tiempo: para cada instante de salida, qué instante de la grabación suena
  const speechEnd = segments.map((s, i) => Math.min(cuts[i + 1], beats[i] + (s.end - s.vowel) * maxStretch));
  let seg = 0;
  const sourceAt = (t: number) => {
    while (seg < n - 1 && t >= cuts[seg + 1]) seg++;
    const s = segments[seg];
    if (t < beats[seg]) return s.vowel - ((beats[seg] - t) * (s.vowel - s.start)) / Math.max(1, leads[seg]);
    return Math.min(s.end, s.vowel + ((t - beats[seg]) * (s.end - s.vowel)) / Math.max(1, speechEnd[seg] - beats[seg]));
  };

  const win = Math.round(sampleRate * 0.03) & ~1;
  const hop = win / 2;
  const search = Math.round(sampleRate * 0.008);
  const window = new Float32Array(win);
  for (let i = 0; i < win; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / win);
  const at = (i: number) => (i >= 0 && i < source.length ? source[i] : 0);
  const similarity = (a: number, b: number, step: number) => {
    let sum = 0;
    let energy = 1e-6;
    for (let i = 0; i < win; i += step) {
      const y = at(b + i);
      sum += at(a + i) * y;
      energy += y * y;
    }
    return sum / Math.sqrt(energy);
  };

  const out = new Float32Array(total + win);
  let previous = -1;
  for (let t = -hop; t < total; t += hop) {
    const target = Math.round(sourceAt(Math.max(0, t + hop))) - hop;
    let pos = target;
    if (previous >= 0) {
      // Entre los trozos cercanos, el que mejor continúa lo que ya estaba sonando
      const next = previous + hop;
      if (Math.abs(next - target) > 2) {
        let best = -Infinity;
        for (let d = -search; d <= search; d += 4) {
          const score = similarity(next, target + d, 4);
          if (score > best) (best = score), (pos = target + d);
        }
        const coarse = pos;
        best = -Infinity;
        for (let d = -3; d <= 3; d++) {
          const score = similarity(next, coarse + d, 2);
          if (score > best) (best = score), (pos = coarse + d);
        }
      } else pos = next;
    }
    for (let i = Math.max(0, -t); i < win; i++) out[t + i] += at(pos + i) * window[i];
    previous = pos;
  }

  // Tempos lentos: la palabra se apaga suave y queda silencio hasta la siguiente
  const fade = Math.round(sampleRate * 0.06);
  for (let k = 0; k < n; k++) {
    const e = Math.round(speechEnd[k]);
    if (e >= cuts[k + 1] - 1) continue;
    for (let i = e - fade; i < cuts[k + 1]; i++) out[i] *= i >= e ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * (i - e + fade)) / fade);
  }
  return { samples: out.subarray(0, total), cuts, leads };
}
