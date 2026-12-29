// Origen de la llegada (anuncios, bio, ManyChat…): se lee de las etiquetas utm_ de la dirección la primera vez
// que alguien entra y se guarda en el dispositivo. Así cada registro en Firebase (`leads.source`) dice de dónde
// vino la persona, por ejemplo «onboarding_splash|meta/paid/app-gratis». Sirve para saber qué anuncio o red trae
// registros. Se guarda la primera llegada y no se pisa con las siguientes.

const ARRIVAL_KEY = 'hispanapp_arrival';
// El campo `source` de los leads admite como mucho 60 caracteres (firestore.rules)
const MAX_SOURCE = 60;

const clean = (v: string | null): string => (v || '').trim().replace(/[^\w.\-+ ]/g, '').slice(0, 30);

/** Lee las etiquetas utm_ de la dirección y guarda la primera llegada */
export function captureArrival(search: string = typeof location !== 'undefined' ? location.search : ''): void {
  try {
    if (localStorage.getItem(ARRIVAL_KEY)) return;
    const p = new URLSearchParams(search);
    const src = clean(p.get('utm_source'));
    if (!src) return;
    const parts = [src, clean(p.get('utm_medium')), clean(p.get('utm_campaign'))];
    while (parts.length > 1 && !parts[parts.length - 1]) parts.pop();
    localStorage.setItem(ARRIVAL_KEY, parts.join('/'));
  } catch {
    // Almacenamiento bloqueado: se ignora
  }
}

/** La llegada guardada, o '' si no hay */
export function getArrival(): string {
  try {
    return localStorage.getItem(ARRIVAL_KEY) || '';
  } catch {
    return '';
  }
}

/** Suma el origen de la llegada al `source` de un registro, sin pasar del máximo que aceptan las reglas */
export function withArrival(source: string, arrival: string = getArrival()): string {
  if (!arrival) return source.slice(0, MAX_SOURCE);
  return `${source}|${arrival}`.slice(0, MAX_SOURCE);
}
