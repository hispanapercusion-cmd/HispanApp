import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, Minus, Pause, Play, Plus, X } from 'lucide-react';
import { useLang } from '../i18n';
import type { FlamencoAudioEngine } from '../audio/engine';
import { ExercisePlayer, type ExerciseTick } from '../audio/exercisePlayer';
import {
  EXERCISES, FLAM_BEATS, LEVEL_PLUS, otherHand, RESISTANCE_BLOCKS, SUBDIVISION_PATH, SUBDIVISION_REPS, TWELVE, handAt,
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
      short: L('Una mano y flams sobre el compás de 12.', 'One hand and flams over the 12-beat compás.'),
      how: L('Una sola mano en todos los tiempos y flams acentuados en 12, 3, 6, 8 y 10. En cada flam se tienen que oír los dos golpes, no uno solo.', 'One hand plays every beat, with accented flams on 12, 3, 6, 8 and 10. In each flam you should hear two strokes, not one.'),
    },
    resistencia: {
      name: L('Resistencia', 'Endurance'),
      short: L('1 minuto sin parar y 30 segundos de descanso.', '1 minute non-stop and 30 seconds of rest.'),
      how: L('Golpes sencillos alternando las manos, 4 por tiempo. La velocidad cambia cada 15 segundos. Hombros y muñecas sueltos.', 'Single strokes, alternating hands, 4 per beat. The speed changes every 15 seconds. Keep shoulders and wrists loose.'),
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

/** Un ejercicio del entrenador: explicación, guía en pantalla y Play */
export const ExerciseView: React.FC<{
  id: ExerciseId;
  engine: FlamencoAudioEngine;
  onBack: () => void;
  onClose: () => void;
  onStart: () => void;
  onPractice: (seconds: number, done: boolean) => void;
}> = ({ id, engine, onBack, onClose, onStart, onPractice }) => {
  const { L } = useLang();
  const info = EXERCISES.find((e) => e.id === id)!;
  const text = exerciseTexts(id, L);
  const [bpm, setBpm] = useState(info.bpm);
  const [guide, setGuide] = useState(true);
  const [mainHand, setMainHand] = useState<Hand>('D');
  const [playing, setPlaying] = useState(false);
  const [tick, setTick] = useState<ExerciseTick | null>(null);
  const [finished, setFinished] = useState(false);
  const player = useRef<ExercisePlayer | null>(null);

  const stop = useCallback(() => {
    player.current?.pause();
    setPlaying(false);
  }, []);

  const toggle = () => {
    if (playing) return stop();
    enableKeepAwake(); // dentro del toque
    onStart();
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
  };

  const changeBpm = (d: number) => {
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

  const s = tick?.section;
  const letter = (h: Hand) => (h === 'D' ? L('D', 'R') : L('I', 'L'));
  const levelName = (l: Level) => ({ low: L('Bajo', 'Low'), mid: L('Medio', 'Medium'), high: L('Alto', 'High') })[l];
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
        <div className="grid grid-cols-6 gap-1.5" data-testid="exercise-now">
          {TWELVE.map((n, i) => {
            const flam = FLAM_BEATS.includes(n);
            const on = !!s && tick!.beat === i;
            return (
              <div key={n} className={`rounded-xl py-2 text-center ${on ? 'btn-primary text-white' : flam ? 'sub-card text-white' : 'text-gray-400'}`}>
                <span className="block text-lg font-bold leading-tight">{n}</span>
                <span className="block text-[13px] font-semibold leading-tight">
                  {flam && <small className="text-[10px] align-super mr-px">{letter(otherHand(mainHand))}</small>}
                  {letter(mainHand)}
                </span>
              </div>
            );
          })}
        </div>
        <p className="text-center text-[12px] text-gray-400">{L('Letra pequeña + grande = flam', 'Small + big letter = flam')}</p>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-gray-300">{L('Mano principal', 'Main hand')}</span>
          <div className="flex gap-1.5">
            {(['D', 'I'] as Hand[]).map((h) => (
              <button key={h} type="button" onClick={() => setMainHand(h)} aria-pressed={mainHand === h} className={`px-3.5 py-1.5 text-[13px] cursor-pointer ${chip(mainHand === h)}`}>
                {h === 'D' ? L('Derecha', 'Right') : L('Izquierda', 'Left')}
              </button>
            ))}
          </div>
        </div>
      </>
    );
  } else {
    const rest = !!s && s.perBeat === 0;
    const level = RESISTANCE_BLOCKS[rest ? 0 : (s?.part ?? 0)];
    status = L(`Serie ${(s?.round ?? 0) + 1}`, `Set ${(s?.round ?? 0) + 1}`);
    visual = (
      <>
        <div className="text-center" data-testid="exercise-now">
          <p className="text-xl font-bold">{rest ? L('Descanso', 'Rest') : levelName(level)}</p>
          <p className="text-6xl font-bold tabular-nums leading-tight">{tick?.left ?? 15}</p>
          <p className="text-[13px] text-gray-400">
            {rest ? L('Suelta las manos', 'Shake out your hands') : `${s?.bpm ?? bpm + LEVEL_PLUS[level]} BPM · ${letter(s ? handAt(s, tick!.beat, tick!.hit) : 'D')}`}
          </p>
        </div>
        <div className="grid grid-cols-5 gap-1" aria-hidden="true">
          {[...RESISTANCE_BLOCKS.map(levelName), L('Pausa', 'Rest')].map((name, i) => (
            <span key={i} className={`py-1 text-[11.5px] ${chip(!!s && s.part === i)}`}>{name}</span>
          ))}
        </div>
      </>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
      <div role="dialog" aria-modal="true" aria-labelledby="exercise-title" data-testid="exercise-view" className="modal-panel rounded-3xl max-w-sm w-full max-h-[92vh] overflow-y-auto p-5 shadow-2xl text-white space-y-4">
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
          {tick?.countIn && playing && (
            <div className="absolute inset-0 !m-0 rounded-2xl bg-black/80 flex items-center justify-center text-7xl font-bold" data-testid="exercise-countin">{tick.countIn}</div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-gray-300">{id === 'resistencia' ? L('Velocidad baja', 'Low speed') : L('Velocidad', 'Speed')}</span>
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

        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <span className="text-[13px] text-gray-300">{L('Escuchar los golpes', 'Hear the strokes')}</span>
          <input type="checkbox" checked={guide} onChange={changeGuide} className="w-5 h-5 accent-[#E84A27]" />
        </label>

        <button type="button" onClick={toggle} className="w-full py-3 rounded-2xl btn-primary text-white font-bold flex items-center justify-center gap-2 cursor-pointer">
          {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
          {playing ? L('Pausar', 'Pause') : tick ? L('Seguir', 'Resume') : L('Empezar', 'Start')}
        </button>
        {!playing && tick && (
          <button type="button" onClick={restart} className="w-full text-[13px] text-gray-300 underline cursor-pointer">{L('Volver a empezar', 'Start over')}</button>
        )}
      </div>
    </div>
  );
};
