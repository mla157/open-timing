import { useId, useState } from 'react';
import { useApi, type AgeGroup, type AgeGroupTemplate } from '../../../api';
import { Button } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { Select } from '../../../components/Select';
import { Table, type TableColumn } from '../../../components/Table';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n, type MessageKey, type Translate } from '../../../i18n';
import { useEvent } from '../events/event-context';
import { useNotice } from '../lib/notice';
import { LoadBoundary, useLoad } from '../lib/use-load';
import { AgeGroupDialog } from './AgeGroupDialog';

/** Name of a template in the active language; unknown templates keep the name of the server. */
function templateName(t: Translate, template: AgeGroupTemplate): string {
  const camel = template.id.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
  const key = `admin.ageGroups.templateNames.${camel}`;
  return t.has(key) ? t(key as MessageKey) : template.name;
}

/** `/admin/events/:eventId/age-groups`: the age groups of the event (Req 3.1-3.6). */
export default function AgeGroupsPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const { event, refresh } = useEvent();
  const { notice, show } = useNotice();
  const templateId = useId();
  const { state, reload } = useLoad(`age-groups:${event.id}`, async () => ({
    groups: await api.ageGroups.list(event.id),
    templates: await api.ageGroups.templates(),
  }));
  const [dialog, setDialog] = useState<{ group?: AgeGroup } | null>(null);
  const [deleting, setDeleting] = useState<AgeGroup | null>(null);
  const [template, setTemplate] = useState('');
  const [templateAsk, setTemplateAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  usePageTitle(`${t('admin.ageGroups.title')} – ${event.name}`);

  const saved = async (reassigned: number) => {
    setDialog(null);
    show(t('admin.ageGroups.saved', { count: reassigned }));
    await Promise.all([reload(), refresh()]);
  };

  const remove = async (group: AgeGroup) => {
    setBusy(true);
    try {
      const result = await api.ageGroups.delete(event.id, group.id);
      setDeleting(null);
      // The deleted row had the focus: the message takes it over.
      show(t('admin.ageGroups.deleted', { name: group.name, count: result.reassigned }), {
        focus: true,
      });
      await Promise.all([reload(), refresh()]);
    } catch (error) {
      setDeleting(null);
      show(describeError(t, error), { variant: 'error', focus: true });
    } finally {
      setBusy(false);
    }
  };

  const applyTemplate = async () => {
    setTemplateAsk(false);
    setBusy(true);
    try {
      const result = await api.ageGroups.createFromTemplate(event.id, template);
      show(
        result.overlaps.length > 0
          ? t('admin.ageGroups.templateAppliedOverlaps', {
              count: result.ageGroups.length,
              overlaps: result.overlaps.length,
            })
          : t('admin.ageGroups.templateApplied', { count: result.ageGroups.length }),
        { variant: result.overlaps.length > 0 ? 'warning' : 'success' },
      );
      setTemplate('');
      await Promise.all([reload(), refresh()]);
    } catch (error) {
      show(describeError(t, error), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const columns = (): TableColumn<AgeGroup>[] => [
    {
      key: 'name',
      header: t('admin.ageGroups.columns.name'),
      rowHeader: true,
      sortValue: (group) => group.name,
      cell: (group) => group.name,
    },
    {
      key: 'genderFilter',
      header: t('admin.ageGroups.columns.genderFilter'),
      sortValue: (group) => t(`enums.genderFilters.${group.genderFilter}`),
      cell: (group) => t(`enums.genderFilters.${group.genderFilter}`),
    },
    {
      key: 'minValue',
      header: t('admin.ageGroups.columns.minValue'),
      align: 'end',
      sortValue: (group) => group.minValue,
      cell: (group) => format.number(group.minValue),
    },
    {
      key: 'maxValue',
      header: t('admin.ageGroups.columns.maxValue'),
      align: 'end',
      sortValue: (group) => group.maxValue,
      cell: (group) => format.number(group.maxValue),
    },
    {
      key: 'actions',
      header: t('admin.common.actions'),
      cell: (group) => (
        <span className="admin-row-actions">
          <Button
            variant="secondary"
            aria-label={t('admin.ageGroups.editNamed', { name: group.name })}
            onClick={() => {
              setDialog({ group });
            }}
          >
            {t('common.edit')}
          </Button>
          <Button
            variant="secondary"
            aria-label={t('admin.ageGroups.deleteNamed', { name: group.name })}
            onClick={() => {
              setDeleting(group);
            }}
          >
            {t('common.delete')}
          </Button>
        </span>
      ),
    },
  ];

  return (
    <div className="stack">
      <h1>{t('admin.ageGroups.title')}</h1>
      <p>{t('admin.ageGroups.intro', { basis: t(`enums.ageBases.${event.ageBasis}`) })}</p>
      {notice}
      <LoadBoundary state={state} onRetry={() => void reload()}>
        {({ groups, templates }) => (
          <>
            <div className="admin-toolbar">
              <Button
                onClick={() => {
                  setDialog({});
                }}
              >
                {t('admin.ageGroups.add')}
              </Button>
            </div>
            <Table
              caption={t('admin.ageGroups.caption')}
              captionHidden
              columns={columns()}
              rows={groups}
              getRowKey={(group) => group.id}
              emptyMessage={t('admin.ageGroups.empty')}
            />

            <section className="stack" aria-labelledby={`${templateId}-heading`}>
              <h2 id={`${templateId}-heading`}>{t('admin.ageGroups.templateHeading')}</h2>
              <p>{t('admin.ageGroups.templateText')}</p>
              <div className="admin-inline-form">
                <Select
                  id={templateId}
                  label={t('admin.ageGroups.template')}
                  placeholder={t('admin.ageGroups.templatePlaceholder')}
                  value={template}
                  options={templates.map((entry) => ({
                    value: entry.id,
                    label: templateName(t, entry),
                  }))}
                  onChange={(changed) => {
                    setTemplate(changed.target.value);
                  }}
                />
                <Button
                  variant="secondary"
                  disabled={busy || template === ''}
                  onClick={() => {
                    if (groups.length > 0) setTemplateAsk(true);
                    else void applyTemplate();
                  }}
                >
                  {t('admin.ageGroups.applyTemplate')}
                </Button>
              </div>
            </section>
          </>
        )}
      </LoadBoundary>

      {dialog === null ? null : (
        <AgeGroupDialog
          eventId={event.id}
          {...(dialog.group === undefined ? {} : { group: dialog.group })}
          onClose={() => {
            setDialog(null);
          }}
          onSaved={(result) => {
            void saved(result.reassigned);
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title={t('admin.ageGroups.deleteTitle', { name: deleting?.name ?? '' })}
        confirmLabel={t('common.delete')}
        danger
        onConfirm={() => {
          if (deleting !== null) void remove(deleting);
        }}
        onCancel={() => {
          setDeleting(null);
        }}
      >
        <p>{t('admin.ageGroups.deleteBody')}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={templateAsk}
        title={t('admin.ageGroups.templateAskTitle')}
        confirmLabel={t('admin.ageGroups.applyTemplate')}
        onConfirm={() => {
          void applyTemplate();
        }}
        onCancel={() => {
          setTemplateAsk(false);
        }}
      >
        <p>{t('admin.ageGroups.templateAskBody')}</p>
      </ConfirmDialog>
    </div>
  );
}
