/**
 * Cuenta de alumno (opcional): entrar con Google o con email y contraseña (Firebase Authentication).
 * Guarda en Firestore (alumnos/{uid}) el perfil, los días de práctica y la clave PRO, para no perderlos al cambiar de
 * dispositivo. La app funciona igual sin cuenta y sin conexión: lo local manda y se sincroniza cuando se puede.
 */
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, signInWithPopup, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signOut, deleteUser,
  reauthenticateWithPopup, reauthenticateWithCredential, EmailAuthProvider, GoogleAuthProvider,
  type Auth, type User,
} from 'firebase/auth';
import { connectFirestoreEmulator, deleteDoc, doc, getDocFromServer, setDoc } from 'firebase/firestore';
import { app, db } from './firebase';
import { applyTestPro, isTestSite } from './testSite';
import { L, getLang } from '../i18n';
import { clearPractice, mergeOwnDays, setOtherDays, type Days } from './practice';
import { clearDaily } from './daily';
import { clearProgress, mergeOwnProgress, setOtherProgress } from './progress';
import type { UserFlamencoLevel, UserFlamencoRole, UserProfile } from '../types';

// Publicadas con el OK de Jordan (22/12/2026). En false, las cuentas solo se ven en la versión de prueba.
const ACCOUNTS_LIVE = true;
export const ACCOUNTS_ENABLED: boolean = ACCOUNTS_LIVE || isTestSite || import.meta.env.DEV;

/** Versión del aviso que se acepta al crear la cuenta. Desde la 2026-12-23 incluye la práctica por ritmo («Mi progreso»): a las
 *  cuentas anteriores se les avisa una vez y, hasta entonces, eso no se sube. */
const ACCOUNT_CONSENT = '2026-12-23';

// La versión de prueba usa su propia colección para no mezclar datos con los alumnos reales
const COLLECTION = isTestSite || import.meta.env.DEV ? 'alumnos_prueba' : 'alumnos';
const UID_KEY = 'hispanapp_account_uid';
const DEVICE_KEY = 'hispanapp_device';
const PRO_FROM_KEY = 'hispanapp_pro_from';
/** uid de la cuenta que ya conoce el aviso de «Mi progreso» */
const PROGRESS_OK_KEY = 'hispanapp_progress_ok';
const TIMEOUT_MS = 12000;

export interface AccountState {
  status: 'out' | 'loading' | 'in';
  email: string;
  name: string;
  isGoogle: boolean;
  syncing: boolean;
  /** Hora del último guardado correcto */
  lastSync: number | null;
  syncError: 'offline' | 'other' | null;
  /** Cuenta creada antes de «Mi progreso»: hay que avisar de que la práctica por ritmo se guarda en ella */
  progressNotice: boolean;
}

const store = {
  get: (k: string): string | null => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      // Ignorar
    }
  },
  del: (k: string) => {
    try {
      localStorage.removeItem(k);
    } catch {
      // Ignorar
    }
  },
};

const OUT: AccountState = { status: 'out', email: '', name: '', isGoogle: false, syncing: false, lastSync: null, syncError: null, progressNotice: false };
let state: AccountState = ACCOUNTS_ENABLED && store.get(UID_KEY) ? { ...OUT, status: 'loading' } : OUT;
const listeners = new Set<() => void>();
const patchState = (p: Partial<AccountState>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};
export const getAccountState = () => state;
export const subscribeAccount = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** Lo que la app hace cuando llegan datos de la cuenta */
interface Handlers {
  onPractice: () => void;
  onProfile: (p: UserProfile) => void;
  /** Activa el PRO con la clave guardada en la cuenta (se comprueba de verdad). Devuelve si quedó activo. */
  onProCode: (code: string) => Promise<boolean>;
}
let handlers: Handlers | null = null;
export const setAccountHandlers = (h: Handlers) => {
  handlers = h;
};

