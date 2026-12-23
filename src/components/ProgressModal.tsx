import React from 'react';
import { X } from 'lucide-react';
import { useLang } from '../i18n';
import { PracticeStreak } from './PracticeStreak';
import type { PracticeStats } from '../services/practice';
import type { Progress } from '../services/progress';
import { PALMAS_METHOD, rhythmPaloShort } from '../data/rhythms';

/** «Mi progreso»: racha, comparación con la semana anterior y minutos y velocidad máxima de cada ritmo */
export const ProgressModal: React.FC<{
  stats: PracticeStats;
  progress: Progress;
  onClose: () => void;
  children?: React.ReactNode;
}> = ({ stats, progress, onClose, children }) => {
  const { L } = useLang();
  const rows = PALMAS_METHOD.filter((r) => progress[r.id])
    .map((r) => ({ id: r.id, numeral: r.roman, name: rhythmPaloShort(r), ...progress[r.id] }))
    .sort((a, b) => b.s - a.s);
  const top = rows[0]?.s || 1;
  const time = (s: number) => {
    const m = Math.floor(s / 60);
    if (m < 1) return '<1 min';
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  };
  const diff = stats.weekMinutes - stats.prevWeekMinutes;
  const compare =
    stats.weekMinutes === 0 && stats.prevWeekMinutes === 0
      ? L('Todavía no practicaste estos días', 'No practice in these days yet')
      : diff > 0
        ? L(`${diff} min más que los 7 días anteriores`, `${diff} min more than the previous 7 days`)
        : diff < 0
          ? L(`${-diff} min menos que los 7 días anteriores`, `${-diff} min less than the previous 7 days`)
          : L('Igual que los 7 días anteriores', 'Same as the previous 7 days');

  return (
    <div className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-black/75 backdrop-blur-sm animate-fadeIn" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="progress-title"
        data-testid="progress-modal"
        className="modal-panel rounded-3xl w-full max-w-md max-h-[88vh] overflow-y-auto p-5 text-white space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 id="progress-title" className="font-serif font-bold text-lg">{L('Mi progreso', 'My progress')}</h3>
          <button type="button" onClick={onClose} className="icon-btn btn-3d text-gray-400 hover:text-white cursor-pointer" title={L('Cerrar', 'Close')} aria-label={L('Cerrar', 'Close')}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <PracticeStreak stats={stats} />

        <div className="px-1" data-testid="week-compare">
          <p className="text-[12px] text-gray-400">{L('Últimos 7 días', 'Last 7 days')}</p>
          <p className="text-2xl font-bold tabular-nums leading-tight">{stats.weekMinutes} min</p>
          <p className="text-[13px] text-gray-300">{compare}</p>
        </div>

        <div className="px-1 space-y-3 border-t border-white/[0.08] pt-4">
          <p className="text-[12px] text-gray-400">{L('Por ritmo', 'By rhythm')}</p>
          {rows.length === 0 ? (
            <p className="text-[13px] text-gray-300 leading-relaxed">
              {L('Dale a Play y aquí verás cuánto practicas cada ritmo y a qué velocidad llegas.', 'Press Play and you will see here how much you practise each rhythm and how fast you get.')}
            </p>
          ) : (
            <>
              <ul className="space-y-3">
                {rows.map((r) => (
                  <li key={r.id} data-testid={`progress-${r.id}`} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[13.5px] font-semibold min-w-0 truncate">
                        <span className="font-serif text-gray-400 inline-block w-7">{r.numeral}</span>
                        {r.name}
                      </span>
                      <span className="text-[13px] text-gray-300 tabular-nums shrink-0">
                        {time(r.s)}
                        {r.b > 0 && <span className="text-gray-400"> · {L('máx.', 'max')} {r.b} BPM</span>}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden" aria-hidden="true">
                      <div className="h-full rounded-full bg-[#E84A27]" style={{ width: `${Math.max(3, (r.s / top) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              <p className="text-[11.5px] text-gray-400 leading-relaxed">
                {L('La velocidad máxima cuenta si la mantienes 1 minuto seguido.', 'Your max speed counts when you hold it for 1 minute in a row.')}
              </p>
            </>
          )}
        </div>
        {children}
      </div>
    </div>
  );
};
