import { useId, useState, type FormEvent } from 'react';
import { isApiError, useApi, type EventGrantEntry, type PublicUser } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Table, type TableColumn } from '../../../components/Table';
import { TextField } from '../../../components/TextField';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n, type Translate } from '../../../i18n';
import { useEvent } from '../events/event-context';
import { useNotice } from '../lib/notice';
import { LoadBoundary, useLoad } from '../lib/use-load';

interface Loaded {
  grants: EventGrantEntry[];
  /** All users, or null when the caller may not list them (only administrators may). */
  users: PublicUser[] | null;
}

function describeGrantError(t: Translate, error: unknown): string {
  return isApiError(error) && error.code === 'not_a_timekeeper'
    ? t('admin.timekeepers.notATimekeeper')
    : describeError(t, error);
}

/**
 * `/admin/events/:eventId/timekeepers`: which timekeepers may record times for this event only
 * (Req 10.8). Administrators see the user list and switch access per person. Organizers cannot
 * list users (the server allows it for administrators only), so they work with user ids.
 */
export default function TimekeepersPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const { event } = useEvent();
  const { notice, show } = useNotice();
  const idFieldId = useId();
  usePageTitle(`${t('admin.timekeepers.title')} – ${event.name}`);
  const { state, reload } = useLoad(`grants:${event.id}`, async (): Promise<Loaded> => {
    const grants = await api.users.listGrants(event.id);
    let users: PublicUser[] | null = null;
    try {
      users = await api.users.list();
    } catch (error) {
      // Not an administrator (403): the user list is not available. Other failures show.
      if (!isApiError(error) || error.status !== 403) throw error;
    }
    return { grants, users };
  });
  const [busy, setBusy] = useState(false);
  const [userId, setUserId] = useState('');
  const [userIdError, setUserIdError] = useState<string>();

  const change = async (action: () => Promise<unknown>, success: string, focus = false) => {
    setBusy(true);
    try {
      await action();
      show(success, { focus });
      await reload();
      return true;
    } catch (error) {
      show(describeGrantError(t, error), { variant: 'error', focus });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const grantById = async (submitted: FormEvent) => {
    submitted.preventDefault();
    const id = userId.trim();
    if (id === '') {
      setUserIdError(t('admin.common.fieldErrors.required'));
      return;
    }
    setUserIdError(undefined);
    if (await change(() => api.users.grant(event.id, id), t('admin.timekeepers.granted'))) {
      setUserId('');
    }
  };

  const revokeButton = (id: string, name: string) => (
    <Button
      variant="secondary"
      disabled={busy}
      aria-label={t('admin.timekeepers.revokeNamed', { name })}
      onClick={() => {
        void change(
          () => api.users.revoke(event.id, id),
          t('admin.timekeepers.revoked', { name }),
          true,
        );
      }}
    >
      {t('admin.timekeepers.revoke')}
    </Button>
  );

  return (
    <div className="stack">
      <h1>{t('admin.timekeepers.title')}</h1>
      <p>{t('admin.timekeepers.intro')}</p>
      {notice}
      <LoadBoundary state={state} onRetry={() => void reload()}>
        {({ grants, users }) => {
          if (users === null) {
            const columns: TableColumn<EventGrantEntry>[] = [
              {
                key: 'userId',
                header: t('admin.timekeepers.columns.userId'),
                rowHeader: true,
                cell: (grant) => <code>{grant.userId}</code>,
              },
              {
                key: 'grantedAt',
                header: t('admin.timekeepers.columns.grantedAt'),
                sortValue: (grant) => grant.grantedAt,
                cell: (grant) => format.dateTime(grant.grantedAt),
              },
              {
                key: 'actions',
                header: t('admin.common.actions'),
                cell: (grant) => revokeButton(grant.userId, grant.userId),
              },
            ];
            return (
              <>
                <Alert variant="info">{t('admin.timekeepers.noDirectory')}</Alert>
                <Table
                  caption={t('admin.timekeepers.grantsCaption')}
                  captionHidden
                  columns={columns}
                  rows={grants}
                  getRowKey={(grant) => grant.userId}
                  emptyMessage={t('admin.timekeepers.noGrants')}
                />
                <form
                  className="admin-form stack"
                  noValidate
                  onSubmit={(submitted) => {
                    void grantById(submitted);
                  }}
                >
                  <TextField
                    id={idFieldId}
                    label={t('admin.timekeepers.userIdLabel')}
                    hint={t('admin.timekeepers.userIdHint')}
                    autoComplete="off"
                    value={userId}
                    error={userIdError}
                    onChange={(changed) => {
                      setUserId(changed.target.value);
                    }}
                  />
                  <div>
                    <Button type="submit" disabled={busy}>
                      {t('admin.timekeepers.grant')}
                    </Button>
                  </div>
                </form>
              </>
            );
          }

          const granted = new Set(grants.map((grant) => grant.userId));
          const candidates = users.filter(
            (user) => granted.has(user.id) || (user.active && user.roles.includes('timekeeper')),
          );
          const columns: TableColumn<PublicUser>[] = [
            {
              key: 'displayName',
              header: t('admin.timekeepers.columns.name'),
              rowHeader: true,
              sortValue: (user) => user.displayName,
              cell: (user) => user.displayName,
            },
            {
              key: 'email',
              header: t('admin.timekeepers.columns.email'),
              sortValue: (user) => user.email,
              cell: (user) => user.email,
            },
            {
              key: 'access',
              header: t('admin.timekeepers.columns.access'),
              sortValue: (user) => (granted.has(user.id) ? 1 : 0),
              cell: (user) =>
                granted.has(user.id) ? (
                  <span className="admin-badge admin-badge--ok">
                    {t('admin.timekeepers.hasAccess')}
                  </span>
                ) : (
                  <span className="admin-badge admin-badge--neutral">
                    {t('admin.timekeepers.noAccess')}
                  </span>
                ),
            },
            {
              key: 'actions',
              header: t('admin.common.actions'),
              cell: (user) =>
                granted.has(user.id) ? (
                  revokeButton(user.id, user.displayName)
                ) : (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    aria-label={t('admin.timekeepers.grantNamed', { name: user.displayName })}
                    onClick={() => {
                      void change(
                        () => api.users.grant(event.id, user.id),
                        t('admin.timekeepers.grantedNamed', { name: user.displayName }),
                      );
                    }}
                  >
                    {t('admin.timekeepers.grant')}
                  </Button>
                ),
            },
          ];
          return (
            <Table
              caption={t('admin.timekeepers.caption')}
              captionHidden
              columns={columns}
              rows={candidates}
              getRowKey={(user) => user.id}
              emptyMessage={t('admin.timekeepers.noTimekeepers')}
            />
          );
        }}
      </LoadBoundary>
    </div>
  );
}