let auth: Auth | null = null;
/** Prepara el acceso. Conviene llamarlo antes de que se toque «Continuar con Google»: así Safari no bloquea la ventana. */
export function ensureAuth(): Auth {
  if (auth) return auth;
  auth = getAuth(app);
  if (import.meta.env.VITE_FIREBASE_EMULATOR) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      store.del(UID_KEY); // salió, o la cuenta se borró desde otro dispositivo
      patchState(OUT);
      return;
    }
    patchState({
      status: 'in',
      email: user.email || '',
      name: user.displayName || '',
      isGoogle: user.providerData.some((p) => p.providerId === 'google.com'),
    });
    void syncNow();
  });
  return auth;
}

/** Al abrir la app: solo carga la sesión si ya se había entrado en este dispositivo */
export function startAccount() {
  if (ACCOUNTS_ENABLED && store.get(UID_KEY)) ensureAuth();
}

function deviceId(): string {
  let id = store.get(DEVICE_KEY);
  if (!id || !/^[a-z0-9]{8,20}$/.test(id)) {
    id = (Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 16);
    store.set(DEVICE_KEY, id);
  }
  return id;
}

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'unavailable' })), TIMEOUT_MS);
    p.then(resolve, reject).finally(() => clearTimeout(t));
  });
}

function localProfile(): UserProfile | null {
  try {
    const p = JSON.parse(store.get('hispanapp_user_profile') || 'null');
    return p && typeof p.name === 'string' && p.name ? p : null;
  } catch {
    return null;
  }
}

interface CloudDoc {
  name?: string;
  contact?: string;
  role?: string;
  level?: string;
  profileUpdatedAt?: string;
  proCode?: string;
  devices?: Record<string, Days>;
  createdAt?: string;
  consentVersion?: string;
  progress?: Record<string, unknown>;
}

async function doSync(user: User) {
  const ref = doc(db, COLLECTION, user.uid);
  const snap = await withTimeout(getDocFromServer(ref));
  const firstTime = store.get(UID_KEY) !== user.uid;
  // La cuenta existía y ya no hay ficha: quizá se borró desde otro dispositivo. No volver a crearla.
  if (!snap.exists() && !firstTime) {
    try {
      await withTimeout(user.reload());
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/user-not-found' || code === 'auth/user-token-expired') {
        store.del(UID_KEY);
        setOtherDays({});
  setOtherProgress([]);
        await signOut(ensureAuth());
        handlers?.onPractice();
        return;
      }
      throw err;
    }
  }
  if (auth?.currentUser?.uid !== user.uid) return;
  const cloud = (snap.data() || {}) as CloudDoc;
  const me = deviceId();

  // 1. Práctica: cada dispositivo guarda SUS segundos por día y el total es la suma. Así nunca se pisan ni se cuentan dos veces.
  const own = mergeOwnDays(cloud.devices?.[me] || {});
  const others: Days = {};
  for (const [id, days] of Object.entries(cloud.devices || {})) {
    if (id === me) continue;
    for (const [day, s] of Object.entries(days || {})) if (typeof s === 'number') others[day] = (others[day] || 0) + s;
  }
  setOtherDays(others);

  // Práctica por ritmo: igual, cada dispositivo guarda la suya. Solo se sube si la cuenta ya conoce el aviso.
  const knowsProgress = !snap.exists() || (cloud.consentVersion || '') >= ACCOUNT_CONSENT || store.get(PROGRESS_OK_KEY) === user.uid;
  const ownProgress = knowsProgress ? mergeOwnProgress(cloud.progress?.[me]) : null;
  if (knowsProgress) setOtherProgress(Object.entries(cloud.progress || {}).filter(([id]) => id !== me).map(([, p]) => p));
  patchState({ progressNotice: !knowsProgress });
  handlers?.onPractice();

  // 2. Perfil: al entrar por primera vez manda el de la cuenta; después, el más reciente
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { email: user.email || '', updatedAt: now, devices: { [me]: own } };
  if (ownProgress) patch.progress = { [me]: ownProgress };
  if (!snap.exists()) patch.createdAt = now;
  if (knowsProgress && (cloud.consentVersion || '') < ACCOUNT_CONSENT) Object.assign(patch, { consentVersion: ACCOUNT_CONSENT, consentAt: now });
  const local = localProfile();
  const cloudWins = !!cloud.name && (!local || firstTime || (cloud.profileUpdatedAt || '') > (local.updatedAt || ''));
  if (cloudWins) {
    handlers?.onProfile({
      name: cloud.name as string,
      contact: cloud.contact || user.email || '',
      role: (cloud.role || undefined) as UserFlamencoRole | undefined,
      level: (cloud.level || undefined) as UserFlamencoLevel | undefined,
      createdAt: cloud.createdAt,
      updatedAt: cloud.profileUpdatedAt || now,
    });
  } else if (local) {
    Object.assign(patch, {
      name: local.name.slice(0, 120),
      contact: (local.contact || '').slice(0, 200),
      role: (local.role || '').slice(0, 60),
      level: (local.level || '').slice(0, 40),
      profileUpdatedAt: local.updatedAt || now,
    });
  }

  // 3. PRO: la clave activada en este dispositivo se guarda en la cuenta, y la de la cuenta se activa aquí
  const isPro = store.get('hispanapp_pro') === 'true';
  const localCode = (store.get('hispanapp_pro_code') || '').trim();
  if (isPro && localCode && store.get(PRO_FROM_KEY) !== 'account') patch.proCode = localCode.slice(0, 100);

  await withTimeout(setDoc(ref, patch, { merge: true }));
  store.set(UID_KEY, user.uid);

  if (!isPro && cloud.proCode && (await handlers?.onProCode(cloud.proCode))) store.set(PRO_FROM_KEY, 'account');
}

