import { useId, useState, type FormEvent } from 'react';
import {
  isApiError,
  useApi,
  type GenerateStartListInput,
  type RegistrationView,
} from '../../../api';
import { Button, LinkButton } from '../../../components/Button';
import { EmptyState } from '../../../components/EmptyState';
import { SkeletonRows } from '../../../components/Skeleton';
import { ErrorSummary } from '../../../components/ErrorSummary';
import { Select } from '../../../components/Select';
import { TextField } from '../../../components/TextField';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import { useEvent } from '../events/event-context';
import { fromLocalInputValue } from '../lib/datetime';
import { serverProblems, summaryItems, type FieldErrors } from '../lib/field-errors';
import { useNotice } from '../lib/notice';
import { msToSecondsText, parseDecimal, parseWholeNumber } from '../lib/numbers';
import { LoadBoundary, useLoad } from '../lib/use-load';
import { ManualOrder } from './ManualOrder';
import { StartListTable } from './StartListTable';

const ORDERS = ['random', 'registration_time', 'manual'] as const;
type Order = (typeof ORDERS)[number];

/** The server calls the interval "startInterval", the form calls it "interval". */
const FORM_FIELD: Readonly<Record<string, string>> = { startInterval: 'interval' };

/** A registration waits for its start number and start time while it lacks either. */
const isPending = (registration: RegistrationView): boolean =>
  registration.startNumber === undefined || registration.startTime === undefined;

/**
 * `/admin/events/:eventId/start-list`: generates the start list and regenerates it. Only
 * registrations without start number and start time receive one; existing assignments stay
 * (Req 2.6, 4.4, 4.8, 4.9). Links to the print view (Req 4.7).
 */
