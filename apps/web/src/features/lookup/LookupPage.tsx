/**
 * The public participant lookup (roadmap 1.5): start number plus birth year — the year is the
 * privacy factor, so only the person (or someone who knows it) sees the rank and time — with a
 * link to the certificate. A QR code on a certificate or start-number card opens this page with
 * the start number already filled in.
 */
import { useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { isApiError, useApi, type ParticipantLookup } from '../../api';
import { Alert, Button, TextField } from '../../components';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n, type MessageKey } from '../../i18n';
import { DownloadButton } from '../admin/lib/download';
import { AccessPasswordForm } from '../results/AccessPasswordForm';
import './lookup.css';

type LookupState =
  | { kind: 'idle' }
  | { kind: 'busy' }
  /** Wrong number, wrong year or unpublished results all look the same (Req 8.3 by analogy). */
  | { kind: 'not-found' }
  /** The event shows its results only with the access password (Req 8.1). */
  | { kind: 'password' }
  | { kind: 'blocked' }
  | { kind: 'error'; error: unknown }
  | { kind: 'found'; result: ParticipantLookup };

export default function LookupPage() {
  const { eventId = '' } = useParams();
  const [params] = useSearchParams();
  const { t } = useI18n();
  const api = useApi();
  const [startNumber, setStartNumber] = useState(() => params.get('startNumber') ?? '');
  const [birthYear, setBirthYear] = useState('');
  const [state, setState] = useState<LookupState>({ kind: 'idle' });
  usePageTitle(t('lookup.title'));

  const lookup = async (event: FormEvent) => {
    event.preventDefault();
    const number = Number(startNumber.trim());
    const year = birthYear.trim();
    if (!Number.isInteger(number) || number < 1 || !/^\d{4}$/.test(year)) {
      setState({ kind: 'not-found' });
      return;
    }
    setState({ kind: 'busy' });
    try {
      setState({
        kind: 'found',
        result: await api.public.lookup(eventId, { startNumber: number, birthYear: year }),
      });
    } catch (error) {
      if (isApiError(error) && error.status === 401) setState({ kind: 'password' });
      else if (isApiError(error) && error.status === 429) setState({ kind: 'blocked' });
      else if (isApiError(error) && error.status === 404) setState({ kind: 'not-found' });
      else setState({ kind: 'error', error });
    }
  };

  return (
    <div className="lookup stack">
      <h1>{t('lookup.title')}</h1>

      <form
        className="lookup__form stack"
        noValidate
        onSubmit={(submitted) => void lookup(submitted)}
      >
        <p>{t('lookup.intro')}</p>
        <TextField
          label={t('lookup.startNumber')}
          value={startNumber}
          onChange={(changed) => setStartNumber(changed.target.value)}
          inputMode="numeric"
          autoComplete="off"
          required
        />
        <TextField
          label={t('lookup.birthYear')}
          hint={t('lookup.birthYearHint')}
          value={birthYear}
          onChange={(changed) => setBirthYear(changed.target.value)}
          inputMode="numeric"
          autoComplete="off"
          required
        />
        <div>
          <Button type="submit" disabled={state.kind === 'busy'}>
            {t('lookup.submit')}
          </Button>
        </div>
      </form>

      {state.kind === 'not-found' ? <Alert variant="warning">{t('lookup.notFound')}</Alert> : null}
      {state.kind === 'blocked' ? <Alert variant="error">{t('lookup.blocked')}</Alert> : null}
      {state.kind === 'error' ? (
        <Alert variant="error">{describeError(t, state.error)}</Alert>
      ) : null}
      {state.kind === 'password' ? (
        <AccessPasswordForm
          eventId={eventId}
          onGranted={() => {
            setState({ kind: 'idle' });
          }}
          intro={t('lookup.passwordIntro')}
        />
      ) : null}

      {state.kind === 'found' ? <Result result={state.result} /> : null}
    </div>
  );
}

function Result({ result }: { result: ParticipantLookup }) {
  const { t } = useI18n();
  const api = useApi();
  const { eventId = '' } = useParams();
  return (
    <section className="lookup__result stack" aria-labelledby="lookup-result-heading">
      <h2 id="lookup-result-heading">{result.name}</h2>
      <dl className="lookup__facts">
        <div>
          <dt>{t('lookup.startNumber')}</dt>
          <dd>{result.startNumber}</dd>
        </div>
        <div>
          <dt>{t('lookup.rank')}</dt>
          <dd>{result.rank === undefined ? '–' : result.rank}</dd>
        </div>
        {result.ageGroup === undefined ? null : (
          <div>
            <dt>{t('lookup.ageGroup')}</dt>
            <dd>
              {result.ageGroup}
              {result.ageGroupRank === undefined ? '' : ` (${result.ageGroupRank})`}
            </dd>
          </div>
        )}
        <div>
          <dt>{t('lookup.time')}</dt>
          <dd>{result.time ?? t(`enums.resultStatuses.${result.status}` as MessageKey)}</dd>
        </div>
      </dl>
      {result.certificateAvailable ? (
        <DownloadButton
          variant="secondary"
          fallbackName={`certificate-${result.registrationId}.pdf`}
          load={() => api.public.certificate(eventId, result.registrationId)}
        >
          {t('lookup.certificate')}
        </DownloadButton>
      ) : null}
    </section>
  );
}
