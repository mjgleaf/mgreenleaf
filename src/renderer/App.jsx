import { lazy, Suspense } from 'react';
import ErrorBoundary from './app/ErrorBoundary';
import { SettingsProvider, useTheme } from './app/settings';
import { NotifyProvider } from './app/notify';
import { DeviceProvider } from './app/device';
import { JobsProvider } from './app/jobs';
import { CompanionProvider } from './app/companion';
import { RecorderProvider } from './app/recorder';
import { ConnectivityProvider } from './app/connectivity';
import { NavProvider, useNav } from './app/nav';
import { DialogProvider, Spinner } from './ui';
import Shell from './app/Shell';
import StartScreen from './app/StartScreen';
import PendingSaveModal from './features/live/PendingSaveModal';

const screens = {
  live: lazy(() => import('./features/live/LiveScreen')),
  recordings: lazy(() => import('./features/recordings/RecordingsScreen')),
  jobs: lazy(() => import('./features/jobs/JobsScreen')),
  review: lazy(() => import('./features/review/ReviewScreen')),
  cert: lazy(() => import('./features/certificates/CertificatesScreen')),
  templates: lazy(() => import('./features/templates/TemplatesScreen')),
  companion: lazy(() => import('./features/companion/CompanionScreen')),
  leaks: lazy(() => import('./features/companion/LeaksScreen')),
  converter: lazy(() => import('./features/tools/ConverterScreen')),
  help: lazy(() => import('./features/tools/HelpScreen')),
  settings: lazy(() => import('./features/settings/SettingsScreen')),
};

function Routes() {
  const { mode, route } = useNav();
  useTheme(); // applies data-theme
  if (!mode) return <StartScreen />;
  const Screen = screens[route];
  return (
    <Shell>
      <ErrorBoundary key={route}>
        <Suspense fallback={<div className="o-page"><Spinner /></div>}>
          {Screen ? <Screen /> : null}
        </Suspense>
      </ErrorBoundary>
      <PendingSaveModal />
    </Shell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SettingsProvider>
        <NotifyProvider>
          <ConnectivityProvider>
          <DialogProvider>
            <DeviceProvider>
              <JobsProvider>
                <CompanionProvider>
                  <NavProvider>
                    <RecorderProvider>
                      <Routes />
                    </RecorderProvider>
                  </NavProvider>
                </CompanionProvider>
              </JobsProvider>
            </DeviceProvider>
          </DialogProvider>
          </ConnectivityProvider>
        </NotifyProvider>
      </SettingsProvider>
    </ErrorBoundary>
  );
}
