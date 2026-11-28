import type { AgeGroup, RegistrationView } from '../../../api';
import { Table, type TableColumn } from '../../../components/Table';
import { useI18n } from '../../../i18n';

/** The registrations that have a start number, in start order (Req 4.4). */
export function startOrder(registrations: readonly RegistrationView[]): RegistrationView[] {
  return registrations
    .filter((registration) => registration.startNumber !== undefined)
    .sort((a, b) => (a.startNumber ?? 0) - (b.startNumber ?? 0));
}

/**
 * Formats a start time of day in the language of the page. Start times are at most
 * milliseconds apart, so fractions of a second are shown only when one of them has any.
 */
export function startTimeOptions(
  registrations: readonly RegistrationView[],
): Intl.DateTimeFormatOptions {
  const fractions = registrations.some(
    (registration) => registration.startTime !== undefined && registration.startTime % 1000 !== 0,
  );
  return {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    ...(fractions ? { fractionalSecondDigits: 3 as const } : {}),
  };
}

export interface StartListTableProps {
  registrations: readonly RegistrationView[];
  groups: readonly AgeGroup[];
  caption: string;
  captionHidden?: boolean;
}

/**
 * The start list as a table: start number, start time, name and age group. Numbers and times
 * follow the language of the page (Req 4.7, 13.5). It is the content of the print view.
 */
export function StartListTable({
  registrations,
  groups,
  caption,
  captionHidden = false,
}: StartListTableProps) {
  const { t, format } = useI18n();
  const entries = startOrder(registrations);
  const timeOptions = startTimeOptions(entries);

  const columns: TableColumn<RegistrationView>[] = [
    {
      key: 'startNumber',
      header: t('admin.startList.columns.startNumber'),
      align: 'end',
      cell: (r) =>
        r.startNumber === undefined ? '' : format.number(r.startNumber, { useGrouping: false }),
    },
    {
      key: 'startTime',
      header: t('admin.startList.columns.startTime'),
      align: 'end',
      cell: (r) => (r.startTime === undefined ? '–' : format.time(r.startTime, timeOptions)),
    },
    {
      key: 'name',
      header: t('admin.startList.columns.name'),
      rowHeader: true,
      cell: (r) => `${r.lastName}, ${r.firstName}`,
    },
    {
      key: 'ageGroup',
      header: t('admin.startList.columns.ageGroup'),
      cell: (r) => groups.find((group) => group.id === r.ageGroupId)?.name ?? '–',
    },
    {
      key: 'status',
      header: t('admin.startList.columns.status'),
      cell: (r) =>
        r.participationStatus === 'ok'
          ? ''
          : t(`enums.participationStatuses.${r.participationStatus}`),
    },
  ];

  return (
    <Table
      caption={caption}
      captionHidden={captionHidden}
      columns={columns}
      rows={entries}
      getRowKey={(r) => r.id}
      emptyMessage={t('admin.startList.empty')}
    />
  );
}
