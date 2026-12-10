import { ROLES } from '@open-timing/shared';
import { useApi, type PublicUser } from '../../../api';
import { Table, type TableColumn } from '../../../components/Table';
import { VisuallyHidden } from '../../../components/VisuallyHidden';
import { useI18n } from '../../../i18n';
import { LoadBoundary, useLoad } from '../lib/use-load';

/**
 * Who may do what (roadmap 4.4): one row per user with a mark for each role and the events the
 * user has a timekeeper grant for. Grants are managed on the event's timekeepers page.
 */
export function RoleOverview({ users }: { users: readonly PublicUser[] }) {
  const { t } = useI18n();
  const api = useApi();
  const { state, reload } = useLoad('user-grants', () => api.users.grantsOverview());

  const columns = (grants: { userId: string; eventName: string }[]): TableColumn<PublicUser>[] => [
    {
      key: 'name',
      header: t('admin.users.columns.name'),
      rowHeader: true,
      sortValue: (user) => user.displayName,
      cell: (user) => user.displayName,
    },
    ...ROLES.map((role): TableColumn<PublicUser> => ({
      key: role,
      header: t(`enums.roles.${role}`),
      align: 'center',
      sortValue: (user) => (user.roles.includes(role) ? 1 : 0),
      cell: (user) => {
        const has = user.roles.includes(role);
        return (
          <span>
            <span aria-hidden="true">{has ? '✓' : '–'}</span>
            <VisuallyHidden>{t(has ? 'common.yes' : 'common.no')}</VisuallyHidden>
          </span>
        );
      },
    })),
    {
      key: 'grants',
      header: t('admin.users.overview.grants'),
      cell: (user) => {
        const names = grants
          .filter((grant) => grant.userId === user.id)
          .map((grant) => grant.eventName);
        return names.length === 0 ? '–' : names.join(', ');
      },
    },
  ];

  return (
    <section className="stack">
      <h2>{t('admin.users.overview.title')}</h2>
      <p>{t('admin.users.overview.intro')}</p>
      <LoadBoundary state={state} onRetry={() => void reload()}>
        {(grants) => (
          <Table
            caption={t('admin.users.overview.caption')}
            captionHidden
            columns={columns(grants)}
            rows={users}
            getRowKey={(user) => user.id}
            defaultSort={{ key: 'name', direction: 'ascending' }}
          />
        )}
      </LoadBoundary>
    </section>
  );
}
