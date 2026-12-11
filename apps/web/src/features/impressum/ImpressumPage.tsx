import { useEffect, useState } from 'react';
import { useApi, type AppMeta, type LegalNotice } from '../../api';
import { Alert } from '../../components/Alert';
import { Loading } from '../../components/Loading';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import './impressum.css';

/**
 * `/impressum`: the legal notice of the operator of this instance (§ 5 DDG, § 18 (2) MStV).
 * The details come from the `LEGAL_*` environment variables through `GET /api/meta`; without
 * them the page says that the notice is not configured instead of showing an invalid one.
 */
export default function ImpressumPage() {
  const { t, locale } = useI18n();
  const api = useApi();
  usePageTitle(t('impressum.title'));

  const [meta, setMeta] = useState<AppMeta>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    void api
      .meta()
      .then((loaded) => {
        if (!active) return;
        setMeta(loaded);
        setError(undefined);
      })
      .catch((failure: unknown) => {
        if (active) setError(describeError(t, failure));
      });
    return () => {
      active = false;
    };
  }, [api, t]);

  return (
    <article className="impressum stack">
      <header className="impressum__header">
        <h1>{t('impressum.title')}</h1>
        <p className="impressum__lead">{t('impressum.lead')}</p>
      </header>

      {error !== undefined ? (
        <section aria-labelledby="impressum-error">
          <h2 id="impressum-error">{t('impressum.loadErrorTitle')}</h2>
          <Alert variant="error">{error}</Alert>
        </section>
      ) : meta === undefined ? (
        <Loading />
      ) : meta.legal === null ? (
        <section aria-labelledby="impressum-not-configured">
          <h2 id="impressum-not-configured">{t('impressum.notConfiguredTitle')}</h2>
          <Alert variant="info">{t('impressum.notConfiguredText')}</Alert>
        </section>
      ) : (
        <LegalNoticeDetails legal={meta.legal} />
      )}

      {locale === 'de' ? null : <p className="impressum__note">{t('impressum.bindingNote')}</p>}
    </article>
  );
}

function LegalNoticeDetails({ legal }: { legal: LegalNotice }) {
  const { t } = useI18n();
  const hasRegister = legal.registerCourt !== undefined || legal.registerNumber !== undefined;
  const responsible = legal.responsiblePerson ?? legal.providerName;

  return (
    <>
      <section className="impressum__section" aria-labelledby="impressum-provider">
        <h2 id="impressum-provider">{t('impressum.providerHeading')}</h2>
        <address className="impressum__address">
          <strong>{legal.providerName}</strong>
          {legal.representedBy === undefined ? null : (
            <>
              <br />
              {t('impressum.representedBy')} {legal.representedBy}
            </>
          )}
          <br />
          {legal.street}
          <br />
          {legal.postalCode} {legal.city}
          <br />
          {legal.country}
        </address>
      </section>

      <section className="impressum__section" aria-labelledby="impressum-contact">
        <h2 id="impressum-contact">{t('impressum.contactHeading')}</h2>
        <dl className="impressum__details">
          <dt>{t('impressum.email')}</dt>
          <dd>
            <a href={`mailto:${legal.email}`}>{legal.email}</a>
          </dd>
          {legal.phone === undefined ? null : (
            <>
              <dt>{t('impressum.phone')}</dt>
              <dd>
                <a href={`tel:${legal.phone.replace(/[^+\d]/g, '')}`}>{legal.phone}</a>
              </dd>
            </>
          )}
        </dl>
      </section>

      {hasRegister ? (
        <section className="impressum__section" aria-labelledby="impressum-register">
          <h2 id="impressum-register">{t('impressum.registerHeading')}</h2>
          <dl className="impressum__details">
            {legal.registerCourt === undefined ? null : (
              <>
                <dt>{t('impressum.registerCourt')}</dt>
                <dd>{legal.registerCourt}</dd>
              </>
            )}
            {legal.registerNumber === undefined ? null : (
              <>
                <dt>{t('impressum.registerNumber')}</dt>
                <dd>{legal.registerNumber}</dd>
              </>
            )}
          </dl>
        </section>
      ) : null}

      {legal.vatId === undefined ? null : (
        <section className="impressum__section" aria-labelledby="impressum-vat-id">
          <h2 id="impressum-vat-id">{t('impressum.vatIdHeading')}</h2>
          <p>{t('impressum.vatIdText', { id: legal.vatId })}</p>
        </section>
      )}

      <section className="impressum__section" aria-labelledby="impressum-responsible">
        <h2 id="impressum-responsible">{t('impressum.responsibleHeading')}</h2>
        <p>{t('impressum.responsibleText')}</p>
        <p className="impressum__address">
          {responsible}
          <br />
          {legal.street}
          <br />
          {legal.postalCode} {legal.city}
        </p>
      </section>

      {legal.supervisoryAuthority === undefined ? null : (
        <section className="impressum__section" aria-labelledby="impressum-authority">
          <h2 id="impressum-authority">{t('impressum.supervisoryHeading')}</h2>
          <p>{legal.supervisoryAuthority}</p>
        </section>
      )}

      {legal.disputeStatement === undefined ? null : (
        <section className="impressum__section" aria-labelledby="impressum-dispute">
          <h2 id="impressum-dispute">{t('impressum.disputeHeading')}</h2>
          <p>{legal.disputeStatement}</p>
        </section>
      )}
    </>
  );
}
