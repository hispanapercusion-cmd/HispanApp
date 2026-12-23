import React from 'react';
import { proCheckoutUrl } from '../config';
import { track } from '../services/analytics';
import { useLang } from '../i18n';
import { HispanaLogo } from './HispanaLogo';

/** Aviso único del descuento de diciembre para quien no tiene PRO (deja de salir solo cuando termina la campaña) */
export const PromoNotice: React.FC<{ onDismiss: () => void; onHaveIt: () => void }> = ({ onDismiss, onHaveIt }) => {
  const { L } = useLang();
  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-black/75 backdrop-blur-sm animate-fadeIn" onClick={onDismiss}>
      <div role="dialog" aria-modal="true" aria-labelledby="promo-notice-title" data-testid="promo-notice" onClick={(e) => e.stopPropagation()} className="modal-panel rounded-3xl max-w-sm w-full max-h-[92vh] overflow-y-auto p-6 text-white text-center space-y-4">
        <div className="flex justify-center"><HispanaLogo size="md" /></div>
        <div className="space-y-2">
          <p className="text-sm text-gray-300">{L('Hasta el 31 de diciembre', 'Until December 31')}</p>
          <h3 id="promo-notice-title" className="font-serif font-bold text-2xl leading-tight">
            {L('PRO a 14,99 USD', 'PRO for US$14.99')}
          </h3>
          <p className="text-sm text-gray-400">{L('Precio normal: 24,99 USD', 'Regular price: US$24.99')}</p>
          <p className="text-sm text-gray-300 leading-relaxed">
            {L('Los 8 ritmos, los videos y los ejercicios nuevos. Pagas una sola vez.', 'All 8 rhythms, the videos (in Spanish) and the new exercises. You pay only once.')}
          </p>
        </div>
        <div className="space-y-1">
          <a
            href={proCheckoutUrl()}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              track('click_checkout', { from: 'promo' });
              onDismiss();
            }}
            className="block w-full py-3 rounded-xl btn-primary text-sm font-bold cursor-pointer"
          >
            {L('Conseguir PRO', 'Get PRO')}
          </a>
          <button type="button" onClick={onDismiss} className="w-full py-3 text-sm text-gray-300 hover:text-white cursor-pointer">{L('Ahora no', 'Not now')}</button>
          <button type="button" onClick={onHaveIt} className="w-full py-2 text-xs text-gray-400 hover:text-white underline underline-offset-2 cursor-pointer">{L('Ya lo compré: activar mi PRO', 'I already bought it: activate my PRO')}</button>
        </div>
      </div>
    </div>
  );
};
