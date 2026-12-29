import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, Minus, Pause, Play, Plus, X } from 'lucide-react';
import { useLang } from '../i18n';
import type { FlamencoAudioEngine } from '../audio/engine';
import { ExercisePlayer, type ExerciseTick } from '../audio/exercisePlayer';
import {
  ENDURANCE_BLOCKS, enduranceAt, EXERCISE_BPM, handAt, isFlam, soniqueteHand, SUBDIVISION_PATH, SUBDIVISION_REPS, TWELVE,
  type ExerciseId, type Hand, type Level,
} from '../audio/exercises';
import { disableKeepAwake, enableKeepAwake } from '../services/keepAwake';

type LFn = (es: string, en: string) => string;

export const exerciseTexts = (id: ExerciseId, L: LFn) =>
  ({
    subdivisiones: {
      name: L('Subdivisiones', 'Subdivisions'),
      short: L('De negras a fusas y de vuelta. 10 repeticiones.', 'From quarter notes to thirty-seconds and back. 10 reps.'),
      how: L('Golpes sencillos alternando las manos. El pulso no cambia: solo entran más golpes en cada tiempo. Busca precisión, no velocidad.', 'Single strokes, alternating hands. The pulse stays the same: only the number of strokes per beat changes. Aim for precision, not speed.'),
    },
    soniquete: {
      name: 'Soniquete',
      short: L('Flams alternados sobre el compás de 12.', 'Alternating flams over the 12-beat compás.'),
      how: L('La mano que termina el flam repite hasta el siguiente, y ahí cambia. En cada flam se tienen que oír los dos golpes, no uno solo.', 'The hand that ends the flam keeps playing until the next one, then they swap. In each flam you should hear two strokes, not one.'),
    },
    resistencia: {
      name: L('Resistencia', 'Endurance'),
      short: L('1 minuto sin parar y 30 segundos de descanso.', '1 minute non-stop and 30 seconds of rest.'),
      how: L('Golpes sencillos alternando las manos, sin parar. Tú eliges tu velocidad baja, media y alta (la máxima).', 'Single strokes, alternating hands, non-stop. You choose your own low, medium and high (top) speed.'),
    },
  })[id];

const figureName = (n: number, L: LFn) =>
  ({
    1: L('Negras', 'Quarter notes'),
    2: L('Corcheas', 'Eighth notes'),
    3: L('Tresillos', 'Triplets'),
    4: L('Semicorcheas', 'Sixteenth notes'),
    6: L('Seisillos', 'Sextuplets'),
    8: L('Fusas', 'Thirty-second notes'),
  })[n] || '';

/** Figura de un tiempo: cabezas, plicas, barras y el 3 o el 6 encima; la nota que suena, en naranja */
const BeatFigure: React.FC<{ n: number; active: number; hands: string[] }> = ({ n, active, hands }) => {
  const w = 280;
  const x = (i: number) => (n === 1 ? w / 2 : 24 + (i * (w - 48)) / (n - 1));
  const beams = n === 1 ? 0 : n <= 3 ? 1 : n <= 6 ? 2 : 3;
  return (
    <svg viewBox={`0 0 ${w} 132`} className="w-full" aria-hidden="true">
      {(n === 3 || n === 6) && <text x={w / 2} y="14" textAnchor="middle" fill="#d1d5db" fontSize="15" fontStyle="italic" fontFamily="serif">{n}</text>}
      {Array.from({ length: beams }, (_, b) => (
        <rect key={b} x={x(0) + 6} y={22 + b * 10} width={x(n - 1) - x(0) + 2} height="6" fill="#d1d5db" />
      ))}
      {Array.from({ length: n }, (_, i) => {
        const on = i === active;
        const c = on ? '#FF5533' : '#d1d5db';
        return (
          <g key={i}>
            <rect x={x(i) + 6} y="22" width="2" height="60" fill={c} />
            <ellipse cx={x(i)} cy="83" rx="8.5" ry="6.5" transform={`rotate(-20 ${x(i)} 83)`} fill={c} />
            <text x={x(i)} y="118" textAnchor="middle" fill={on ? '#FF5533' : '#9ca3af'} fontSize={on ? 20 : 16} fontWeight="700">{hands[i]}</text>
          </g>
        );
      })}
    </svg>
  );
};

