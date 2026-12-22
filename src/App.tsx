import React from 'react';
import { GoogleSignInModal } from './components/GoogleSignInModal';
import { NavigationShell } from './components/NavigationShell';
import { AppProvider, useApp } from './state/AppContext';
import { ArenaSurface } from './surfaces/ArenaSurface';
import { HomeSurface } from './surfaces/HomeSurface';
import { LearnSurface } from './surfaces/LearnSurface';
import { OnboardingSurface } from './surfaces/OnboardingSurface';
import { ProfileSurface } from './surfaces/ProfileSurface';

const ToastStack: React.FC = () => {
  const { toasts } = useApp();
  if (toasts.length === 0) return null;
  return (
    <div className="eq-toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`eq-toast eq-toast--${toast.tone} eq-animate-pop`}
        >
          {toast.text}
        </div>
      ))}
    </div>
  );
};

const AppShellRouter: React.FC = () => {
  const { user, route } = useApp();

  if (!user.onboarded) {
    return (
      <>
        <OnboardingSurface />
        <GoogleSignInModal />
        <ToastStack />
      </>
    );
  }

  return (
    <>
      <NavigationShell>
        {route === 'home' && <HomeSurface />}
        {route === 'learn' && <LearnSurface />}
        {route === 'arena' && <ArenaSurface />}
        {route === 'profile' && <ProfileSurface />}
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
