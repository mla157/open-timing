import { useId, useMemo, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import { VisuallyHidden } from './VisuallyHidden';
import './table.css';

export type SortDirection = 'ascending' | 'descending';

export interface SortState {
  /** `key` of the sorted column. */
  key: string;
  direction: SortDirection;
}

export interface TableColumn<Row> {
  key: string;
  /** Column heading. Plain text, because it is also used in the sort announcements. */
  header: string;
  cell: (row: Row) => ReactNode;
  /** Makes the column sortable. Missing values (null, undefined) are always listed last. */
  sortValue?: ((row: Row) => string | number | null | undefined) | undefined;
  align?: 'start' | 'center' | 'end' | undefined;
  /** Renders the cells of this column as row headers, which names each row for screen readers. */
  rowHeader?: boolean | undefined;
}

export interface TableProps<Row> {
  /** Name of the table. Read by screen readers; shown unless `captionHidden`. */
  caption: string;
  captionHidden?: boolean | undefined;
  columns: readonly TableColumn<Row>[];
  rows: readonly Row[];
  getRowKey: (row: Row) => string;
  /** Controlled sort state. Leave out to let the table keep it. */
  sort?: SortState | null | undefined;
  defaultSort?: SortState | null | undefined;
  onSortChange?: ((sort: SortState) => void) | undefined;
  /** The rows are already sorted (for example by the server): the table only shows the state. */
  manualSort?: boolean | undefined;
  emptyMessage?: ReactNode;
}

function sortRows<Row>(
  rows: readonly Row[],
  column: TableColumn<Row>,
  direction: SortDirection,
  collator: Intl.Collator,
): Row[] {
  const value = column.sortValue;
  if (value === undefined) return [...rows];
  const sign = direction === 'ascending' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    const missingX = x === null || x === undefined;
    const missingY = y === null || y === undefined;
    if (missingX || missingY) return missingX === missingY ? 0 : missingX ? 1 : -1;
    const order =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : collator.compare(String(x), String(y));
    return sign * order;
  });
}

/**
 * A data table with sortable column headers. A sortable heading is a button; the sorted column
 * carries `aria-sort`, and a change of the order is announced (WCAG 1.3.1, 4.1.3). On narrow
 * screens the table scrolls inside its own keyboard-focusable region, never the whole page.
 */
export function Table<Row>({
  caption,
  captionHidden,
  columns,
  rows,
  getRowKey,
  sort,
  defaultSort = null,
  onSortChange,
  manualSort = false,
  emptyMessage,
}: TableProps<Row>) {
  const { t, format } = useI18n();
  const captionId = useId();
  const [ownSort, setOwnSort] = useState<SortState | null>(defaultSort);
  const [announcement, setAnnouncement] = useState('');
  const current = sort === undefined ? ownSort : sort;

  const sortedRows = useMemo(() => {
    const column = current === null ? undefined : columns.find((c) => c.key === current.key);
    if (manualSort || current === null || column === undefined) return rows;
    return sortRows(rows, column, current.direction, format.collator);
  }, [rows, columns, current, manualSort, format.collator]);

  const changeSort = (column: TableColumn<Row>) => {
    const direction: SortDirection =
      current?.key === column.key && current.direction === 'ascending' ? 'descending' : 'ascending';
    const next: SortState = { key: column.key, direction };
    if (sort === undefined) setOwnSort(next);
    onSortChange?.(next);
    setAnnouncement(
      t(
        direction === 'ascending'
          ? 'components.table.sortedAscending'
          : 'components.table.sortedDescending',
        { column: column.header },
      ),
    );
  };

  return (
    <>
      {/* The region is a tab stop so that a keyboard user can scroll a wide table. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className="table-wrap" role="region" aria-labelledby={captionId} tabIndex={0}>
        <table className="table">
          <caption
            id={captionId}
            className={captionHidden === true ? 'visually-hidden' : 'table__caption'}
          >
            {caption}
          </caption>
          <thead>
            <tr>
              {columns.map((column) => {
                const sortedHere = current?.key === column.key ? current.direction : undefined;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={sortedHere}
                    className={`table__cell table__cell--${column.align ?? 'start'}`}
                  >
                    {column.sortValue === undefined ? (
                      column.header
                    ) : (
                      <button
                        type="button"
                        className="table__sort"
                        aria-label={t('components.table.sortBy', { column: column.header })}
                        onClick={() => {
                          changeSort(column);
                        }}
                      >
                        {column.header}
                        <span className="table__sort-icon" aria-hidden="true">
                          {sortedHere === 'ascending'
                            ? '▲'
                            : sortedHere === 'descending'
                              ? '▼'
                              : '↕'}
                        </span>
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 ? (
              <tr>
                <td className="table__empty" colSpan={columns.length}>
                  {emptyMessage ?? t('components.table.empty')}
                </td>
              </tr>
            ) : (
              sortedRows.map((row) => (
                <tr key={getRowKey(row)}>
                  {columns.map((column) =>
                    column.rowHeader === true ? (
                      <th
                        key={column.key}
                        scope="row"
                        className={`table__cell table__cell--${column.align ?? 'start'}`}
                      >
                        {column.cell(row)}
                      </th>
                    ) : (
                      <td
                        key={column.key}
                        className={`table__cell table__cell--${column.align ?? 'start'}`}
                      >
                        {column.cell(row)}
                      </td>
                    ),
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <VisuallyHidden role="status">{announcement}</VisuallyHidden>
    </>
  );
}
