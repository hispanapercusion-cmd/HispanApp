/**
 * Panel privado de Jordan (?panel): junta los registros de la colección «leads» por persona.
 * Los registros solo los puede leer su cuenta de Google (ver firestore.rules); sin esas reglas el panel no muestra nada.
 */
export interface LeadRow {
  name: string;
  email: string;
  source: string;
  consentVersion: string;
  marketingOptIn: boolean;
  /** Milisegundos (hora del servidor o, si falta, la del dispositivo) */
  at: number;
}

export interface Person {
  name: string;
  email: string;
  /** Aceptó recibir novedades y no lo retiró después */
  news: boolean;
  bought: boolean;
}

const EMAIL = /[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
export const cleanEmail = (v: string) => v.trim().toLowerCase();
/** Emails escritos en un texto cualquiera (lista pegada, con nombres, comas o saltos de línea) */
export const emailsIn = (text: string): string[] => [...new Set((text.match(EMAIL) || []).map(cleanEmail))];

const isTestEmail = (email: string) => /@(example|test)\.(com|org|net)$/.test(email);

/** Una fila por email. Manda la última vez que eligió sobre las novedades: editar el perfil no cambia lo que aceptó. */
export function peopleFrom(rows: LeadRow[], buyers: Iterable<string>): Person[] {
  const bought = new Set([...buyers].map(cleanEmail));
  const people = new Map<string, Person>();
  for (const r of [...rows].sort((a, b) => a.at - b.at)) {
    const email = cleanEmail(r.email);
    if (emailsIn(email)[0] !== email || isTestEmail(email)) continue;
    const p = people.get(email) || { name: '', email, news: false, bought: bought.has(email) };
    const name = r.name.replace(/\s+/g, ' ').trim();
    if (name) p.name = name;
    if (r.consentVersion) p.news = r.marketingOptIn;
    people.set(email, p);
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'es') || a.email.localeCompare(b.email));
}

/** A quién se le puede escribir con ofertas */
export const canWrite = (people: Person[]) => people.filter((p) => p.news && !p.bought);
