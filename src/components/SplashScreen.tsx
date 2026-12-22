import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { UserProfile, UserFlamencoRole, UserFlamencoLevel } from '../types';
import { APP_CONFIG } from '../config';
import { saveLeadToFirestore } from '../services/firebase';
import { HispanaMark } from './HispanaLogo';
import { ConsentChecks, ConsentValues } from './ConsentChecks';
import { saveConsent, CONSENT_VERSION } from '../services/consent';
import { track } from '../services/analytics';
import { useLang, LangSwitch, roleLabel, levelLabel } from '../i18n';
import { BuyerActivateCard } from './BuyerActivateCard';
import { ProCheckResult } from '../services/pro';
import { WelcomeSignIn, useAccount } from './AccountModal';
import { ACCOUNTS_ENABLED } from '../services/account';
import { isStandalone } from '../services/install';

interface SplashScreenProps {
  onFinish: () => void;
  onUserEnter: () => void;
  audioReady: boolean;
  onProfileSave: (profile: UserProfile) => void;
  /** Activar PRO desde la primera pantalla (comprador que abre la app guardada por primera vez) */
  onActivatePro?: (code: string) => Promise<ProCheckResult>;
  /** El PRO ya está activo en este dispositivo: no hace falta ofrecer la activación */
  isPro?: boolean;
  /** Llegó desde la compra (?compra): mostrar la activación destacada */
  fromPurchase?: boolean;
  /** Entrar con email y contraseña: abre la ventana de la cuenta */
  onOpenAccount?: () => void;
  /** Perfil recuperado de la cuenta: se salta el registro */
  restoredProfile?: UserProfile | null;
  /** Entró con una cuenta nueva: rellenar lo que se sabe */
  accountHint?: { name: string; email: string } | null;
}

const ROLES: UserFlamencoRole[] = [
  'Guitarrista 🎸',
  'Percusionista 🥁',
  'Cantaor/a 🎤',
  'Bailaora 💃',
];

const LEVELS: UserFlamencoLevel[] = ['Bajo', 'Medio', 'Alto'];

