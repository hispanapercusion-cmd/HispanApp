import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { X, Cloud, LogOut, ChartNoAxesColumn } from 'lucide-react';
import { useLang } from '../i18n';
import { legalUrl } from '../config';
import { track } from '../services/analytics';
import {
  accountErrorMessage, deleteAccount, ensureAuth, getAccountState, isInAppBrowser, resetPassword,
  signInEmail, signInGoogle, signOutAccount, signUpEmail, subscribeAccount, syncNow,
} from '../services/account';

export const useAccount = () => useSyncExternalStore(subscribeAccount, getAccountState);

const GoogleIcon = () => (
  <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Email del perfil, para no volver a escribirlo */
  defaultEmail?: string;
  /** Desde la bienvenida: se cierra sola al entrar */
  fromWelcome?: boolean;
}

export const AccountModal: React.FC<Props> = ({ isOpen, onClose, defaultEmail = '', fromWelcome = false }) => {
  const { lang, L } = useLang();
  const account = useAccount();
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    ensureAuth(); // preparado antes de tocar «Continuar con Google» (si no, Safari bloquea la ventana)
    setMode('signup');
    setEmail(defaultEmail);
    setPassword('');
    setError('');
    setInfo('');
    setConfirmDelete(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const run = async (action: () => Promise<void>, after?: () => void) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await action();
      setPassword('');
      after?.();
    } catch (err) {
      setError(accountErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const entered = (method: string) => () => {
    track('account_login', { method });
    if (fromWelcome) onClose();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'signup') {
      if (password.length < 8) {
        setError(L('Usa una contraseña de al menos 8 caracteres.', 'Use a password with at least 8 characters.'));
        return;
      }
      void run(() => signUpEmail(email, password), entered('email_nueva'));
    } else void run(() => signInEmail(email, password), entered('email'));
  };

  const forgot = () => {
    if (!email.trim()) {
      setError(L('Escribe tu email arriba y vuelve a tocar aquí.', 'Type your email above and tap here again.'));
      return;
    }
    void run(() => resetPassword(email), () =>
      setInfo(L('Si hay una cuenta con ese email, te llegará un correo para poner una contraseña nueva. Mira también en spam.', 'If there is an account with that email, you will get a message to set a new password. Check your spam folder too.'))
    );
  };

  const field = 'w-full inset-field focus:border-[#E84A27] rounded-xl px-4 py-3 text-base text-white placeholder-gray-500 outline-none transition';
  const inApp = isInAppBrowser();

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fadeIn">
      <div role="dialog" aria-modal="true" aria-label={L('Tu cuenta', 'Your account')} data-testid="account-modal" className="modal-panel rounded-3xl max-w-sm w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl text-white space-y-4 relative">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 icon-btn btn-3d text-gray-400 hover:text-white cursor-pointer" title={L('Cerrar', 'Close')} aria-label={L('Cerrar', 'Close')}>
          <X className="w-4 h-4" />
        </button>
        <h3 className="font-serif font-bold text-lg pr-10">
          {account.status === 'in' ? L('Tu cuenta', 'Your account') : mode === 'login' ? L('Entra en tu cuenta', 'Log in to your account') : fromWelcome ? L('Crea tu cuenta', 'Create your account') : L('Guarda tu progreso', 'Save your progress')}
        </h3>

        {error && <p role="alert" className="p-2.5 rounded-xl bg-[#E84A27]/12 border border-[#E84A27]/35 text-[#FFB4A2] text-[13px] leading-snug">{error}</p>}
        {info && <p role="status" className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-emerald-200 text-[13px] leading-snug">{info}</p>}

        {account.status === 'in' ? (
          <>
            <div className="sub-card rounded-2xl p-3.5 space-y-1.5">
              <p className="text-sm font-semibold break-all">{account.email}</p>
              <p className="text-[13px] text-gray-300 flex items-center gap-1.5" data-testid="sync-status">
                <Cloud className="w-4 h-4 shrink-0" />
                {account.syncing
                  ? L('Guardando…', 'Saving…')
                  : account.syncError === 'offline'
                    ? L('Sin conexión: se guardará cuando vuelva internet.', 'Offline: it will be saved when you are back online.')
                    : account.syncError
                      ? L('No se pudo guardar. Toca «Guardar ahora».', 'Could not save. Tap “Save now”.')
                      : L('Tu progreso está guardado.', 'Your progress is saved.')}
              </p>
            </div>
            {account.syncError && (
              <button type="button" disabled={account.syncing} onClick={() => void syncNow()} className="w-full py-3 rounded-xl btn-primary text-sm font-bold cursor-pointer disabled:opacity-60">
                {L('Guardar ahora', 'Save now')}
              </button>
            )}
            <p className="text-[12.5px] text-gray-400 leading-relaxed">
              {L('En otro móvil u ordenador, entra con esta misma cuenta y sigues donde lo dejaste.', 'On another phone or computer, log in with this same account and pick up where you left off.')}
            </p>
            <button type="button" disabled={busy} onClick={() => void run(signOutAccount, () => setMode('login'))} className="w-full py-3 rounded-xl btn-3d text-sm text-gray-200 font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60">
              <LogOut className="w-4 h-4" /> {L('Cerrar sesión', 'Log out')}
            </button>
            {!confirmDelete ? (
              <button type="button" onClick={() => { setConfirmDelete(true); setError(''); }} className="w-full py-2 text-[12.5px] text-gray-400 hover:text-white cursor-pointer">
                {L('Borrar mi cuenta', 'Delete my account')}
              </button>
            ) : (
              <form
                className="rounded-xl bg-[#E84A27]/12 border border-[#E84A27]/35 p-3 space-y-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(() => deleteAccount(password), () => {
                    setConfirmDelete(false);
                    setInfo(L('Tu cuenta se borró.', 'Your account was deleted.'));
                  });
                }}
              >
                <p className="text-[13px] text-[#FFB4A2] leading-relaxed">
                  {L('Se borrará la cuenta y todo lo guardado en ella: racha, progreso, perfil y clave PRO. No se puede deshacer. Lo de este dispositivo se queda aquí.', 'The account and everything saved in it will be deleted: streak, progress, profile and PRO key. This cannot be undone. What is on this device stays here.')}{' '}
                  {account.isGoogle
                    ? L('Google te pedirá confirmar.', 'Google will ask you to confirm.')
                    : L('Escribe tu contraseña para confirmar.', 'Type your password to confirm.')}
                </p>
                {!account.isGoogle && (
                  <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label={L('Contraseña', 'Password')} placeholder={L('Tu contraseña', 'Your password')} className={field} />
                )}
                <div className="flex gap-2">
                  <button type="button" onClick={() => setConfirmDelete(false)} className="flex-1 py-2.5 rounded-lg btn-3d text-[13px] text-gray-300 cursor-pointer">{L('Cancelar', 'Cancel')}</button>
                  <button type="submit" disabled={busy} className="flex-1 py-2.5 rounded-lg btn-primary text-[13px] font-bold cursor-pointer disabled:opacity-60">{busy ? '…' : L('Sí, borrar', 'Yes, delete')}</button>
                </div>
              </form>
            )}
          </>
        ) : account.status === 'loading' ? (
          <p className="text-sm text-gray-300">{L('Cargando tu cuenta…', 'Loading your account…')}</p>
        ) : (
          <>
            <p className="text-[13.5px] text-gray-300 leading-relaxed">
              {L('Con una cuenta no pierdes tu racha ni tu PRO si cambias de móvil. Es gratis y opcional.', 'With an account you keep your streak and your PRO if you change phones. It is free and optional.')}
            </p>
            {inApp ? (
              <p className="text-[12.5px] text-amber-200/90 leading-snug">
                {L('Para entrar con Google, abre HispanApp en Safari o Chrome. Desde aquí puedes usar tu email.', 'To log in with Google, open HispanApp in Safari or Chrome. From here you can use your email.')}
              </p>
            ) : (
              <button type="button" disabled={busy} onClick={() => void run(signInGoogle, entered('google'))} className="w-full py-3 rounded-xl bg-white text-[#1f1f1f] text-sm font-semibold flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.98] transition disabled:opacity-60">
                <GoogleIcon /> {L('Continuar con Google', 'Continue with Google')}
              </button>
            )}
            <div className="flex items-center gap-3 text-[12px] text-gray-500">
              <span className="h-px flex-1 bg-white/10" />{L('o con tu email', 'or with your email')}<span className="h-px flex-1 bg-white/10" />
            </div>
            <form onSubmit={submit} className="space-y-3">
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" placeholder={L('Tu email', 'Your email')} className={field} />
              <input type="password" required autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} aria-label={L('Contraseña', 'Password')} placeholder={mode === 'signup' ? L('Crea una contraseña (mín. 8)', 'Create a password (min. 8)') : L('Tu contraseña', 'Your password')} className={field} />
              <button type="submit" disabled={busy} className="w-full py-3 rounded-xl btn-primary text-sm font-bold cursor-pointer disabled:opacity-60">
                {busy ? L('Un momento…', 'One moment…') : mode === 'signup' ? L('Crear mi cuenta', 'Create my account') : L('Entrar', 'Log in')}
              </button>
            </form>
            <div className="flex items-center justify-between gap-3 text-[13px]">
              <button type="button" onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setError(''); setInfo(''); }} className="py-1.5 text-[#FF6B4A] underline underline-offset-2 cursor-pointer">
                {mode === 'signup' ? L('Ya tengo cuenta', 'I have an account') : L('Crear una cuenta', 'Create an account')}
              </button>
              {mode === 'login' && (
                <button type="button" onClick={forgot} className="py-1.5 text-gray-400 hover:text-white cursor-pointer">{L('Olvidé mi contraseña', 'Forgot my password')}</button>
              )}
            </div>
            <p className="text-[11.5px] text-gray-500 leading-relaxed">
              {L('Al crear una cuenta aceptas que guardemos en ella tu nombre, tu email, tu práctica (días, ritmos y velocidad) y tu clave PRO. Puedes borrarla cuando quieras.', 'By creating an account you agree that we store your name, email, practice (days, rhythms and speed) and PRO key in it. You can delete it at any time.')}{' '}
              <a href={legalUrl('privacy', lang)} target="_blank" rel="noopener" className="underline underline-offset-2">{L('Política de privacidad', 'Privacy Policy')}</a>
            </p>
          </>
        )}
      </div>
    </div>
  );
};