let running: Promise<boolean> | null = null;
/** Sincroniza ya. Devuelve true si se guardó bien. */
export function syncNow(): Promise<boolean> {
  const user = auth?.currentUser;
  if (!user) return Promise.resolve(false);
  if (running) return running;
  patchState({ syncing: true });
  running = doSync(user)
    .then(() => {
      if (auth?.currentUser) patchState({ lastSync: Date.now(), syncError: null });
      return true;
    })
    .catch((err) => {
      const code = (err as { code?: string })?.code || '';
      console.warn('[Cuenta] No se pudo sincronizar:', code || err);
      patchState({ syncError: code === 'unavailable' || code === 'auth/network-request-failed' ? 'offline' : 'other' });
      return false;
    })
    .finally(() => {
      running = null;
      patchState({ syncing: false });
    });
  return running;
}

let lastRequest = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const MIN_GAP_MS = 30000;
/** Pide guardar pronto (como mucho una vez cada 30 s, para no gastar el plan gratuito). `now` lo hace en el momento. */
export function requestSync(now = false) {
  if (!auth?.currentUser) return;
  const wait = now ? 0 : Math.max(0, lastRequest + MIN_GAP_MS - Date.now());
  if (timer && !now) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    lastRequest = Date.now();
    if (running) await running; // lo que cambió mientras se guardaba también tiene que subir
    void syncNow();
  }, wait);
}

/** El alumno ya vio el aviso de «Mi progreso»: desde ahora la práctica por ritmo también se guarda en su cuenta */
export function acceptProgressNotice() {
  const user = auth?.currentUser;
  if (user) store.set(PROGRESS_OK_KEY, user.uid);
  patchState({ progressNotice: false });
  requestSync(true);
}

/** Navegador interno de Instagram, Facebook o TikTok: ahí Google no deja entrar */
export const isInAppBrowser = (): boolean =>
  typeof navigator !== 'undefined' && /Instagram|FBAN|FBAV|FB_IAB|BytedanceWebview|musical_ly|TikTok/i.test(navigator.userAgent);

const authInLang = () => {
  const a = ensureAuth();
  a.languageCode = getLang();
  return a;
};

const googleProvider = () => {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  return p;
};

export async function signInGoogle() {
  await signInWithPopup(authInLang(), googleProvider());
  await syncNow();
}

export async function signInEmail(email: string, password: string) {
  await signInWithEmailAndPassword(authInLang(), email.trim(), password);
  await syncNow();
}

export async function signUpEmail(email: string, password: string) {
  const { user } = await createUserWithEmailAndPassword(authInLang(), email.trim(), password);
  sendEmailVerification(user).catch(() => {}); // solo para confirmar que el email está bien escrito: no bloquea nada
  await syncNow();
}

export async function resetPassword(email: string) {
  await sendPasswordResetEmail(authInLang(), email.trim());
}

