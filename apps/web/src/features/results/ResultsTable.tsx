import type { ReactNode } from 'react';
import type { PublicResultLine } from '../../api';
import { Button, VisuallyHidden } from '../../components';
import { useI18n } from '../../i18n';

export interface ResultsTableProps {
  /** Names the table for screen readers. It is not shown: the heading above says the same. */
  caption: string;
  lines: readonly PublicResultLine[];
  /**
   * The list shows one age group, ordered by the rank in it: that rank comes first and the
   * overall rank moves to its own column (Req 7.2, 7.6).
   */
  inAgeGroup: boolean;
  /** Certificates are enabled for the event (Req 9.7). */
  certificates: boolean;
  /** Registrations whose certificate is being generated. */
  busyIds: ReadonlySet<string>;
  onCertificate: (line: PublicResultLine) => void;
  /** New data is on the way. */
  refreshing: boolean;
}

interface Column {
  key: string;
  header: string;
  /** Shown as the label of the value when the table is stacked into cards. Without: no label. */
  label: boolean;
  className?: string;
  rowHeader?: boolean;
  cell: (line: PublicResultLine) => ReactNode;
}

/** A dash for sighted visitors, the reason for screen readers. */
function Missing({ reason }: { reason: string }) {
  return (
    <>
      <span aria-hidden="true">–</span>
      <VisuallyHidden>{reason}</VisuallyHidden>
    </>
  );
}

/**
 * A certificate is for a valid, ranked result only (Req 9.1, 9.6, 9.7). The server decides with
 * `certificateAvailable`; the checks of the status and the setting keep the button away from
 * DNS, DNF, DSQ and incomplete rows and from events without certificates whatever arrives.
 */
export function offersCertificate(line: PublicResultLine, certificatesEnabled: boolean): boolean {
  return certificatesEnabled && line.certificateAvailable && line.status === 'ok';
}

/**
 * The results as a real table: a caption, column headers (`scope="col"`) and the name of each
 * row as its row header, so a screen reader says whose time it reads. Rows with a status
 * (DNS, DNF, DSQ, incomplete) show the status where the time would be and have no rank.
 *
 * Below 40rem the style sheet stacks every row into a card with the column headers as labels,
 * so there is no horizontal scrolling at 360 px (Req 7.8). The table elements and their
 * semantics stay as they are; browsers keep the table roles for `display: block` since 2023.
 */
export function ResultsTable({
  caption,
  lines,
  inAgeGroup,
  certificates,
  busyIds,
  onCertificate,
  refreshing,
}: ResultsTableProps) {
  const { t } = useI18n();
  const showCertificates = certificates && lines.some((line) => offersCertificate(line, true));

  const rank = (value: number | undefined) =>
    value === undefined ? (
      <Missing reason={t('results.missing.rank')} />
    ) : value <= 3 ? (
      <span className={`results-rank results-rank--${value}`}>{value}</span>
    ) : (
      value
    );

  const columns: Column[] = [
    inAgeGroup
      ? {
          key: 'ageGroupRank',
          header: t('results.columns.ageGroupRank'),
          label: false,
          className: 'results-table__cell--rank results-table__cell--num',
          cell: (line) => rank(line.ageGroupRank),
        }
      : {
          key: 'rank',
          header: t('results.columns.rank'),
          label: false,
          className: 'results-table__cell--rank results-table__cell--num',
          cell: (line) => rank(line.rank),
        },
    {
      key: 'name',
      header: t('results.columns.name'),
      label: false,
      rowHeader: true,
      className: 'results-table__cell--name',
      cell: (line) => line.name,
    },
    {
      key: 'startNumber',
      header: t('results.columns.startNumber'),
      label: true,
      className: 'results-table__cell--num',
      cell: (line) =>
        line.startNumber === undefined ? (
          <Missing reason={t('results.missing.startNumber')} />
        ) : (
          line.startNumber
        ),
    },
    {
      key: 'ageGroup',
      header: t('results.columns.ageGroup'),
      label: true,
      cell: (line) =>
        line.ageGroup === undefined ? (
          <Missing reason={t('results.missing.ageGroup')} />
        ) : (
          line.ageGroup
        ),
    },
    ...(inAgeGroup
      ? [
          {
            key: 'overallRank',
            header: t('results.columns.overallRank'),
            label: true,
            className: 'results-table__cell--num',
            cell: (line: PublicResultLine) => rank(line.rank),
          },
        ]
      : []),
    {
      key: 'time',
      header: t('results.columns.time'),
      label: true,
      className: 'results-table__cell--time',
      cell: (line) =>
        line.status === 'ok' && line.elapsed !== undefined ? (
          <span className="results-time">{line.elapsed}</span>
        ) : (
          <span className={`results-status results-status--${line.status}`}>
            {t(`enums.resultStatuses.${line.status}`)}
          </span>
        ),
    },
    ...(showCertificates
      ? [
          {
            key: 'certificate',
            header: t('results.columns.certificate'),
            label: false,
            className: 'results-table__cell--action no-print',
            cell: (line: PublicResultLine) => {
              if (!offersCertificate(line, certificates)) return null;
              const busy = busyIds.has(line.registrationId);
              return (
                <Button
                  variant="secondary"
                  className="results-cert"
                  // Not `disabled`: a disabled button drops the keyboard focus.
                  aria-disabled={busy || undefined}
                  onClick={() => {
                    if (!busy) onCertificate(line);
                  }}
                >
                  {busy ? t('results.certificateBusy') : t('results.certificate')}
                  <VisuallyHidden>
                    {' '}
                    {t('results.certificateFor', { name: line.name })}
                  </VisuallyHidden>
                </Button>
              );
            },
          },
        ]
      : []),
  ];

  return (
    <div className="results-table-wrap" aria-busy={refreshing}>
      <table className="results-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={['results-table__cell', column.className].filter(Boolean).join(' ')}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.registrationId} className="results-table__row">
              {columns.map((column) => {
                const className = ['results-table__cell', column.className]
                  .filter(Boolean)
                  .join(' ');
                return column.rowHeader === true ? (
                  <th key={column.key} scope="row" className={className}>
                    {column.cell(line)}
                  </th>
                ) : (
                  <td
                    key={column.key}
                    className={className}
                    data-label={column.label ? column.header : undefined}
                  >
                    {column.cell(line)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
