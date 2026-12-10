import { useId, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { isApiError, useApi } from '../../../api';
import { useAuth } from '../../../auth/AuthProvider';
import { Alert } from '../../../components/Alert';
import { CopyButton } from '../../../components/CopyButton';
import { Button } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import { DownloadButton } from '../lib/download';
import { useNotice } from '../lib/notice';
import { useEvent } from './event-context';
import { EventForm } from './EventForm';
import { readEventPageState, type EventPageState } from './router-state';

interface Confirmation {
  registrationCount: number;
  timeRecordCount: number;
}

const countOf = (error: unknown, key: string): number | undefined => {
  const value = isApiError(error) ? error.detail<unknown>(key) : undefined;
  return typeof value === 'number' ? value : undefined;
};

/**
 * `/admin/events/:eventId/settings`: registration open/close (applied at once, Req 2.3), the
 * event form, export, and the irreversible actions delete (Req 2.4) and anonymize (Req 12.5).
 */
export default function EventSettingsPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { event, update, refresh } = useEvent();
  const { notice, show } = useNotice();
  const headings = useId();
  const [busy, setBusy] = useState(false);
  const [deleteAsk, setDeleteAsk] = useState<Confirmation | null>(null);
  const [anonymizeAsk, setAnonymizeAsk] = useState<number | null>(null);
  usePageTitle(`${t('admin.events.settings.title')} – ${event.name}`);

  const passed = readEventPageState(location.state);
  const registrationUrl = `${window.location.origin}/events/${encodeURIComponent(event.id)}/register`;
  const resultsPath = `/events/${encodeURIComponent(event.id)}/results`;
  const resultsUrl = `${window.location.origin}${resultsPath}`;
  const deadlinePassed = Date.now() > event.registrationDeadline;
  const limitReached =
    event.participantLimit !== undefined && event.registrationCount >= event.participantLimit;

  const cloneEvent = async () => {
    setBusy(true);
    try {
      const copy = await api.events.clone(event.id, {
        name: `${event.name}${t('admin.events.settings.cloneSuffix')}`,
      });
      void navigate(`/admin/events/${encodeURIComponent(copy.id)}/settings`, {
        state: { notice: 'cloned' } satisfies EventPageState,
      });
    } catch (error) {
      show(describeError(t, error), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const toggleRegistration = async () => {
    setBusy(true);
    try {
      const next = event.registrationOpen
        ? await api.events.closeRegistration(event.id)
        : await api.events.openRegistration(event.id);
      update(next);
      show(
        t(
          next.registrationOpen
            ? 'admin.events.settings.registrationOpened'
            : 'admin.events.settings.registrationClosed',
        ),
      );
    } catch (error) {
      show(describeError(t, error), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /**
   * Asks the server what deleting would remove: without `confirm`, an event with registrations
   * answers 409 with the counts, which the dialog then shows (Req 2.4).
   */
  const askDelete = async () => {
    setBusy(true);
    try {
      if (event.registrationCount > 0) {
        await api.events.delete(event.id);
        // No registration was left: the event is gone, nothing needed a confirmation.
        goToList();
        return;
      }
      setDeleteAsk({ registrationCount: 0, timeRecordCount: 0 });
    } catch (error) {
      if (isApiError(error) && error.code === 'confirmation_required') {
        setDeleteAsk({
          registrationCount: countOf(error, 'registrationCount') ?? event.registrationCount,
          timeRecordCount: countOf(error, 'timeRecordCount') ?? 0,
        });
      } else {
        show(describeError(t, error), { variant: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  const goToList = () => {
    void navigate('/admin', { replace: true, state: { notice: 'deleted', name: event.name } });
  };

  const confirmDelete = async () => {
    const asked = deleteAsk;
    if (asked === null) return;
    setBusy(true);
    try {
      await api.events.delete(event.id, asked.registrationCount > 0 ? { confirm: true } : {});
      setDeleteAsk(null);
      goToList();
    } catch (error) {
      setDeleteAsk(null);
      show(describeError(t, error), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const askAnonymize = async () => {
    setBusy(true);
    try {
      await api.privacy.anonymizeEvent(event.id);
    } catch (error) {
      if (isApiError(error) && error.code === 'confirmation_required') {
        setAnonymizeAsk(countOf(error, 'registrationCount') ?? event.registrationCount);
      } else {
        show(describeError(t, error), { variant: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  const confirmAnonymize = async () => {
    setBusy(true);
    try {
      const result = await api.privacy.anonymizeEvent(event.id, { confirm: true });
      setAnonymizeAsk(null);
      show(t('admin.events.settings.anonymized', { count: result.anonymized }));
      await refresh();
    } catch (error) {
      setAnonymizeAsk(null);
      show(describeError(t, error), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <h1>{t('admin.events.settings.title')}</h1>
      {passed?.notice === 'created' ? (
        <Alert variant="success">{t('admin.events.settings.created')}</Alert>
      ) : null}
      {passed?.notice === 'cloned' ? (
        <Alert variant="success">{t('admin.events.settings.cloned')}</Alert>
      ) : null}
      {passed?.notice === 'imported' ? (
        <Alert variant="success">
          {t('admin.events.settings.imported', {
            registrations: format.number(passed.counts.registrations),
            ageGroups: format.number(passed.counts.ageGroups),
            timeRecords: format.number(passed.counts.timeRecords),
          })}{' '}
          {passed.unpublished ? t('admin.events.settings.importedUnpublished') : null}
        </Alert>
      ) : null}
      {notice}

      <section className="stack" aria-labelledby={`${headings}-registration`}>
        <h2 id={`${headings}-registration`}>{t('admin.events.settings.registrationHeading')}</h2>
        <p>
          {t(
            event.registrationOpen
              ? 'admin.events.settings.registrationStatusOpen'
              : 'admin.events.settings.registrationStatusClosed',
          )}
        </p>
        {event.registrationOpen && deadlinePassed ? (
          <Alert variant="warning">
            {t('admin.events.settings.deadlinePassed', {
              deadline: format.dateTime(event.registrationDeadline),
            })}
          </Alert>
        ) : null}
        {event.registrationOpen && limitReached ? (
          <Alert variant="warning">{t('admin.events.settings.limitReached')}</Alert>
        ) : null}
        <div>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              void toggleRegistration();
            }}
          >
            {t(
              event.registrationOpen
                ? 'admin.events.settings.closeRegistration'
                : 'admin.events.settings.openRegistration',
            )}
          </Button>
        </div>
        <div className="admin-toolbar admin-toolbar--wrap">
          <p>
            {t('admin.events.settings.formAddress')}{' '}
            <Link to={`/events/${encodeURIComponent(event.id)}/register`}>{registrationUrl}</Link>
          </p>
          <CopyButton value={registrationUrl} />
        </div>
        <div className="admin-toolbar admin-toolbar--wrap">
          <p>
            {t('admin.events.settings.resultsAddress')} <Link to={resultsPath}>{resultsUrl}</Link>
          </p>
          <CopyButton value={resultsUrl} />
        </div>
        {event.resultsPublished ? null : <p>{t('admin.events.settings.resultsNotPublished')}</p>}
      </section>

      <section className="stack" aria-labelledby={`${headings}-form`}>
        <h2 id={`${headings}-form`}>{t('admin.events.settings.formHeading')}</h2>
        <EventForm
          mode="edit"
          event={event}
          onSaved={(saved) => {
            update(saved);
            show(t('admin.events.settings.saved'));
          }}
        />
      </section>

      <section className="stack" aria-labelledby={`${headings}-export`}>
        <h2 id={`${headings}-export`}>{t('admin.events.settings.exportHeading')}</h2>
        <p>{t('admin.events.settings.exportText')}</p>
        <DownloadButton
          fallbackName={`event-${event.id}.json`}
          load={() => api.events.exportJson(event.id)}
        >
          {t('admin.events.settings.exportJson')}
        </DownloadButton>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            void cloneEvent();
          }}
        >
          {t('admin.events.settings.clone')}
        </Button>
      </section>

      <section className="stack admin-danger" aria-labelledby={`${headings}-danger`}>
        <h2 id={`${headings}-danger`}>{t('admin.events.settings.dangerHeading')}</h2>
        {auth.hasRole('administrator') ? (
          <div className="stack">
            <p>{t('admin.events.settings.anonymizeText')}</p>
            <div>
              <Button
                variant="danger-outline"
                disabled={busy}
                onClick={() => {
                  void askAnonymize();
                }}
              >
                {t('admin.events.settings.anonymize')}
              </Button>
            </div>
          </div>
        ) : null}
        <div className="stack">
          <p>{t('admin.events.settings.deleteText')}</p>
          <div>
            <Button
              variant="danger-outline"
              disabled={busy}
              onClick={() => {
                void askDelete();
              }}
            >
              {t('admin.events.settings.delete')}
            </Button>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={deleteAsk !== null}
        title={t('admin.events.settings.deleteTitle', { name: event.name })}
        confirmLabel={t('admin.events.settings.deleteConfirm')}
        danger
        onConfirm={() => {
          void confirmDelete();
        }}
        onCancel={() => {
          setDeleteAsk(null);
        }}
      >
        {deleteAsk !== null && deleteAsk.registrationCount > 0 ? (
          <>
            <p>{t('admin.events.settings.deleteWillRemove')}</p>
            <ul>
              <li>
                {t('admin.events.settings.deleteRegistrations', {
                  count: deleteAsk.registrationCount,
                })}
              </li>
              <li>
                {t('admin.events.settings.deleteTimeRecords', { count: deleteAsk.timeRecordCount })}
              </li>
            </ul>
            <p>{t('admin.events.settings.deleteIrreversible')}</p>
          </>
        ) : (
          <p>{t('admin.events.settings.deleteEmpty')}</p>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={anonymizeAsk !== null}
        title={t('admin.events.settings.anonymizeTitle')}
        confirmLabel={t('admin.events.settings.anonymizeConfirm')}
        danger
        onConfirm={() => {
          void confirmAnonymize();
        }}
        onCancel={() => {
          setAnonymizeAsk(null);
        }}
      >
        <p>{t('admin.events.settings.anonymizeBody', { count: anonymizeAsk ?? 0 })}</p>
        <p>{t('admin.events.settings.anonymizeIrreversible')}</p>
      </ConfirmDialog>
    </div>
  );
}