/** Cierra la sesión. Antes guarda; si no puede, lanza 'account/not-saved' para no perder práctica sin avisar. */
export async function signOutAccount() {
  if (running) await running;
  if (!(await syncNow())) {
    if (state.syncError === 'offline') throw Object.assign(new Error('not saved'), { code: 'account/not-saved' });
    // Otro fallo (no se arregla esperando): dejar salir, sin quitar la práctica de este dispositivo
    await forgetSession();
    return;
  }
  await forgetSession();
  // La práctica ya está en la cuenta: se quita de aquí para que no pase a otra persona que entre en este dispositivo
  clearPractice();
  clearProgress();
  clearDaily();
  if (store.get(PRO_FROM_KEY) === 'account') {
    ['hispanapp_pro', 'hispanapp_pro_code', PRO_FROM_KEY].forEach(store.del);
    applyTestPro();
  }
  handlers?.onPractice();
}

/** Cierra la sesión sin guardar (al borrar los datos del dispositivo) */
export async function forgetSession() {
  if (timer) clearTimeout(timer);
  timer = null;
  const hadSession = !!store.get(UID_KEY) || !!auth?.currentUser;
  store.del(UID_KEY);
  if (hadSession) {
    const a = ensureAuth();
    await a.authStateReady();
    await signOut(a);
  }
}

/** Borra la cuenta y todo lo guardado en ella. Pide confirmar la identidad (Google o contraseña). */
export async function deleteAccount(password: string) {
  const user = authInLang().currentUser;
  if (!user) return;
  if (state.isGoogle) await reauthenticateWithPopup(user, googleProvider());
  else await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email || '', password));
  if (timer) clearTimeout(timer);
  timer = null;
  if (running) await running;
  await withTimeout(deleteDoc(doc(db, COLLECTION, user.uid)));
  await deleteUser(user);
  store.del(UID_KEY);
  store.del(PRO_FROM_KEY); // el PRO de este dispositivo se queda: la clave comprada sigue siendo del alumno
  setOtherDays({});
  setOtherProgress([]);
  handlers?.onPractice();
}

/** Texto para el alumno según el error de Firebase. Vacío = no hace falta decir nada (cerró la ventana de Google). */
export function accountErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return '';
    case 'auth/popup-blocked':
      return L('Tu navegador bloqueó la ventana de Google. Permite las ventanas emergentes o entra con tu email.', 'Your browser blocked the Google window. Allow pop-ups or use your email.');
    case 'auth/invalid-email':
      return L('Ese email no parece correcto. Revísalo.', 'That email does not look right. Please check it.');
    case 'auth/email-already-in-use':
      return L('Ya hay una cuenta con ese email. Toca «Entrar», o usa Google si la creaste así.', 'There is already an account with that email. Tap “Log in”, or use Google if that is how you created it.');
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return L('Usa una contraseña de al menos 8 caracteres.', 'Use a password with at least 8 characters.');
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return L('El email o la contraseña no coinciden. Si creaste la cuenta con Google, entra con Google.', 'The email or password does not match. If you created the account with Google, use Google.');
    case 'auth/user-mismatch':
      return L('Elegiste otra cuenta de Google. Usa la misma con la que entraste.', 'You chose a different Google account. Use the same one you logged in with.');
    case 'auth/too-many-requests':
      return L('Demasiados intentos. Espera unos minutos y prueba otra vez.', 'Too many attempts. Wait a few minutes and try again.');
    case 'auth/network-request-failed':
    case 'unavailable':
      return L('No hay conexión. Revisa tu internet e inténtalo de nuevo.', 'No connection. Check your internet and try again.');
    case 'account/not-saved':
      return L('Todavía no pudimos guardar tu práctica. Conéctate a internet y vuelve a intentarlo, así no la pierdes.', 'We could not save your practice yet. Connect to the internet and try again so you do not lose it.');
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
    case 'auth/unauthorized-domain':
      return L('Esta forma de entrar todavía no está activada.', 'This way of logging in is not enabled yet.') + ` (${code})`;
    default:
      return L('Algo salió mal. Inténtalo de nuevo en un momento.', 'Something went wrong. Please try again in a moment.') + (code ? ` (${code})` : '');
  }
}
