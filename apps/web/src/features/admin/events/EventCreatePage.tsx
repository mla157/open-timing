import { useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApi, type EventTemplate } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { Select } from '../../../components/Select';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import { EventForm } from './EventForm';
import { valuesFromTemplate } from './event-values';
import type { EventPageState } from './router-state';

/**
 * `/admin/events/new`: the form for a new event (Req 2.1). A saved event template can pre-fill
 * the form; its age groups are created together with the event by the server (roadmap 4.6).
 */
export default function EventCreatePage() {
  const { t } = useI18n();
  const api = useApi();
  const navigate = useNavigate();
  const headingId = useId();
  usePageTitle(t('admin.events.create.title'));

  const [templates, setTemplates] = useState<EventTemplate[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [applied, setApplied] = useState<EventTemplate>();
  const [formKey, setFormKey] = useState(0);
  const [deleteAsk, setDeleteAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    api.eventTemplates.list().then(
      (list) => {
        if (active) setTemplates(list);
      },
      // The picker is optional; without it the event is created from an empty form.
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [api]);

  const apply = () => {
    const template = templates.find((entry) => entry.id === templateId);
    if (template === undefined) return;
    setApplied(template);
    // Remounts the form so it starts from the template's values.
    setFormKey((key) => key + 1);
  };

  const remove = async () => {
    const template = templates.find((entry) => entry.id === templateId);
    if (template === undefined) return;
    setBusy(true);
    try {
      await api.eventTemplates.delete(template.id);
      setTemplates((list) => list.filter((entry) => entry.id !== template.id));
      if (applied?.id === template.id) {
        setApplied(undefined);
        setFormKey((key) => key + 1);
      }
      setTemplateId('');
      setDeleteAsk(false);
    } catch (failure) {
      setError(describeError(t, failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <p className="admin-crumb">
        <Link to="/admin">{t('admin.events.backToList')}</Link>
      </p>
      <h1>{t('admin.events.create.title')}</h1>
      {error !== undefined ? <Alert variant="error">{error}</Alert> : null}

      <section className="stack" aria-labelledby={headingId}>
        <h2 id={headingId}>{t('admin.events.template.heading')}</h2>
        <p>{t('admin.events.template.text')}</p>
        <div className="admin-inline-form">
          <Select
            label={t('admin.events.template.label')}
            placeholder={t('admin.events.template.placeholder')}
            options={templates.map((template) => ({
              value: template.id,
              label: template.name,
            }))}
            value={templateId}
            onChange={(changed) => {
              setTemplateId(changed.target.value);
            }}
          />
          <Button variant="secondary" disabled={templateId === ''} onClick={apply}>
            {t('admin.events.template.apply')}
          </Button>
          <Button
            variant="secondary"
            disabled={busy || templateId === ''}
            onClick={() => {
              setDeleteAsk(true);
            }}
          >
            {t('admin.events.template.delete')}
          </Button>
        </div>
        {applied === undefined ? null : (
          <Alert variant="info">{t('admin.events.template.applied', { name: applied.name })}</Alert>
        )}
      </section>

      <EventForm
        key={formKey}
        mode="create"
        {...(applied !== undefined
          ? {
              initialValues: valuesFromTemplate(applied.settings),
              templateId: applied.id,
            }
          : {})}
        onSaved={(event) => {
          navigate(`/admin/events/${encodeURIComponent(event.id)}/settings`, {
            state: { notice: 'created' } satisfies EventPageState,
          });
        }}
      />

      <ConfirmDialog
        open={deleteAsk}
        danger
        title={t('admin.events.template.deleteTitle', {
          name: templates.find((entry) => entry.id === templateId)?.name ?? '',
        })}
        confirmLabel={t('admin.events.template.delete')}
        onConfirm={() => {
          void remove();
        }}
        onCancel={() => {
          setDeleteAsk(false);
        }}
      >
        <p>{t('admin.events.template.deleteBody')}</p>
      </ConfirmDialog>
    </div>
  );
}