/** Primera pantalla: entrar con Google de un toque (o con email) antes de rellenar nada */
export const WelcomeSignIn: React.FC<{ onOpenEmail: () => void; /** «Seguir sin cuenta»; sin él, el formulario ya está a la vista */ onSkip?: () => void }> = ({ onOpenEmail, onSkip }) => {
  const { lang, L } = useLang();
  const account = useAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    ensureAuth(); // preparado antes del toque: si no, Safari bloquea la ventana de Google
  }, []);

  if (account.status === 'in') {
    return (
      <p role="status" data-testid="welcome-signed" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-emerald-200 text-[13px] leading-snug text-center">
        {account.syncing
          ? L('Buscando tu progreso…', 'Looking for your progress…')
          : <>{L('Entraste como', 'Logged in as')} <strong className="break-all">{account.email}</strong>. {L('Completa estos datos y listo.', 'Fill in these details and you are done.')}</>}
      </p>
    );
  }

  const google = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await signInGoogle();
      track('account_login', { method: 'google' });
    } catch (err) {
      setError(accountErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2.5" data-testid="welcome-signin">
      {error && <p role="alert" className="p-2.5 rounded-xl bg-[#E84A27]/12 border border-[#E84A27]/35 text-[#FFB4A2] text-[13px] leading-snug">{error}</p>}
      {!isInAppBrowser() && (
        <button type="button" disabled={busy} onClick={() => void google()} className="w-full py-3 rounded-xl bg-white text-[#1f1f1f] text-sm font-semibold flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.98] transition disabled:opacity-60">
          <GoogleIcon /> {busy ? L('Un momento…', 'One moment…') : L('Continuar con Google', 'Continue with Google')}
        </button>
      )}
      <button type="button" onClick={onOpenEmail} data-testid="splash-login" className="w-full py-3 rounded-xl btn-3d text-sm font-semibold text-gray-200 hover:text-white cursor-pointer">
        {L('Continuar con email', 'Continue with email')}
      </button>
      {onSkip ? (
        <>
          <button type="button" onClick={onSkip} data-testid="splash-skip" className="w-full py-3 text-sm text-gray-300 hover:text-white cursor-pointer">
            {L('Seguir sin cuenta', 'Continue without an account')}
          </button>
          <p className="text-[11.5px] text-gray-400 leading-relaxed text-center">
            {L('Tu cuenta guarda tu nombre, email, práctica y clave PRO.', 'Your account stores your name, email, practice and PRO key.')}{' '}
            <a href={legalUrl('privacy', lang)} target="_blank" rel="noopener" className="underline underline-offset-2">{L('Privacidad', 'Privacy')}</a>
          </p>
        </>
      ) : (
        <div className="flex items-center gap-3 text-[12px] text-gray-400 pt-1">
          <span className="h-px flex-1 bg-white/10" />{L('o sigue sin cuenta', 'or continue without an account')}<span className="h-px flex-1 bg-white/10" />
        </div>
      )}
    </div>
  );
};

