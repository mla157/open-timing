import { useSyncExternalStore } from 'react';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { useT } from '../i18n';
import { dismissOfflineReady, getPwaState, subscribePwa, updateApp } from './register';

/**
 * Tells the user that a new version is waiting or that the app now works offline. It appears in
 * a live region and never reloads the page on its own.
 */
export function UpdatePrompt() {
  const t = useT();
  const { updateReady, offlineReady } = useSyncExternalStore(subscribePwa, getPwaState);

  if (updateReady) {
    return (
      <Alert variant="info">
        <p>{t('pwa.updateAvailable')}</p>
        <Button onClick={updateApp}>{t('pwa.reload')}</Button>
      </Alert>
    );
  }
  if (offlineReady) {
    return (
      <Alert variant="success">
        <p>{t('pwa.offlineReady')}</p>
        <Button variant="secondary" onClick={dismissOfflineReady}>
          {t('pwa.dismiss')}
        </Button>
      </Alert>
    );
  }
  return null;
}