export const SplashScreen: React.FC<SplashScreenProps> = ({
  onFinish,
  onUserEnter,
  audioReady: _audioReady,
  onProfileSave,
  onActivatePro,
  isPro = false,
  fromPurchase = false,
  onOpenAccount,
  restoredProfile = null,
  accountHint = null,
}) => {
  const { lang, L } = useLang();
  // Abierta desde el ícono de la pantalla de inicio (sobre todo iPhone, donde empieza vacía): casi seguro
  // es alguien que acaba de comprar o de guardar la app, así que la activación PRO se muestra destacada.
  const [standalone] = useState<boolean>(() => {
    try {
      return isStandalone();
    } catch {
      return false;
    }
  });
  const fillFromBuyer = (name: string, email: string) => {
    const first = name.trim().split(/\s+/)[0]?.slice(0, 60) || '';
    if (first) setFormName((prev) => prev.trim() || first);
    if (email.trim()) setFormEmail((prev) => prev.trim() || email.trim().slice(0, 200));
  };
  // Solo se oculta si el PRO ya estaba activo al abrir; si se activa aquí, la tarjeta queda para confirmar «¡PRO activado!»
  const [proAtStart] = useState<boolean>(isPro);
  // Primera pantalla minimalista: el formulario solo aparece al elegir «Seguir sin cuenta», al entrar con una cuenta nueva
  // o al activar el PRO. Una vez abierto, no se vuelve a esconder.
  const withAccounts = ACCOUNTS_ENABLED && !!onOpenAccount;
  const account = useAccount();
  const [formOpen, setFormOpen] = useState<boolean>(!withAccounts);
  const accountChecked = account.status === 'in' && (account.lastSync !== null || account.syncError !== null);
  useEffect(() => {
    if (accountChecked) setFormOpen(true);
  }, [accountChecked]);
  const activateFromCard = async (code: string): Promise<ProCheckResult> => {
    const result = await onActivatePro!(code);
    if (result.ok) setFormOpen(true);
    return result;
  };
  const buyerCard =
    onActivatePro && !proAtStart ? (
      <BuyerActivateCard highlight={standalone || fromPurchase} onActivate={activateFromCard} onBuyer={fillFromBuyer} />
    ) : null;
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [mode, setMode] = useState<
    'initial_check' | 'welcome_cinematic' | 'step1_name_email' | 'step2_role_level'
  >('initial_check');
  const [welcomePhase, setWelcomePhase] = useState<1 | 2>(1);
  const [isFadingOut, setIsFadingOut] = useState<boolean>(false);

  // Datos de registro en 2 pasos
  const [formName, setFormName] = useState<string>('');
  const [formEmail, setFormEmail] = useState<string>('');
  const [formRole, setFormRole] = useState<UserFlamencoRole | null>(null);
  const [formLevel, setFormLevel] = useState<UserFlamencoLevel | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [missingConsent, setMissingConsent] = useState(false);
  const [consent, setConsent] = useState<ConsentValues>({ accepted: false, marketing: false, analytics: false });

  // 1. Verificación de Perfil en localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const stored = localStorage.getItem('hispanapp_user_profile');
      if (stored) {
        const parsed = JSON.parse(stored) as UserProfile;
        if (parsed && parsed.name) {
          setProfile(parsed);
          setFormName(parsed.name);
          if (parsed.contact) setFormEmail(parsed.contact);
          if (parsed.role) setFormRole(parsed.role);
          if (parsed.level) setFormLevel(parsed.level);
          setMode('welcome_cinematic');
          return;
        }
      }

      const legacyName = localStorage.getItem('hispanapp_username');
      if (legacyName && legacyName.trim()) {
        const fallbackProfile: UserProfile = {
          name: legacyName.trim(),
          contact: '',
          role: 'Percusionista 🥁',
          level: 'Medio',
          createdAt: new Date().toISOString(),
        };
        setProfile(fallbackProfile);
        setFormName(fallbackProfile.name);
        setMode('welcome_cinematic');
        return;
      }

      // Sin nombre guardado (aunque el dispositivo figure como registrado, p. ej. por haber activado un acceso PRO
      // desde un enlace): pedir nombre y email para poder saludar por el nombre y registrar al alumno.
      // Primera vez: onboarding de registro
      setMode('step1_name_email');
    } catch {
      setMode('step1_name_email');
    }
  }, []);

  // Entró en su cuenta desde aquí: con perfil guardado se salta el registro; si la cuenta es nueva, se rellenan nombre y email
  useEffect(() => {
    if (!restoredProfile || (mode !== 'step1_name_email' && mode !== 'step2_role_level')) return;
    setProfile(restoredProfile);
    setMode('welcome_cinematic');
  }, [restoredProfile, mode]);
  useEffect(() => {
    if (accountHint) fillFromBuyer(accountHint.name, accountHint.email);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountHint?.name, accountHint?.email]);

  // 2. Orquestación cinemática de bienvenida (Logo entra grande -> se desplaza a la izquierda -> texto Bienvenido, [nombre] -> entra directo a la app con fade suave)
  useEffect(() => {
    if (mode === 'welcome_cinematic') {
      setWelcomePhase(1);

      // Fase 2: tras 1,2 s el logo se reduce y se aparta mientras se despliega "Bienvenido, [nombre]"
      const timerPhase2 = setTimeout(() => {
        setWelcomePhase(2);
      }, 1200);

      // Fase 3: tras 3,3 s la pantalla se desvanece (700 ms) y entra a la app
      const timerFadeOut = setTimeout(() => {
        setIsFadingOut(true);
        setTimeout(() => {
          onUserEnter();
          onFinish();
        }, 700);
      }, 3300);

      return () => {
        clearTimeout(timerPhase2);
        clearTimeout(timerFadeOut);
      };
    }
  }, [mode]);

  // Paso 1: Valida nombre y email y pasa a la página 2
  const handleNextToStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    const cleanEmail = formEmail.trim();

    if (!cleanName || !cleanEmail) {
      setErrorMsg(L('Por favor ingresa tu nombre y tu email.', 'Please enter your name and your email.'));
      return;
    }
    if (!consent.accepted) {
      setMissingConsent(true);
      setErrorMsg(L('Para continuar, acepta la Política de privacidad y los Términos y condiciones.', 'To continue, please accept the Privacy Policy and the Terms and Conditions.'));
      return;
    }
    setErrorMsg(null);
    setMode('step2_role_level');
  };

  // Paso 2: Guarda todo el perfil y activa la animación cinemática de bienvenida
  const handleFinalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    const cleanEmail = formEmail.trim();

    if (!formRole || !formLevel) {
      setErrorMsg(L('Por favor selecciona qué eres y qué nivel tienes para continuar.', 'Please choose what you play and your level to continue.'));
      return;
    }
    setErrorMsg(null);

    const newProfile: UserProfile = {
      name: cleanName,
      contact: cleanEmail,
      role: formRole,
      level: formLevel,
      createdAt: profile?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    localStorage.setItem('hispanapp_user_profile', JSON.stringify(newProfile));
    localStorage.setItem('hispanapp_registered', 'true');
    localStorage.setItem('hispanapp_username', cleanName);
    saveConsent({ marketing: consent.marketing, analytics: consent.analytics });

    // Guardado en Firebase Firestore
    try {
      saveLeadToFirestore({
        name: cleanName,
        email: cleanEmail,
        role: formRole || undefined,
        level: formLevel || undefined,
        source: 'onboarding_splash',
        consentVersion: CONSENT_VERSION,
        marketingOptIn: consent.marketing,
        analyticsOptIn: consent.analytics,
      });
    } catch (err) {
      console.warn('Firebase error in splash onboarding:', err);
    }

    if (APP_CONFIG.leadWebhookUrl) {
      try {
        fetch(APP_CONFIG.leadWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...newProfile,
            source: 'hispanapp_onboarding',
            timestamp: new Date().toISOString(),
          }),
        }).catch(() => {});
      } catch {
        // silencioso
      }
    }

    setProfile(newProfile);
    onProfileSave(newProfile);
    track('sign_up', { role: formRole || '', level: formLevel || '' });

    // Iniciar la animación cinemática de bienvenida con su nuevo nombre
    setMode('welcome_cinematic');
  };

  const displayName = profile?.name || formName.trim() || L('Amigo', 'friend');

  // Medidas del texto de bienvenida para abrir su hueco con precisión (sin saltos)
  const welcomeTextRef = useRef<HTMLDivElement>(null);
  const [welcomeTextSize, setWelcomeTextSize] = useState({ w: 0, h: 0 });
  const [isWideLayout, setIsWideLayout] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches
  );
  useLayoutEffect(() => {
    if (mode !== 'welcome_cinematic') return;
    const measure = () => {
      setIsWideLayout(window.matchMedia('(min-width: 640px)').matches);
      const el = welcomeTextRef.current;
      // Un pequeño margen evita que se corte la última letra por redondeos
      if (el) setWelcomeTextSize({ w: Math.ceil(el.scrollWidth) + 6, h: Math.ceil(el.scrollHeight) + 4 });
    };
    measure();
    window.addEventListener('resize', measure);
    // La tipografía puede terminar de cargar después y cambiar el ancho: volver a medir
    document.fonts?.ready.then(measure).catch(() => {});
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (observer && welcomeTextRef.current) observer.observe(welcomeTextRef.current);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [mode, displayName]);

  return (
    <div
      id="welcomeSplashScreen"
      className={`fixed inset-0 z-50 app-backdrop splash-plain flex flex-col justify-between items-center p-6 sm:p-8 select-none overflow-y-auto splash-exit ${
        isFadingOut ? 'is-leaving pointer-events-none' : ''
      }`}
    >
      {/* Spacer superior para equilibrio vertical */}
      <div className="h-4 sm:h-6 shrink-0" />

      {/* CONTENIDO CENTRAL */}
      <div className={`${mode === 'welcome_cinematic' ? 'max-w-5xl' : 'max-w-xl'} w-full flex flex-col items-center justify-center my-auto py-2`}>
        {/* ======================================================== */}
        {/* PANTALLA DE BIENVENIDA CINEMÁTICA (USUARIO REGISTRADO)   */}
        {/* ======================================================== */}
        {mode === 'welcome_cinematic' && (
          <div
            className={`welcome-stage w-full flex flex-col sm:flex-row items-center justify-center px-4 py-8 ${
              welcomePhase === 2 ? 'is-revealed' : ''
            }`}
          >
            {/* LOGO: aparece grande y luego se reduce y se aparta, con la misma curva que el texto */}
            <div className="welcome-logo shrink-0 text-white">
              <HispanaMark className="w-full h-full" />
            </div>

            {/* TEXTO: el hueco se abre a la medida exacta del texto, a la vez que el logo se aparta */}
            <div
              className="welcome-text-track shrink-0"
              style={
                isWideLayout
                  ? { width: welcomePhase === 2 ? welcomeTextSize.w : 0, marginLeft: welcomePhase === 2 ? 28 : 0 }
                  : { height: welcomePhase === 2 ? welcomeTextSize.h : 0, marginTop: welcomePhase === 2 ? 22 : 0 }
              }
            >
              <div ref={welcomeTextRef} className="welcome-text">
                <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-bold text-white tracking-tight leading-tight text-center sm:text-left sm:whitespace-nowrap sm:overflow-hidden sm:text-ellipsis">
                  {L(`¡Hola, ${displayName}!`, `Welcome, ${displayName}`)}
                </h2>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* PASO 1: NOMBRE Y EMAIL (PRIMERA VEZ)                     */}
        {/* ======================================================== */}
        {mode === 'step1_name_email' && (
          <div className="w-full max-w-sm sm:max-w-md flex flex-col items-center">
            {/* Logo */}
            <div className="shrink-0 flex items-center justify-center w-28 h-28 sm:w-36 sm:h-36 text-white animate-splash-fade">
              <HispanaMark className="w-full h-full drop-shadow-[0_12px_40px_rgba(0,0,0,0.6)]" />
            </div>

            <h1 className="sr-only">HispanApp</h1>

            {/* Formulario */}
            <div id="firstTimeForm" className="w-full space-y-4 animate-fadeIn mt-9">
              {(standalone || fromPurchase) && buyerCard}
              {withAccounts && <WelcomeSignIn onOpenEmail={onOpenAccount!} onSkip={formOpen ? undefined : () => setFormOpen(true)} />}
              {formOpen && (
              <form onSubmit={handleNextToStep2} className="space-y-4 animate-fadeIn">
                {errorMsg && (
                  <div className="p-2.5 rounded-xl bg-[#E84A27]/12 border border-[#E84A27]/35 text-[#FF6B4A] text-xs font-sans text-center">
                    {errorMsg}
                  </div>
                )}

                <div>
                  <label className="block font-brand text-[10px] tracking-wider text-gray-400 uppercase mb-1.5 font-bold">
                    {L('1. TU NOMBRE O APODO:', '1. YOUR NAME OR NICKNAME:')} <span aria-hidden="true">*</span>
                  </label>
                  <input
                    type="text"
                    id="registerName"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={L('ej. Carmen, Marcos, Ana...', 'e.g. Carmen, Mark, Anna...')}
                    className="w-full inset-field rounded-xl px-4 py-3 text-sm font-medium text-white placeholder-gray-500 focus:outline-none focus:border-[#E84A27] transition"
                  />
                </div>

                <div>
                  <label className="block font-brand text-[10px] tracking-wider text-gray-400 uppercase mb-1.5 font-bold">
                    {L('2. TU EMAIL:', '2. YOUR EMAIL:')} <span aria-hidden="true">*</span>
                  </label>
                  <input
                    type="email"
                    id="registerEmail"
                    required
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder={L('ej. nombre@correo.com', 'e.g. name@email.com')}
                    className="w-full inset-field rounded-xl px-4 py-3 text-sm font-medium text-white placeholder-gray-500 focus:outline-none focus:border-[#E84A27] transition"
                  />
                </div>

                <div className="pt-1">
                  <ConsentChecks idPrefix="reg" value={consent} highlightAccept={missingConsent} onChange={(v) => { setConsent(v); setErrorMsg(null); }} />
                </div>

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-xl btn-primary text-white font-brand font-bold text-xs uppercase tracking-wider cursor-pointer flex items-center justify-center gap-2 mt-2"
                >
                  <span>{L('Continuar', 'Continue')}</span>
                  <span>→</span>
                </button>
              </form>
              )}
              {!(standalone || fromPurchase) && buyerCard}
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* PASO 2: ERES Y NIVEL (UNA SOLA VEZ)                      */}
        {/* ======================================================== */}
        {mode === 'step2_role_level' && (
          <div className="w-full max-w-sm sm:max-w-md space-y-5 animate-fadeIn mt-2">
            <form onSubmit={handleFinalSubmit} className="space-y-5">
              {errorMsg && (
                <div className="p-2.5 rounded-xl bg-[#E84A27]/12 border border-[#E84A27]/35 text-[#FF6B4A] text-xs font-sans text-center">
                  {errorMsg}
                </div>
              )}

              {/* Pregunta 1: ¿Eres? */}
              <div>
                <label className="block font-brand text-[11px] tracking-wider text-gray-400 uppercase mb-2 font-bold">
                  {L('¿ERES?', 'WHAT DO YOU PLAY?')} <span className="text-[#C83214]">*</span>
                </label>
                <div className="flex flex-col gap-2.5">
                  {ROLES.map((r) => {
                    const isSelected = formRole === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          setFormRole(r);
                          setErrorMsg(null);
                        }}
                        className={`w-full py-3.5 px-4 rounded-xl text-sm sm:text-base font-sans font-medium text-center transition cursor-pointer border flex items-center justify-center gap-2 active:scale-98 ${
                          isSelected
                            ? 'btn-primary text-white'
                            : 'btn-3d text-gray-300 hover:text-white'
                        }`}
                      >
                        {roleLabel(r, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pregunta 2: ¿Qué nivel tienes? */}
              <div>
                <label className="block font-brand text-[11px] tracking-wider text-gray-400 uppercase mb-2 font-bold">
                  {L('¿QUÉ NIVEL TIENES?', 'WHAT IS YOUR LEVEL?')} <span className="text-[#C83214]">*</span>
                </label>
                <div className="flex flex-col gap-2.5">
                  {LEVELS.map((lvl) => {
                    const isSelected = formLevel === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          setFormLevel(lvl);
                          setErrorMsg(null);
                        }}
                        className={`w-full py-3 px-4 rounded-xl text-sm sm:text-base font-sans font-medium text-center transition cursor-pointer border active:scale-98 ${
                          isSelected
                            ? 'btn-primary text-white'
                            : 'btn-3d text-gray-300 hover:text-white'
                        }`}
                      >
                        {levelLabel(lvl, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Botón Guardar y Comenzar */}
              <button
                type="submit"
                className="w-full py-4 rounded-xl btn-primary text-white font-brand font-bold text-xs sm:text-sm uppercase tracking-wider cursor-pointer flex items-center justify-center gap-2 mt-3"
              >
                {L('Guardar y Comenzar a Practicar', 'Save and start practising')}
              </button>
            </form>
          </div>
        )}
      </div>

      {/* FOOTER INFERIOR MINIMALISTA ELEGANTE */}
      <div className="pb-3 text-center animate-fadeIn shrink-0">
        {mode === 'step1_name_email' ? (
          <LangSwitch />
        ) : (
          <p className="font-sans text-[11px] sm:text-xs tracking-[0.28em] text-gray-400 uppercase font-medium">
            {L('de hispana percusión', 'by hispana percusión')}
          </p>
        )}
      </div>
    </div>
  );
};