/** Partitura del Soniquete: 12 negras en 4 compases de 3/4, con los flams (nota pequeña) y la mano de cada golpe */
const SoniqueteScore: React.FC<{ round: number; active: number; letter: (h: Hand) => string }> = ({ round, active, letter }) => (
  <div className="space-y-1" data-testid="soniquete-score">
    {[0, 6].map((from) => (
      <svg key={from} viewBox="0 0 330 122" className="w-full" aria-hidden="true">
        <line x1="4" x2="326" y1="74" y2="74" stroke="#4b5563" strokeWidth="1.5" />
        {[4, 180, 326].map((x) => (
          <line key={x} x1={x} x2={x} y1="56" y2="92" stroke="#6b7280" strokeWidth={from === 6 && x === 326 ? 4 : 1.5} />
        ))}
        {from === 0 && (
          <g fill="#d1d5db" fontFamily="serif" fontWeight="700" fontSize="20" textAnchor="middle">
            <text x="17" y="72">3</text>
            <text x="17" y="90">4</text>
          </g>
        )}
        {Array.from({ length: 6 }, (_, k) => {
          const beat = from + k;
          const x = 52 + k * 50 + (k > 2 ? 4 : 0);
          const flam = isFlam(beat);
          const hand = soniqueteHand(round, beat);
          const c = beat === active ? '#FF5533' : '#e5e7eb';
          const soft = beat === active ? '#FF5533' : '#9ca3af';
          return (
            <g key={beat} data-beat={TWELVE[beat]} data-hands={`${flam ? (hand === 'D' ? 'I' : 'D') : ''}${hand}`}>
              <text x={x} y="12" textAnchor="middle" fill={soft} fontSize="12" fontWeight="600">{TWELVE[beat]}</text>
              {flam && <path d={`M${x - 5} 19 L${x + 6} 23 L${x - 5} 27`} fill="none" stroke={c} strokeWidth="2" />}
              <rect x={x + 5.5} y="34" width="2" height="39" fill={c} />
              <ellipse cx={x} cy="74" rx="8" ry="6" transform={`rotate(-20 ${x} 74)`} fill={c} />
              {flam && (
                <g>
                  <ellipse cx={x - 19} cy="74" rx="4.8" ry="3.7" transform={`rotate(-20 ${x - 19} 74)`} fill={c} />
                  <path d={`M${x - 15} 73 V50 q1 6 6 9 M${x - 20} 63 L${x - 8} 54`} fill="none" stroke={c} strokeWidth="1.4" />
                  <path d={`M${x - 19} 82 Q${x - 10} 90 ${x - 1} 84`} fill="none" stroke={c} strokeWidth="1.4" />
                  <text x={x - 17} y="110" textAnchor="middle" fill={soft} fontSize="12" fontWeight="700">{letter(hand === 'D' ? 'I' : 'D')}</text>
                </g>
              )}
              <text x={x} y="110" textAnchor="middle" fill={c} fontSize="17" fontWeight="700">{letter(hand)}</text>
            </g>
          );
        })}
      </svg>
    ))}
  </div>
);

/** Reloj de la resistencia: el área de color se va vaciando con el giro */
const EnduranceClock: React.FC<{ left: number; color: string; label: string }> = ({ left, color, label }) => {
  const a = (1 - left) * 2 * Math.PI;
  const x = 100 + 92 * Math.sin(a);
  const y = 100 - 92 * Math.cos(a);
  return (
    <svg viewBox="0 0 200 200" className="w-full max-w-[260px] mx-auto block" role="img" aria-label={label} data-testid="endurance-clock" data-left={left.toFixed(3)}>
      <circle cx="100" cy="100" r="92" fill="#1f2430" />
      {left > 0.999 ? (
        <circle cx="100" cy="100" r="92" fill={color} />
      ) : (
        <path d={`M100 100 L${x} ${y} A92 92 0 ${left > 0.5 ? 1 : 0} 1 100 8 Z`} fill={color} />
      )}
      <line x1="100" y1="100" x2={x} y2={y} stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <circle cx="100" cy="100" r="58" fill="#0f1218" />
      <text x="100" y="109" textAnchor="middle" fill="#fff" fontSize={label.length > 6 ? 21 : 28} fontWeight="700">{label}</text>
    </svg>
  );
};