/** Avisos que salen una sola vez: «account» a quien ya usaba la app antes de las cuentas; «progress» a las cuentas anteriores a «Mi progreso» */
export const AccountNotice: React.FC<{ kind: 'account' | 'progress'; onAccept: () => void; onDismiss: () => void }> = ({ kind, onAccept, onDismiss }) => {
  const { lang, L } = useLang();
  const progress = kind === 'progress';
  const Icon = progress ? ChartNoAxesColumn : Cloud;
  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-black/75 backdrop-blur-sm animate-fadeIn">
      <div role="dialog" aria-modal="true" aria-labelledby="account-notice-title" data-testid={`${kind}-notice`} className="modal-panel rounded-3xl max-w-sm w-full p-6 text-white text-center space-y-4">
        <Icon className="w-8 h-8 mx-auto text-gray-200" aria-hidden="true" />
        <div className="space-y-2">
          <h3 id="account-notice-title" className="font-serif font-bold text-xl leading-tight">
            {progress ? L('Nuevo: Mi progreso', 'New: My progress') : L('Nuevo: guarda tu racha y tu PRO', 'New: save your streak and your PRO')}
          </h3>
          <p className="text-sm text-gray-300 leading-relaxed">
            {progress
              ? L('Mira cuánto practicas cada ritmo y a qué velocidad llegas. Desde ahora también se guarda en tu cuenta.', 'See how much you practise each rhythm and how fast you get. From now on it is also saved in your account.')
              : L('Crea tu cuenta gratis y no los pierdas si cambias de celular.', 'Create your free account and keep them if you change phones.')}
            {progress && <> <a href={legalUrl('privacy', lang)} target="_blank" rel="noopener" className="underline underline-offset-2">{L('Privacidad', 'Privacy')}</a></>}
          </p>
        </div>
        <div className="space-y-1.5">
          <button type="button" onClick={onAccept} className="w-full py-3 rounded-xl btn-primary text-sm font-bold cursor-pointer">{progress ? L('Ver mi progreso', 'See my progress') : L('Crear mi cuenta', 'Create my account')}</button>
          <button type="button" onClick={onDismiss} className="w-full py-3 text-sm text-gray-300 hover:text-white cursor-pointer">{progress ? L('Entendido', 'Got it') : L('Ahora no', 'Not now')}</button>
        </div>
      </div>
    </div>
  );
};

/** Acceso a la cuenta desde Tu perfil y Mi progreso */
export const AccountCard: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const { L } = useLang();
  const account = useAccount();
  const isIn = account.status === 'in';
  return (
    <button type="button" onClick={onOpen} data-testid="account-card" className="w-full glass-card rounded-2xl px-3.5 py-3 flex items-center gap-3 text-left cursor-pointer">
      <Cloud className={`w-5 h-5 shrink-0 ${isIn ? 'text-emerald-300' : 'text-[#FF6B4A]'}`} />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold text-white">{isIn ? L('Tu cuenta', 'Your account') : L('Guarda tu progreso', 'Save your progress')}</span>
        <span className="block text-[12px] text-gray-400 truncate">
          {isIn ? account.email : L('Crea una cuenta y no pierdas tu racha', 'Create an account and keep your streak')}
        </span>
      </span>
      <span aria-hidden="true" className="text-gray-400">›</span>
    </button>
  );
};
