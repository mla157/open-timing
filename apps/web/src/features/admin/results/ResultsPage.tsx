import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useApi, type EventView } from '../../../api';
import { Button, LinkButton } from '../../../components/Button';
import { Checkbox } from '../../../components/Checkbox';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { CopyButton } from '../../../components/CopyButton';
import { ErrorSummary } from '../../../components/ErrorSummary';
import { TextField } from '../../../components/TextField';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import { useEvent } from '../events/event-context';
import { DownloadButton } from '../lib/download';
import { serverProblems } from '../lib/field-errors';
import { useNotice, type NoticeOptions } from '../lib/notice';

const ACCESS_PASSWORD_MIN_LENGTH = 4;
const ACCESS_PASSWORD_MAX_LENGTH = 256;

/**
 * `/admin/events/:eventId/results`: publish and unpublish the results (Req 7.4, 7.5), the display
 * of abbreviated names (Req 7.9), the access password (Req 8.1, 8.5, 8.6) and the result exports
 * (Req 7.7).
 */
export default function ResultsPage() {
  const { t, locale } = useI18n();
  const api = useApi();
  const { event, update } = useEvent();
  const { notice, show } = useNotice();
  const prefix = useId();
  usePageTitle(`${t('admin.results.title')} – ${event.name}`);
  const [busy, setBusy] = useState(false);
  const [unpublishAsk, setUnpublishAsk] = useState(false);
  const [removeAsk, setRemoveAsk] = useState(false);
  const [notifyAsk, setNotifyAsk] = useState(false);
  const [abbreviate, setAbbreviate] = useState(event.abbreviateNames === true);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string>();
  const [attempts, setAttempts] = useState(0);

  const publicPath = `/events/${encodeURIComponent(event.id)}/results`;
  const publicUrl = `${window.location.origin}${publicPath}`;
  const scoreboardPath = `/events/${encodeURIComponent(event.id)}/scoreboard`;

  /** Runs one change of the event and shows its outcome. */
  const run = async (
    action: () => Promise<EventView>,
    success: string,
    options: NoticeOptions = {},
  ) => {
    setBusy(true);
    try {
      update(await action());
      show(success, options);
      return true;
    } catch (error) {
      show(describeError(t, error), { ...options, variant: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveAbbreviate = (submitted: FormEvent) => {
    submitted.preventDefault();
    void run(
      () => api.events.update(event.id, { abbreviateNames: abbreviate }),
      t('admin.results.abbreviateSaved'),
    );
  };

  const savePassword = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setAttempts((n) => n + 1);
    if (password.length < ACCESS_PASSWORD_MIN_LENGTH) {
      setPasswordError(t('admin.common.fieldErrors.tooShort', { min: ACCESS_PASSWORD_MIN_LENGTH }));
      return;
    }
    if (password.length > ACCESS_PASSWORD_MAX_LENGTH) {
      setPasswordError(t('admin.common.fieldErrors.tooLong', { max: ACCESS_PASSWORD_MAX_LENGTH }));
      return;
    }
    setPasswordError(undefined);
    setBusy(true);
    try {
      update(await api.results.setAccessPassword(event.id, password));
      setPassword('');
      show(t('admin.results.passwordSaved'));
    } catch (error) {
      const problems = serverProblems(t, error);
      setPasswordError(problems.fields['password'] ?? problems.general[0]);
    } finally {
      setBusy(false);
    }
  };

  const passwordId = `${prefix}-password`;
  const passwordLabel = t(
    event.hasAccessPassword ? 'admin.results.passwordNew' : 'admin.results.password',
  );

  /** Emails the results link; the counts are shown whether some mails failed. */
  const notify = async () => {
    setBusy(true);
    try {
      const outcome = await api.results.notify(event.id);
      show(
        t('admin.results.notifySent', {
          sent: outcome.sent,
          skipped: outcome.skipped,
          failed: outcome.failed,
        }),
        { variant: outcome.failed > 0 ? 'warning' : 'success' },
      );
    } catch (error) {
      show(describeError(t, error), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <h1>{t('admin.results.title')}</h1>
      {notice}

      <section className="stack" aria-labelledby={`${prefix}-publish`}>
        <h2 id={`${prefix}-publish`}>{t('admin.results.publishHeading')}</h2>
        <p>
          {t(
            event.resultsPublished
              ? 'admin.results.statusPublished'
              : 'admin.results.statusUnpublished',
          )}
        </p>
        <div className="admin-toolbar admin-toolbar--wrap">
          <p>
            {t('admin.results.publicAddress')} <Link to={publicPath}>{publicUrl}</Link>
          </p>
          <CopyButton value={publicUrl} />
        </div>
        <div>
          {event.resultsPublished ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setUnpublishAsk(true);
              }}
            >
              {t('admin.results.unpublish')}
            </Button>
          ) : (
            <Button
              disabled={busy}
              onClick={() => {
                void run(() => api.results.publish(event.id), t('admin.results.published'));
              }}
            >
              {t('admin.results.publish')}
            </Button>
          )}
          <LinkButton variant="secondary" to={scoreboardPath}>
            {t('admin.results.openScoreboard')}
          </LinkButton>
        </div>
      </section>

      <section className="stack" aria-labelledby={`${prefix}-display`}>
        <h2 id={`${prefix}-display`}>{t('admin.results.displayHeading')}</h2>
        <form className="stack" onSubmit={saveAbbreviate}>
          <Checkbox
            label={t('admin.results.abbreviate')}
            hint={t('admin.results.abbreviateHint')}
            checked={abbreviate}
            onChange={(changed) => {
              setAbbreviate(changed.target.checked);
            }}
          />
          <div>
            <Button type="submit" variant="secondary" disabled={busy}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </section>

      <section className="stack" aria-labelledby={`${prefix}-access`}>
        <h2 id={`${prefix}-access`}>{t('admin.results.accessHeading')}</h2>
        <p>
          {t(
            event.hasAccessPassword ? 'admin.results.accessActive' : 'admin.results.accessInactive',
          )}
        </p>
        <form
          className="admin-form stack"
          noValidate
          onSubmit={(submitted) => {
            void savePassword(submitted);
          }}
        >
          <ErrorSummary
            errors={
              passwordError === undefined
                ? []
                : [
                    {
                      targetId: passwordId,
                      message: `${passwordLabel}: ${passwordError}`,
                    },
                  ]
            }
            focusKey={attempts}
          />
          <TextField
            id={passwordId}
            type="password"
            autoComplete="new-password"
            label={passwordLabel}
            hint={t('admin.results.passwordHint', { min: ACCESS_PASSWORD_MIN_LENGTH })}
            value={password}
            error={passwordError}
            onChange={(changed) => {
              setPassword(changed.target.value);
            }}
          />
          <div className="admin-toolbar admin-toolbar--wrap">
            <Button type="submit" variant="secondary" disabled={busy}>
              {t(
                event.hasAccessPassword
                  ? 'admin.results.passwordChange'
                  : 'admin.results.passwordSet',
              )}
            </Button>
            {event.hasAccessPassword ? (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setRemoveAsk(true);
                }}
              >
                {t('admin.results.passwordRemove')}
              </Button>
            ) : null}
          </div>
        </form>
      </section>

      <section className="stack" aria-labelledby={`${prefix}-export`}>
        <h2 id={`${prefix}-export`}>{t('admin.results.exportHeading')}</h2>
        <p>
          {t('admin.results.exportText', {
            resolution: t(`enums.timeResolutions.${event.timeResolution}`),
          })}
        </p>
        <div className="admin-toolbar admin-toolbar--wrap">
          <DownloadButton
            fallbackName={`results-${event.id}.csv`}
            load={() => api.results.exportCsv(event.id, locale)}
          >
            {t('admin.results.exportCsv')}
          </DownloadButton>
          <DownloadButton
            fallbackName={`results-${event.id}.pdf`}
            load={() => api.results.exportPdf(event.id, locale)}
          >
            {t('admin.results.exportPdf')}
          </DownloadButton>
          <DownloadButton
            fallbackName={`results-${event.id}.xlsx`}
            load={() => api.results.exportExcel(event.id, locale)}
          >
            {t('admin.results.exportExcel')}
          </DownloadButton>
        </div>
      </section>

      <section className="stack" aria-labelledby={`${prefix}-notify`}>
        <h2 id={`${prefix}-notify`}>{t('admin.results.notifyHeading')}</h2>
        <p>{t('admin.results.notifyText')}</p>
        {event.resultsPublished ? null : <p>{t('admin.results.notifyUnpublished')}</p>}
        <div>
          <Button
            variant="secondary"
            disabled={busy || !event.resultsPublished}
            onClick={() => {
              setNotifyAsk(true);
            }}
          >
            {t('admin.results.notifyAction')}
          </Button>
        </div>
      </section>

      <ConfirmDialog
        open={unpublishAsk}
        title={t('admin.results.unpublishTitle')}
        confirmLabel={t('admin.results.unpublish')}
        onConfirm={() => {
          setUnpublishAsk(false);
          void run(() => api.results.unpublish(event.id), t('admin.results.unpublished'));
        }}
        onCancel={() => {
          setUnpublishAsk(false);
        }}
      >
        <p>{t('admin.results.unpublishBody')}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={removeAsk}
        title={t('admin.results.passwordRemoveTitle')}
        confirmLabel={t('admin.results.passwordRemove')}
        danger
        onConfirm={() => {
          setRemoveAsk(false);
          void run(
            () => api.results.removeAccessPassword(event.id),
            t('admin.results.passwordRemoved'),
            // The button that opened the dialog is gone afterwards.
            { focus: true },
          );
        }}
        onCancel={() => {
          setRemoveAsk(false);
        }}
      >
        <p>{t('admin.results.passwordRemoveBody')}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={notifyAsk}
        title={t('admin.results.notifyAskTitle')}
        confirmLabel={t('admin.results.notifyAction')}
        onConfirm={() => {
          setNotifyAsk(false);
          void notify();
        }}
        onCancel={() => {
          setNotifyAsk(false);
        }}
      >
        <p>{t('admin.results.notifyAskBody')}</p>
      </ConfirmDialog>
    </div>
  );
}