/** Un ejercicio del entrenador: explicación, guía en pantalla y Play */
export const ExerciseView: React.FC<{
  id: ExerciseId;
  engine: FlamencoAudioEngine;
  onBack: () => void;
  onClose: () => void;
  onStart: () => void;
  onPractice: (seconds: number, done: boolean) => void;
  /** Dentro de «Tu práctica de hoy»: barra con el tiempo que queda */
  header?: React.ReactNode;
  onPlayingChange?: (playing: boolean) => void;
}> = ({ id, engine, onBack, onClose, onStart, onPractice, header, onPlayingChange }) => {
  const { L } = useLang();
  const info = id === 'resistencia' ? null : EXERCISE_BPM[id];
  const text = exerciseTexts(id, L);
  const [bpm, setBpm] = useState(info?.bpm ?? 0);
  // Soniquete va siempre solo con el metrónomo
  const [guide, setGuide] = useState(id === 'subdivisiones');
  const [playing, setPlaying] = useState(false);
  const [tick, setTick] = useState<ExerciseTick | null>(null);
  const [finished, setFinished] = useState(false);
  // Resistencia: segundos de reloj (null = sin empezar) y cuenta 3-2-1 en silencio
  const [clock, setClock] = useState<number | null>(null);
  const clockRef = useRef(0);
  const [lead, setLead] = useState(0);
  const player = useRef<ExercisePlayer | null>(null);

  const stop = useCallback(() => {
    player.current?.pause();
    setPlaying(false);
  }, []);

  const toggle = () => {
    if (playing) return stop();
    enableKeepAwake(); // dentro del toque
    onStart();
    if (id === 'resistencia') {
      setClock(clockRef.current);
      setLead(3);
      setPlaying(true);
      return;
    }
    if (!player.current) {
      player.current = new ExercisePlayer(engine, id, bpm, guide, setTick, () => {
        setPlaying(false);
        setTick(null);
        setFinished(true);
      });
    }
    setFinished(false);
    player.current.play();
    setPlaying(true);
  };

  const restart = () => {
    stop();
    player.current = null;
    setTick(null);
    clockRef.current = 0;
    setClock(null);
  };

  // Reloj de la resistencia: al pausar se queda donde está
  useEffect(() => {
    if (!playing || id !== 'resistencia') return;
    const from = performance.now() + 3000;
    const base = clockRef.current;
    let frame = 0;
    const draw = () => {
      const s = (performance.now() - from) / 1000;
      setLead(s < 0 ? Math.ceil(-s) : 0);
      if (s >= 0) {
        clockRef.current = base + s;
        setClock(clockRef.current);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [playing, id]);

  const changeBpm = (d: number) => {
    if (!info) return;
    const v = Math.max(info.min, Math.min(info.max, bpm + d));
    setBpm(v);
    if (player.current) player.current.bpm = v;
  };
  const changeGuide = () => {
    setGuide(!guide);
    if (player.current) player.current.guide = !guide;
  };

  // El tiempo de los ejercicios también cuenta para la racha
  const practiceRef = useRef(onPractice);
  practiceRef.current = onPractice;
  useEffect(() => {
    if (!playing) return;
    let last = Date.now();
    const flush = (done: boolean) => {
      practiceRef.current((Date.now() - last) / 1000, done);
      last = Date.now();
    };
    const t = window.setInterval(() => flush(false), 10000);
    // Con la app en segundo plano el teléfono frena el sonido: se pausa
    const onHide = () => document.hidden && stop();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onHide);
      flush(true);
      disableKeepAwake();
    };
  }, [playing, stop]);
  useEffect(() => () => player.current?.pause(), []);
  const playingChangeRef = useRef(onPlayingChange);
  playingChangeRef.current = onPlayingChange;
  useEffect(() => {
    playingChangeRef.current?.(playing);
    return () => playingChangeRef.current?.(false);
  }, [playing]);

  const s = tick?.section;
  const letter = (h: Hand) => (h === 'D' ? L('D', 'R') : L('I', 'L'));
  const levelName = (l: Level) => ({ low: L('Bajo', 'Low'), mid: L('Medio', 'Medium'), high: L('Alto', 'High'), rest: L('Descanso', 'Rest') })[l];
  const chip = (on: boolean) => `rounded-full text-center font-semibold transition-colors ${on ? 'seg-active text-white' : 'segmented text-gray-400'}`;

  let status = '';
  let visual: React.ReactNode;
  if (id === 'subdivisiones') {
    const n = s?.perBeat ?? 1;
    status = L(`Repetición ${(s?.round ?? 0) + 1} de ${SUBDIVISION_REPS}`, `Rep ${(s?.round ?? 0) + 1} of ${SUBDIVISION_REPS}`);
    visual = (
      <>
        <p className="text-center text-xl font-bold" data-testid="exercise-now">{figureName(n, L)}</p>
        <BeatFigure n={n} active={s ? tick!.hit : -1} hands={Array.from({ length: n }, (_, i) => letter(s ? handAt(s, tick!.beat, i) : 'D'))} />
        <div className="flex gap-1" aria-hidden="true">
          {SUBDIVISION_PATH.map((v, i) => (
            <span key={i} className={`flex-1 py-1 text-[12px] ${chip(!!s && s.part === i)}`}>{v}</span>
          ))}
        </div>
        <p className="text-center text-[12px] text-gray-400">{L('Golpes por tiempo', 'Strokes per beat')}</p>
      </>
    );
  } else if (id === 'soniquete') {
    status = L(`Vuelta ${(s?.round ?? 0) + 1}`, `Cycle ${(s?.round ?? 0) + 1}`);
    visual = (
      <>
        <SoniqueteScore round={s?.round ?? 0} active={s ? tick!.beat : -1} letter={letter} />
        <p className="text-center text-[12px] text-gray-400">{L('D derecha · I izquierda. La letra pequeña es la primera mano del flam.', 'R right · L left. The small letter is the first hand of the flam.')}</p>
      </>
    );
  } else {
    const now = enduranceAt(clock ?? 0);
    const { level } = ENDURANCE_BLOCKS[now.part];
    status = L(`Serie ${now.round + 1}`, `Set ${now.round + 1}`);
    visual = <EnduranceClock left={now.left} color={level === 'rest' ? '#7DD3FC' : '#F0592F'} label={levelName(level)} />;
  }
  const count = playing ? lead || tick?.countIn : 0;
  const started = !!tick || clock !== null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
      <div role="dialog" aria-modal="true" aria-labelledby="exercise-title" data-testid="exercise-view" className="modal-panel rounded-3xl max-w-sm w-full max-h-[92vh] overflow-y-auto p-5 shadow-2xl text-white space-y-4">
        {header}
        <div className="flex items-center gap-2">
          <button type="button" onClick={onBack} className="icon-btn btn-3d text-gray-300 hover:text-white cursor-pointer" aria-label={L('Volver', 'Back')} title={L('Volver', 'Back')}>
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h3 id="exercise-title" className="flex-1 font-serif font-bold text-lg">{text.name}</h3>
          <button type="button" onClick={onClose} className="icon-btn btn-3d text-gray-400 hover:text-white cursor-pointer" aria-label={L('Cerrar', 'Close')} title={L('Cerrar', 'Close')}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-[13px] text-gray-300 leading-relaxed">{text.how}</p>

        <div className="inset-field rounded-2xl p-3.5 space-y-3 relative">
          <p className="text-center text-[12px] text-gray-400" data-testid="exercise-status">
            {finished ? L('¡Sesión completa! 10 repeticiones', 'Session complete! 10 reps') : status}
          </p>
          {visual}
          {!!count && (
            <div className="absolute inset-0 !m-0 rounded-2xl bg-black/80 flex items-center justify-center text-7xl font-bold" data-testid="exercise-countin">{count}</div>
          )}
        </div>

        {info && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-gray-300">{L('Velocidad', 'Speed')}</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => changeBpm(-info.step)} disabled={bpm <= info.min} aria-label={L('Bajar velocidad', 'Slower')} className="w-9 h-9 rounded-full btn-3d flex items-center justify-center disabled:opacity-35 cursor-pointer">
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-20 text-center font-bold tabular-nums" data-testid="exercise-bpm">{bpm} BPM</span>
            <button type="button" onClick={() => changeBpm(info.step)} disabled={bpm >= info.max} aria-label={L('Subir velocidad', 'Faster')} className="w-9 h-9 rounded-full btn-3d flex items-center justify-center disabled:opacity-35 cursor-pointer">
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
        )}

        {id === 'subdivisiones' && (
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <span className="text-[13px] text-gray-300">{L('Escuchar los golpes', 'Hear the strokes')}</span>
          <input type="checkbox" checked={guide} onChange={changeGuide} className="w-5 h-5 accent-[#E84A27]" />
        </label>
        )}

        <button type="button" onClick={toggle} className="w-full py-3 rounded-2xl btn-primary text-white font-bold flex items-center justify-center gap-2 cursor-pointer">
          {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
          {playing ? L('Pausar', 'Pause') : started ? L('Seguir', 'Resume') : L('Empezar', 'Start')}
        </button>
        {!playing && started && (
          <button type="button" onClick={restart} className="w-full text-[13px] text-gray-300 underline cursor-pointer">{L('Volver a empezar', 'Start over')}</button>
        )}
      </div>
    </div>
  );
};
