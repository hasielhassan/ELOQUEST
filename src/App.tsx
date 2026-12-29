import React, { Suspense, lazy, useState } from 'react';
import { X } from 'lucide-react';
import { GoogleSignInModal } from './components/GoogleSignInModal';
import { NavigationShell } from './components/NavigationShell';
import { PwaInstallBanner } from './components/PwaInstallBanner';
import { t } from './core/i18n/translations';
import { AppProvider, useApp } from './state/AppContext';

const OnboardingSurface = lazy(() =>
  import('./surfaces/OnboardingSurface').then((m) => ({
    default: m.OnboardingSurface,
  })),
);
const HomeSurface = lazy(() =>
  import('./surfaces/HomeSurface').then((m) => ({
    default: m.HomeSurface,
  })),
);
const LearnSurface = lazy(() =>
  import('./surfaces/LearnSurface').then((m) => ({
    default: m.LearnSurface,
  })),
);
const ArenaSurface = lazy(() =>
  import('./surfaces/ArenaSurface').then((m) => ({
    default: m.ArenaSurface,
  })),
);
const ProfileSurface = lazy(() =>
  import('./surfaces/ProfileSurface').then((m) => ({
    default: m.ProfileSurface,
  })),
);

const SurfaceFallback: React.FC = () => (
  <div
    className="eq-stack"
    aria-busy="true"
    style={{ padding: '16px 0' }}
  >
    <div className="eq-skeleton eq-skeleton--title" />
    <div className="eq-skeleton eq-skeleton--card" />
    <div className="eq-grid-2">
      <div className="eq-skeleton eq-skeleton--card" />
      <div className="eq-skeleton eq-skeleton--card" />
    </div>
  </div>
);

const OnboardingFallback: React.FC = () => (
  <div
    style={{
      minHeight: '100dvh',
      background: 'var(--bg-canvas)',
      padding:
        'calc(24px + env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 0px)) calc(36px + env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px))',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    <div style={{ width: '100%', maxWidth: 780 }}>
      <SurfaceFallback />
    </div>
  </div>
);

const ToastStack: React.FC = () => {
  const { toasts, user } = useApp();
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  const visibleToasts = toasts.filter((toast) => !dismissedIds.includes(toast.id));
  if (visibleToasts.length === 0) return null;

  return (
    <div
      className="eq-toast-stack"
      role="region"
      aria-label={t(user.locale, 'notificationsRegionLabel')}
    >
      {visibleToasts.map((toast) => {
        const isError = toast.tone === 'error';
        return (
          <div
            key={toast.id}
            role={isError ? 'alert' : 'status'}
            aria-live={isError ? 'assertive' : 'polite'}
            className={`eq-toast eq-toast--${toast.tone} eq-animate-pop`}
            style={{ justifyContent: 'space-between', paddingRight: 6 }}
          >
            <span style={{ flex: 1, minWidth: 0 }}>{toast.text}</span>
            <button
              type="button"
              onClick={() =>
                setDismissedIds((prev) =>
                  prev.includes(toast.id) ? prev : [...prev.slice(-19), toast.id],
                )
              }
              aria-label={t(user.locale, 'dismiss')}
              style={{
                minWidth: 44,
                minHeight: 44,
                margin: '-10px -4px -10px 4px',
                borderRadius: '50%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                color: 'inherit',
                opacity: 0.85,
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

const AppShellRouter: React.FC = () => {
  const { user, route } = useApp();

  if (!user.onboarded) {
    return (
      <>
        <div
          style={{
            maxWidth: 780,
            margin: '0 auto',
            padding: '0 max(16px, env(safe-area-inset-right, 0px)) 0 max(16px, env(safe-area-inset-left, 0px))',
          }}
        >
          <PwaInstallBanner showInstallPromo={false} />
        </div>
        <Suspense fallback={<OnboardingFallback />}>
          <OnboardingSurface />
        </Suspense>
        <GoogleSignInModal />
        <ToastStack />
      </>
    );
  }

  return (
    <>
      <NavigationShell>
        <PwaInstallBanner showInstallPromo={route === 'home'} />
        <Suspense fallback={<SurfaceFallback />}>
          {route === 'home' && <HomeSurface />}
          {route === 'learn' && <LearnSurface />}
          {route === 'arena' && <ArenaSurface />}
          {route === 'profile' && <ProfileSurface />}
        </Suspense>
      </NavigationShell>
      <GoogleSignInModal />
      <ToastStack />
    </>
  );
};

export const App: React.FC = () => {
  return (
    <AppProvider>
      <AppShellRouter />
    </AppProvider>
  );
};

export default App;
