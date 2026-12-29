import type { ReactNode } from 'react';
import { useLang } from '../i18n';
import { MIX_MIN, type Mix, type MixLayer } from '../services/mix';
import { CajonIcon } from './CajonIcon';

interface Props {
  mix: Mix;
  /** Capas que están sonando: solo se muestra el volumen de esas */
  active: Record<MixLayer, boolean>;
  onChange: (layer: MixLayer, value: number) => void;
}

// Volumen de cada capa (palmas, cajón, metrónomo, voz), dentro de «Ajustes de sonido»
export function VolumeMixer({ mix, active, onChange }: Props) {
  const { L } = useLang();
  const rows: { layer: MixLayer; icon: ReactNode; name: string }[] = [
    { layer: 'palmas', icon: '👏', name: L('Palmas', 'Claps') },
    { layer: 'cajon', icon: <CajonIcon />, name: L('Cajón', 'Cajón') },
    { layer: 'metronome', icon: '⏱️', name: L('Metrónomo', 'Metronome') },
    { layer: 'voice', icon: '🗣️', name: L('Voz', 'Voice') },
  ];
  return (
    <div className="pt-3 sm:max-w-md" data-testid="volume-mixer">
      <span className="block text-[13px] font-sans font-medium text-gray-300">{L('Volumen', 'Volume')}</span>
      {rows
        .filter((r) => active[r.layer])
        .map(({ layer, icon, name }) => (
          <label key={layer} className="flex items-center gap-3 text-[13px] font-sans text-gray-300">
            <span className="w-28 shrink-0 whitespace-nowrap">
              <span aria-hidden="true">{icon}</span> {name}
            </span>
            <input
              type="range"
              min={MIX_MIN}
              max={100}
              step={5}
              value={mix[layer]}
              onChange={(e) => onChange(layer, Number(e.target.value))}
              aria-label={L(`Volumen: ${name}`, `Volume: ${name}`)}
              className="flex-1 min-w-0 h-10 accent-[#E84A27] cursor-pointer"
            />
            <span className="w-11 shrink-0 text-right tabular-nums text-gray-400">{mix[layer]}%</span>
          </label>
        ))}
    </div>
  );
}
