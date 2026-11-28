import { useEffect, useMemo } from 'react';
import { useParams } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button, LinkButton } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import { setOutdoorMode } from '../../theme/display-mode';
import { useDeviceSettings, type SettingsStorage } from './settings';
import { createWebAudioPlayer, type SoundPlayer } from './sound';
import { browserEnvironment, type SyncEnvironment, type SyncStorage } from './sync';
import { TimekeepingView } from './TimekeepingView';
import { useEventData } from './use-event-data';
import './timekeeping.css';

/** What tests replace. The route renders the page without props. */
export interface TimekeepingPageProps {
  /** Device storage of the offline queue (default: IndexedDB). */
  storage?: SyncStorage | undefined;
  /** Clock, timers and network events (default: the browser's). */
  environment?: SyncEnvironment | undefined;
  /** Where the settings of the device are kept (default: `localStorage`). */
  settingsStorage?: SettingsStorage | undefined;
  sound?: SoundPlayer | undefined;
}

/**
 * `/events/:eventId/timekeeping`: the timekeeping view (Req 5, 6, 16 to 18, 20) for organizers,
 * administrators and timekeepers with a grant for the event (Req 10.8). Loads the event and the
 * start list first and shows the loading, error, no-grant and not-found states.
 */
export default function TimekeepingPage(props: TimekeepingPageProps) {
  const { eventId = '' } = useParams();
  // A new event id starts over with fresh state.
  return <TimekeepingEvent key={eventId} eventId={eventId} {...props} />;
}

function TimekeepingEvent({
  eventId,
  storage,
  environment: injectedEnvironment,
  settingsStorage,
  sound: injectedSound,
}: TimekeepingPageProps & { eventId: string }) {
  const { t } = useI18n();
  const { data, retry, reloadStartList } = useEventData(eventId);
  const device = useDeviceSettings(settingsStorage);
  const environment = useMemo(
    () => injectedEnvironment ?? browserEnvironment(),
    [injectedEnvironment],
  );
  const sound = useMemo(() => injectedSound ?? createWebAudioPlayer(), [injectedSound]);

  // Outdoor mode is a mode of the whole document. It is restored from the device when the view
  // opens (Req 20.6) and ends with the view.
  const { outdoor } = device.settings;
  useEffect(() => {
    setOutdoorMode(outdoor);
    return () => {
      setOutdoorMode(false);
    };
  }, [outdoor]);

  usePageTitle(
    data.status === 'ready'
      ? `${t('timekeeping.title')} – ${data.event.name}`
      : t('timekeeping.title'),
  );

  switch (data.status) {
    case 'loading':
      return (
        <div className="timekeeping">
          <h1>{t('timekeeping.title')}</h1>
          <Loading label={t('timekeeping.loading')} />
        </div>
      );
    case 'forbidden':
      return (
        <div className="timekeeping">
          <h1>{t('timekeeping.title')}</h1>
          <Alert variant="error" title={t('timekeeping.forbidden.title')}>
            <p>{t('timekeeping.forbidden.text')}</p>
          </Alert>
        </div>
      );
    case 'not-found':
      return (
        <div className="timekeeping">
          <h1>{t('timekeeping.title')}</h1>
          <Alert variant="warning" title={t('timekeeping.notFound.title')}>
            <p>{t('timekeeping.notFound.text')}</p>
          </Alert>
          <LinkButton to="/" variant="secondary">
            {t('timekeeping.notFound.home')}
          </LinkButton>
        </div>
      );
    case 'error':
      return (
        <div className="timekeeping">
          <h1>{t('timekeeping.title')}</h1>
          <Alert variant="error" title={t('timekeeping.loadFailed')}>
            <p>{describeError(t, data.error)}</p>
          </Alert>
          <Button variant="secondary" onClick={retry}>
            {t('common.retry')}
          </Button>
        </div>
      );
    case 'ready':
      return (
        <TimekeepingView
          event={data.event}
          startList={data.startList}
          reloadStartList={reloadStartList}
          settings={device.settings}
          settingsStored={device.stored}
          onSettingsChange={device.update}
          environment={environment}
          storage={storage}
          sound={sound}
        />
      );
  }
}
