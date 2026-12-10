import { useState } from 'react';
import { useApi, type PublicUser } from '../../../api';
import { useAuth } from '../../../auth/AuthProvider';
import { Button } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { Table, type TableColumn } from '../../../components/Table';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import { useNotice } from '../lib/notice';
import { LoadBoundary, useLoad } from '../lib/use-load';
import { ImportUsersDialog } from './ImportUsersDialog';
import { RoleOverview } from './RoleOverview';
import { UserDialog } from './UserDialog';

/**
 * `/admin/users` (administrators only): create and edit users with their roles (Req 10.1), and
 * deactivate or reactivate them (Req 10.7). Deactivation ends all sessions of the user.
 */
export default function UsersPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const { notice, show } = useNotice();
  usePageTitle(t('admin.users.title'));
  const { state, reload } = useLoad('users', () => api.users.list());
  const [dialog, setDialog] = useState<{ user?: PublicUser } | null>(null);
  const [importing, setImporting] = useState(false);
  const [deactivating, setDeactivating] = useState<PublicUser | null>(null);
  const [busy, setBusy] = useState(false);

  const setActive = async (user: PublicUser, active: boolean) => {
    setBusy(true);
    try {
      await api.users.update(user.id, { active });
      setDeactivating(null);
      show(
        t(active ? 'admin.users.reactivated' : 'admin.users.deactivated', {
          name: user.displayName,
        }),
        { focus: !active },
      );
      await reload();
    } catch (error) {
      setDeactivating(null);
      show(describeError(t, error), { variant: 'error', focus: true });
    } finally {
      setBusy(false);
    }
  };

  const columns: TableColumn<PublicUser>[] = [
    {
      key: 'displayName',
      header: t('admin.users.columns.name'),
      rowHeader: true,
      sortValue: (user) => user.displayName,
      cell: (user) => user.displayName,
    },
    {
      key: 'email',
      header: t('admin.users.columns.email'),
      sortValue: (user) => user.email,
      cell: (user) => user.email,
    },
    {
      key: 'roles',
      header: t('admin.users.columns.roles'),
      cell: (user) => user.roles.map((role) => t(`enums.roles.${role}`)).join(', '),
    },
    {
      key: 'status',
      header: t('admin.users.columns.status'),
      sortValue: (user) => (user.active ? 1 : 0),
      cell: (user) => {
        if (!user.active) {
          return (
            <span className="admin-badge admin-badge--danger">{t('admin.users.inactive')}</span>
          );
        }
        if (user.lockedUntil !== undefined && user.lockedUntil > Date.now()) {
          return (
            <span className="admin-badge admin-badge--warning">
              {t('admin.users.lockedUntil', { time: format.time(user.lockedUntil) })}
            </span>
          );
        }
        return <span className="admin-badge admin-badge--ok">{t('admin.users.active')}</span>;
      },
    },
    {
      key: 'actions',
      header: t('admin.common.actions'),
      cell: (user) => (
        <span className="admin-row-actions">
          <Button
            variant="secondary"
            aria-label={t('admin.users.editNamed', { name: user.displayName })}
            onClick={() => {
              setDialog({ user });
            }}
          >
            {t('common.edit')}
          </Button>
          {user.active ? (
            <Button
              variant="secondary"
              disabled={busy}
              aria-label={t('admin.users.deactivateNamed', { name: user.displayName })}
              onClick={() => {
                setDeactivating(user);
              }}
            >
              {t('admin.users.deactivate')}
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled={busy}
              aria-label={t('admin.users.reactivateNamed', { name: user.displayName })}
              onClick={() => {
                void setActive(user, true);
              }}
            >
              {t('admin.users.reactivate')}
            </Button>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="stack">
      <h1>{t('admin.users.title')}</h1>
      <p>{t('admin.users.intro')}</p>
      <div className="admin-toolbar">
        <Button
          onClick={() => {
            setDialog({});
          }}
        >
          {t('admin.users.add')}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setImporting(true);
          }}
        >
          {t('admin.users.import.open')}
        </Button>
      </div>
      {notice}
      <LoadBoundary state={state} onRetry={() => void reload()}>
        {(users) => (
          <>
            <Table
              caption={t('admin.users.caption')}
              captionHidden
              columns={columns}
              rows={users}
              getRowKey={(user) => user.id}
              defaultSort={{ key: 'displayName', direction: 'ascending' }}
              emptyMessage={t('admin.users.empty')}
            />
            <RoleOverview users={users} />
          </>
        )}
      </LoadBoundary>

      {dialog === null ? null : (
        <UserDialog
          {...(dialog.user === undefined ? {} : { user: dialog.user })}
          onClose={() => {
            setDialog(null);
          }}
          onSaved={(saved) => {
            setDialog(null);
            show(t('admin.users.saved', { name: saved.displayName }));
            void reload();
          }}
        />
      )}

      {importing ? (
        <ImportUsersDialog
          onClose={() => {
            setImporting(false);
          }}
          onImported={() => {
            void reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deactivating !== null}
        title={t('admin.users.deactivateTitle', { name: deactivating?.displayName ?? '' })}
        confirmLabel={t('admin.users.deactivate')}
        danger
        onConfirm={() => {
          if (deactivating !== null) void setActive(deactivating, false);
        }}
        onCancel={() => {
          setDeactivating(null);
        }}
      >
        <p>{t('admin.users.deactivateBody')}</p>
        {deactivating !== null && deactivating.id === auth.user?.id ? (
          <p>{t('admin.users.deactivateSelf')}</p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
