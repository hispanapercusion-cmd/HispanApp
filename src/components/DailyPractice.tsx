import React from 'react';
import { Check, Play, SkipForward, X } from 'lucide-react';
import { useLang } from '../i18n';
import { PALMAS_METHOD, rhythmPaloShort } from '../data/rhythms';
import type { DailyPlan, Feeling } from '../services/daily';
import { exerciseTexts } from './ExerciseView';

const palo = (p: DailyPlan) => rhythmPaloShort(PALMAS_METHOD[p.rhythmIndex]);
const clock = (s: number) => `${Math.floor(Math.ceil(s) / 60)}:${String(Math.ceil(s) % 60).padStart(2, '0')}`;

/** Tarjeta de la pantalla principal: la práctica preparada para hoy, con un solo botón */
export const DailyCard: React.FC<{ plan: DailyPlan; done: boolean; onStart: () => void }> = ({ plan, done, onStart }) => {
  const { L } = useLang();
  if (done) {
    return (
      <p className="flex items-center justify-center gap-1.5 text-[12.5px] text-gray-300" data-testid="daily-finished">
        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
        {L(`Práctica de hoy hecha. La próxima: ${palo(plan)}`, `Today's practice done. Next: ${palo(plan)}`)}
      </p>
    );
  }
  const minutes = Math.max(1, Math.round((plan.left + plan.steps.slice(plan.step + 1).reduce((a, s) => a + s.seconds, 0)) / 60));
  return (
    <section className="glass-card rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3" data-testid="daily-card">
      <div className="min-w-0">
        <h2 className="text-[14px] font-semibold text-white leading-tight">{L('Tu práctica de hoy', "Today's practice")}</h2>
        <p className="text-[12.5px] text-gray-300 leading-snug truncate">
          {palo(plan)} · {plan.started ? L(`quedan ${minutes} min`, `${minutes} min left`) : `${minutes} min`}
        </p>
      </div>
      <button type="button" onClick={onStart} className="shrink-0 px-4 py-2 rounded-full btn-primary text-white text-[13px] font-bold flex items-center gap-1.5 cursor-pointer">
        <Play className="w-3.5 h-3.5 fill-white" />
        {plan.started ? L('Seguir', 'Resume') : L('Empezar', 'Start')}
      </button>
    </section>
  );
};

/** Barra mientras dura la práctica: en qué paso va y cuánto queda */
export const DailyBar: React.FC<{ plan: DailyPlan; paused: boolean; onSkip: () => void; onLeave?: () => void }> = ({ plan, paused, onSkip, onLeave }) => {
  const { L } = useLang();
  const step = plan.steps[plan.step];
  const last = plan.step === plan.steps.length - 1;
  const name = [L('Calentar', 'Warm up'), palo(plan), L('Un poco más rápido', 'A little faster')][plan.step];
  const detail = step.exercise ? exerciseTexts(step.exercise, L).name : `${step.bpm} BPM`;
  return (
    <section className={`${onLeave ? 'glass-card' : 'sub-card'} rounded-2xl px-3.5 py-2.5 space-y-2`} data-testid="daily-bar" data-step={plan.step + 1}>
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0" aria-live="polite">
          <p className="text-[14px] font-semibold text-white leading-tight truncate">{name}</p>
          <p className="text-[12.5px] text-gray-300 leading-snug">
            {L(`Paso ${plan.step + 1} de ${plan.steps.length}`, `Step ${plan.step + 1} of ${plan.steps.length}`)} · {detail}
            {paused && onLeave && ` · ${L('en pausa', 'paused')}`}
          </p>
        </div>
        <span className="text-xl font-bold tabular-nums text-white" data-testid="daily-left">{clock(plan.left)}</span>
        {!last && (
          <button type="button" onClick={onSkip} className="icon-btn btn-3d text-gray-300 hover:text-white cursor-pointer" aria-label={L('Pasar al siguiente paso', 'Skip to the next step')} title={L('Pasar al siguiente paso', 'Skip to the next step')}>
            <SkipForward className="w-4 h-4" />
          </button>
        )}
        {onLeave && (
          <button type="button" onClick={onLeave} className="icon-btn btn-3d text-gray-300 hover:text-white cursor-pointer" aria-label={L('Dejarla para después', 'Leave it for later')} title={L('Dejarla para después', 'Leave it for later')}>
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {plan.steps.map((s, i) => (
          <span key={i} className="h-1.5 rounded-full bg-white/[0.1] overflow-hidden" style={{ flex: s.seconds }}>
            <span className="block h-full rounded-full bg-[#E84A27]" style={{ width: `${i < plan.step ? 100 : i > plan.step ? 0 : (1 - plan.left / s.seconds) * 100}%` }} />
          </span>
        ))}
      </div>
    </section>
  );
};

/** Final de la práctica: «¿Cómo te fue?» ajusta la velocidad de la próxima vez */
export const DailyDone: React.FC<{ plan: DailyPlan; streak: number; onClose: (feeling?: Feeling) => void }> = ({ plan, streak, onClose }) => {
  const { L } = useLang();
  const options: [Feeling, string][] = [
    ['easy', L('Fácil', 'Easy')],
    ['good', L('Bien', 'Good')],
    ['hard', L('Difícil', 'Hard')],
  ];
  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-black/75 backdrop-blur-sm animate-fadeIn">
      <div role="dialog" aria-modal="true" aria-labelledby="daily-done-title" data-testid="daily-done" className="modal-panel rounded-3xl max-w-sm w-full p-6 text-white text-center space-y-5">
        <div className="space-y-1.5">
          <h3 id="daily-done-title" className="font-serif font-bold text-2xl leading-tight">{L('¡Práctica hecha!', 'Practice done!')}</h3>
          <p className="text-sm text-gray-300">
            {palo(plan)}
            {streak > 0 && ` · 🔥 ${streak === 1 ? L('1 día de racha', '1-day streak') : L(`${streak} días de racha`, `${streak}-day streak`)}`}
          </p>
        </div>
        <div className="space-y-2.5">
          <p className="text-[15px] font-semibold">{L(`¿Cómo te fue a ${plan.steps[plan.steps.length - 1].bpm} BPM?`, `How did ${plan.steps[plan.steps.length - 1].bpm} BPM feel?`)}</p>
          <div className="grid grid-cols-3 gap-2">
            {options.map(([id, label]) => (
              <button key={id} type="button" onClick={() => onClose(id)} className="py-3 rounded-xl btn-3d text-sm font-semibold text-white cursor-pointer">{label}</button>
            ))}
          </div>
          <p className="text-[12.5px] text-gray-400">{L('Así ajustamos la velocidad de la próxima vez.', 'We use this to set your speed next time.')}</p>
        </div>
        <button type="button" onClick={() => onClose()} className="w-full py-1 text-sm text-gray-300 hover:text-white cursor-pointer">{L('Cerrar', 'Close')}</button>
      </div>
    </div>
  );
};