export default function StartListPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const { event, refresh } = useEvent();
  const { notice, show } = useNotice();
  const prefix = useId();
  const idOf = (field: string) => `${prefix}-${field}`;
  usePageTitle(`${t('admin.startList.title')} – ${event.name}`);
  const { state, reload } = useLoad(`start-list:${event.id}`, async () => ({
    registrations: (await api.registrations.list(event.id)).registrations,
    groups: await api.ageGroups.list(event.id),
  }));

  const [order, setOrder] = useState<Order>('random');
  const [firstStartTime, setFirstStartTime] = useState('');
  const [firstStartNumber, setFirstStartNumber] = useState('');
  const [intervalText, setIntervalText] = useState(
    event.startInterval === undefined ? '' : msToSecondsText(event.startInterval),
  );
  const [manualOrder, setManualOrder] = useState<string[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [general, setGeneral] = useState<string[]>([]);
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);

  const labels = {
    firstStartTime: t('admin.startList.form.firstStartTime'),
    firstStartNumber: t('admin.startList.form.firstStartNumber'),
    interval: t('admin.startList.form.interval'),
  };

  const submit = async (submitted: FormEvent, registrations: readonly RegistrationView[]) => {
    submitted.preventDefault();
    setAttempts((n) => n + 1);
    const found: Record<string, string> = {};
    const anyAssigned = registrations.some((r) => !isPending(r));
    const startTime = fromLocalInputValue(firstStartTime);
    if (firstStartTime !== '' && startTime === undefined) {
      found['firstStartTime'] = t('admin.common.fieldErrors.dateTime');
    } else if (startTime === undefined && !anyAssigned) {
      found['firstStartTime'] = t('admin.startList.form.firstStartTimeRequired');
    }
    if (firstStartNumber.trim() !== '') {
      const number = parseWholeNumber(firstStartNumber);
      if (number === undefined) found['firstStartNumber'] = t('admin.common.fieldErrors.integer');
      else if (number < 1)
        found['firstStartNumber'] = t('admin.common.fieldErrors.min', { min: 1 });
    }
    const seconds = intervalText.trim() === '' ? undefined : parseDecimal(intervalText);
    if (intervalText.trim() !== '' && (seconds === undefined || Math.round(seconds * 1000) < 1)) {
      found['interval'] = t('admin.common.fieldErrors.positive');
    } else if (seconds === undefined && event.startInterval === undefined) {
      found['interval'] = t('admin.startList.form.intervalRequired');
    }
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setGeneral([]);
      return;
    }
    setErrors({});
    setGeneral([]);

    const input: GenerateStartListInput = {
      order,
      ...(startTime !== undefined ? { firstStartTime: startTime } : {}),
      ...(firstStartNumber.trim() !== ''
        ? { firstStartNumber: parseWholeNumber(firstStartNumber) ?? 1 }
        : {}),
      ...(seconds !== undefined ? { startInterval: Math.round(seconds * 1000) } : {}),
      ...(order === 'manual' ? { manualOrder } : {}),
    };
    setBusy(true);
    try {
      const result = await api.startList.generate(event.id, input);
      show(t('admin.startList.generated', { count: result.assigned }));
      await Promise.all([reload(), refresh()]);
    } catch (error) {
      if (isApiError(error) && error.code === 'start_interval_required') {
        setErrors({ interval: describeError(t, error) });
      } else if (isApiError(error) && error.code === 'first_start_time_required') {
        setErrors({ firstStartTime: describeError(t, error) });
      } else {
        // Validation errors name the invalid input (e.g. "startInterval", "firstStartNumber").
        const problems = serverProblems(t, error);
        setErrors(
          Object.fromEntries(
            Object.entries(problems.fields).map(([field, message]) => [
              FORM_FIELD[field] ?? field,
              message,
            ]),
          ),
        );
        setGeneral(problems.general);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <h1>{t('admin.startList.title')}</h1>
      {notice}
      <LoadBoundary
        state={state}
        onRetry={() => void reload()}
        skeleton={<SkeletonRows rows={3} />}
      >
        {({ registrations, groups }) => {
          const pending = registrations.filter(isPending);
          const assigned = registrations.length - pending.length;
          return (
            <>
              <p>
                {t('admin.startList.summary', {
                  assigned: format.number(assigned),
                  count: registrations.length,
                })}
              </p>

              <section className="stack" aria-labelledby={idOf('generate')}>
                <h2 id={idOf('generate')}>
                  {t(
                    assigned === 0
                      ? 'admin.startList.generateHeading'
                      : 'admin.startList.regenerateHeading',
                  )}
                </h2>
                <p>{t('admin.startList.generateText')}</p>
                {pending.length === 0 ? (
                  registrations.length === 0 ? (
                    <EmptyState title={t('admin.startList.noRegistrations')} />
                  ) : (
                    <p>{t('admin.startList.nothingPending')}</p>
                  )
                ) : (
                  <form
                    className="admin-form stack"
                    noValidate
                    onSubmit={(submitted) => {
                      void submit(submitted, registrations);
                    }}
                  >
                    <ErrorSummary
                      errors={summaryItems(errors, labels, idOf, general)}
                      focusKey={attempts}
                    />
                    <Select
                      id={idOf('order')}
                      label={t('admin.startList.form.order')}
                      value={order}
                      options={ORDERS.map((value) => ({
                        value,
                        label: t(`admin.startList.orders.${value}`),
                      }))}
                      onChange={(changed) => {
                        setOrder(changed.target.value as Order);
                      }}
                    />
                    {order === 'manual' ? (
                      <div className="stack">
                        <p>{t('admin.startList.manual.intro')}</p>
                        <ManualOrder registrations={pending} onChange={setManualOrder} />
                      </div>
                    ) : null}
                    <TextField
                      id={idOf('firstStartTime')}
                      type="datetime-local"
                      step={1}
                      label={labels.firstStartTime}
                      required={registrations.every(isPending)}
                      hint={t('admin.startList.form.firstStartTimeHint')}
                      value={firstStartTime}
                      error={errors['firstStartTime']}
                      onChange={(changed) => {
                        setFirstStartTime(changed.target.value);
                      }}
                    />
                    <TextField
                      id={idOf('interval')}
                      inputMode="decimal"
                      autoComplete="off"
                      label={labels.interval}
                      required={event.startInterval === undefined}
                      hint={t('admin.startList.form.intervalHint')}
                      value={intervalText}
                      error={errors['interval']}
                      onChange={(changed) => {
                        setIntervalText(changed.target.value);
                      }}
                    />
                    <TextField
                      id={idOf('firstStartNumber')}
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      label={labels.firstStartNumber}
                      hint={t('admin.startList.form.firstStartNumberHint')}
                      value={firstStartNumber}
                      error={errors['firstStartNumber']}
                      onChange={(changed) => {
                        setFirstStartNumber(changed.target.value);
                      }}
                    />
                    <div>
                      {/* What the button will do, before it is pressed. */}
                      <p className="admin-start-list__preview">
                        {t('admin.startList.form.preview', { count: pending.length })}
                      </p>
                      <Button type="submit" disabled={busy}>
                        {t(
                          assigned === 0
                            ? 'admin.startList.form.generate'
                            : 'admin.startList.form.regenerate',
                        )}
                      </Button>
                    </div>
                  </form>
                )}
              </section>

              <section className="stack" aria-labelledby={idOf('list')}>
                <div className="admin-toolbar">
                  <h2 id={idOf('list')}>{t('admin.startList.listHeading')}</h2>
                  <LinkButton
                    variant="secondary"
                    to={`/events/${encodeURIComponent(event.id)}/timekeeping`}
                  >
                    {t('admin.startList.openTimekeeping')}
                  </LinkButton>
                  <LinkButton
                    variant="secondary"
                    to={`/admin/events/${encodeURIComponent(event.id)}/start-list/print`}
                  >
                    {t('admin.startList.openPrint')}
                  </LinkButton>
                </div>
                <StartListTable
                  registrations={registrations}
                  groups={groups}
                  caption={t('admin.startList.caption')}
                  captionHidden
                />
              </section>
            </>
          );
        }}
      </LoadBoundary>
    </div>
  );
}
