import React, { useEffect, useMemo, useState } from 'react';
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut, type Auth, type User } from 'firebase/auth';
import { collection, connectFirestoreEmulator, getDocsFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import { firebaseConfig } from '../services/firebase';
import { canWrite, emailsIn, peopleFrom, type LeadRow } from '../services/panel';
import { useLang } from '../i18n';
import { HispanaLogo } from './HispanaLogo';

const BUYERS_KEY = 'hispanapp_panel_buyers';
const EMULATOR = import.meta.env.VITE_FIREBASE_EMULATOR;

// Sesión aparte de la cuenta de alumno: entrar o salir del panel no toca la app. Se crea al abrir el panel (la app se
// compila en un solo archivo y lo que esté suelto aquí se ejecutaría para todos los alumnos).
let auth: Auth;
let db: Firestore;
function connect() {
  if (auth) return;
  const panelApp = initializeApp(firebaseConfig, 'panel');
  auth = getAuth(panelApp);
  db = getFirestore(panelApp);
  if (EMULATOR) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');

async function loadLeads(): Promise<LeadRow[]> {
  const snap = await getDocsFromServer(collection(db, 'leads'));
  return snap.docs.map((d) => {
    const x = d.data();
    return {
      name: text(x.name),
      email: text(x.email),
      source: text(x.source),
      consentVersion: text(x.consentVersion),
      marketingOptIn: x.marketingOptIn === true,
      at: typeof x.timestamp?.toMillis === 'function' ? x.timestamp.toMillis() : Date.parse(text(x.createdAt)) || 0,
    };
  });
}

/** Panel privado: registros, quién no compró y la lista de emails a los que se puede escribir */
export const Panel: React.FC = () => {
  connect();
  const { L } = useLang();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [rows, setRows] = useState<LeadRow[] | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [buyersText, setBuyersText] = useState(() => {
    try {
      return localStorage.getItem(BUYERS_KEY) || '';
    } catch {
      return '';
    }
  });

  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    setRows(null);
    if (!user) return;
    let live = true;
    setError('');
    loadLeads()
      .then((r) => live && setRows(r))
      .catch((err: { code?: string }) => {
        if (!live) return;
        setError(
          err?.code === 'permission-denied'
            ? L('Esta cuenta no tiene permiso, o faltan publicar las reglas en Firebase.', 'This account has no permission, or the rules are not published in Firebase yet.')
            : L('No se pudieron cargar los registros. Revisa la conexión y vuelve a abrir el panel.', 'Could not load the sign-ups. Check your connection and open the panel again.')
        );
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const buyers = useMemo(() => emailsIn(buyersText), [buyersText]);
  const people = useMemo(() => peopleFrom(rows || [], buyers), [rows, buyers]);
  const list = useMemo(() => canWrite(people), [people]);
  const boughtCount = people.filter((p) => p.bought).length;

  const signIn = async () => {
    setError('');
    try {
      if (EMULATOR) {
        const email = new URLSearchParams(location.search).get('panel') || '';
        await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true })));
        return;
      }
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      if (/popup-closed|cancelled-popup/.test((err as { code?: string })?.code || '')) return;
      setError(L('No se pudo entrar con Google. Vuelve a intentarlo.', 'Could not sign in with Google. Please try again.'));
    }
  };

  const saveBuyers = (value: string) => {
    setBuyersText(value);
    try {
      localStorage.setItem(BUYERS_KEY, value);
    } catch {
      // Ignorar
    }
  };

  const copy = async (what: 'list' | 'emails') => {
    const value = list.map((p) => (what === 'emails' ? p.email : `${p.name}; ${p.email}`)).join('\n');
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
      setTimeout(() => setCopied(''), 2500);
    } catch {
      setError(L('No se pudo copiar. Mantén pulsada la lista de abajo y elige «Copiar».', 'Could not copy. Press and hold the list below and choose “Copy”.'));
    }
  };

  const stat = (label: string, value: number, id: string) => (
    <div className="glass-card rounded-2xl p-4">
      <div data-testid={id} className="text-3xl font-bold tabular-nums">{value}</div>
      <div className="text-[13px] text-gray-300 leading-snug mt-1">{label}</div>
    </div>
  );

  return (
    <div className="min-h-screen app-backdrop text-white">
      <main className="max-w-xl mx-auto px-4 pt-[calc(1.5rem+env(safe-area-inset-top,0px))] pb-12 space-y-5">
        <div className="flex items-center gap-3">
          <HispanaLogo size="md" />
          <h1 className="font-serif text-xl font-bold">{L('Panel privado', 'Private panel')}</h1>
          {user && (
            <button type="button" onClick={() => signOut(auth)} className="ml-auto py-2 px-3 text-sm text-gray-300 hover:text-white cursor-pointer">{L('Salir', 'Log out')}</button>
          )}
        </div>

        {error && <p role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-400/30 text-rose-200 text-sm">{error}</p>}
        {user === null && (
          <button type="button" onClick={signIn} className="w-full py-3 rounded-xl btn-primary text-sm font-bold cursor-pointer">{L('Entrar con Google', 'Sign in with Google')}</button>
        )}
        {(user === undefined || (user && !rows && !error)) && <p role="status" className="text-sm text-gray-300">{L('Cargando…', 'Loading…')}</p>}

        {user && rows && (
          <>
            <div className="grid grid-cols-2 gap-3">
              {stat(L('personas registradas', 'people signed up'), people.length, 'total')}
              {stat(L('de ellas compraron', 'of them bought'), boughtCount, 'bought')}
              {stat(L('no compraron', 'did not buy'), people.length - boughtCount, 'not-bought')}
              {stat(L('no compraron y aceptan novedades', 'did not buy and accept news'), list.length, 'can-write')}
            </div>

            <section className="space-y-2">
              <label htmlFor="buyers" className="block text-sm font-semibold">{L('Emails de compradores', 'Buyer emails')} ({buyers.length})</label>
              <p className="text-[13px] text-gray-400">{L('Pégalos aquí para quitarlos de la lista. Se guardan solo en este dispositivo.', 'Paste them here to take them off the list. They are saved on this device only.')}</p>
              <textarea id="buyers" value={buyersText} onChange={(e) => saveBuyers(e.target.value)} rows={3} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="w-full inset-field rounded-xl px-3 py-2.5 text-base text-white outline-none focus:border-[#E84A27]" />
            </section>

            <section className="space-y-2">
              <h2 className="text-sm font-semibold">{L('A quién puedes escribir', 'Who you can write to')} ({list.length})</h2>
              {buyers.length === 0 && <p className="text-[13px] text-amber-200">{L('Todavía incluye a los compradores: pega sus emails arriba.', 'It still includes buyers: paste their emails above.')}</p>}
              <button type="button" disabled={!list.length} onClick={() => copy('list')} className="w-full py-3 rounded-xl btn-primary disabled:opacity-40 text-sm font-bold cursor-pointer">
                {copied === 'list' ? L('Copiado', 'Copied') : L('Copiar nombres y emails', 'Copy names and emails')}
              </button>
              <button type="button" disabled={!list.length} onClick={() => copy('emails')} className="w-full py-3 rounded-xl btn-3d disabled:opacity-40 text-sm cursor-pointer">
                {copied === 'emails' ? L('Copiado', 'Copied') : L('Copiar solo los emails', 'Copy emails only')}
              </button>
              <ul data-testid="list" className="divide-y divide-white/[0.08] select-text">
                {list.map((p) => (
                  <li key={p.email} className="py-2.5 text-sm">
                    <span className="block break-words">{p.name}</span>
                    <span className="block text-gray-400 break-all">{p.email}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
};
