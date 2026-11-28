import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test/axe';
import { renderWithProviders } from '../test/render';
import { Table, type TableColumn } from './Table';

interface Row {
  id: string;
  name: string;
  number?: number;
}

const rows: Row[] = [
  { id: 'a', name: 'Zimmer', number: 12 },
  { id: 'b', name: 'Ärmel', number: 3 },
  { id: 'c', name: 'Meyer' },
];

const columns: TableColumn<Row>[] = [
  { key: 'name', header: 'Name', cell: (r) => r.name, sortValue: (r) => r.name, rowHeader: true },
  {
    key: 'number',
    header: 'Number',
    cell: (r) => r.number ?? '–',
    sortValue: (r) => r.number,
    align: 'end',
  },
  { key: 'note', header: 'Note', cell: () => 'x' },
];

const names = () =>
  screen
    .getAllByRole('rowheader')
    .map((cell) => cell.textContent)
    .filter(Boolean);

function renderTable(props: Partial<Parameters<typeof Table<Row>>[0]> = {}) {
  return renderWithProviders(
    <Table
      caption="Participants"
      columns={columns}
      rows={rows}
      getRowKey={(r) => r.id}
      {...props}
    />,
  );
}

describe('Table', () => {
  it('is named by its caption and has column headers and row headers', () => {
    renderTable();
    const table = screen.getByRole('table', { name: 'Participants' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(3);
    expect(names()).toEqual(['Zimmer', 'Ärmel', 'Meyer']);
  });

  it('sorts by a sortable header and sets aria-sort only on that column (WCAG 1.3.1)', async () => {
    const user = userEvent.setup();
    renderTable();
    const sortByName = screen.getByRole('button', { name: /Name/ });
    await user.click(sortByName);
    // The collator of the language sorts "Ärmel" with the A words, not after Z.
    expect(names()).toEqual(['Ärmel', 'Meyer', 'Zimmer']);
    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((h) => h.getAttribute('aria-sort'))).toEqual(['ascending', null, null]);

    await user.click(sortByName);
    expect(names()).toEqual(['Zimmer', 'Meyer', 'Ärmel']);
    expect(headers[0]?.getAttribute('aria-sort')).toBe('descending');
  });

  it('sorts numbers by value and lists missing values last in both directions', async () => {
    const user = userEvent.setup();
    renderTable();
    const sortByNumber = screen.getByRole('button', { name: /Number/ });
    await user.click(sortByNumber);
    expect(names()).toEqual(['Ärmel', 'Zimmer', 'Meyer']);
    await user.click(sortByNumber);
    expect(names()).toEqual(['Zimmer', 'Ärmel', 'Meyer']);
  });

  it('announces the new order to screen readers (WCAG 4.1.3)', async () => {
    renderTable();
    await userEvent.setup().click(screen.getByRole('button', { name: /Name/ }));
    expect(screen.getByRole('status').textContent).toBe('Sortiert nach Name, aufsteigend');
  });

  it('does not make columns without sortValue sortable', () => {
    renderTable();
    expect(screen.queryByRole('button', { name: /Note/ })).toBeNull();
  });

  it('can be controlled and leaves the order to the caller with manualSort', async () => {
    const onSortChange = vi.fn();
    renderTable({
      sort: { key: 'name', direction: 'descending' },
      onSortChange,
      manualSort: true,
    });
    expect(names()).toEqual(['Zimmer', 'Ärmel', 'Meyer']);
    expect(screen.getAllByRole('columnheader')[0]?.getAttribute('aria-sort')).toBe('descending');
    await userEvent.setup().click(screen.getByRole('button', { name: /Name/ }));
    expect(onSortChange).toHaveBeenCalledWith({ key: 'name', direction: 'ascending' });
  });

  it('shows a message for an empty table', () => {
    renderTable({ rows: [] });
    expect(screen.getByText('Keine Einträge vorhanden.')).toBeTruthy();
  });

  it('scrolls inside a labelled, focusable region instead of widening the page', () => {
    renderTable();
    const region = screen.getByRole('region', { name: 'Participants' });
    expect(region.getAttribute('tabindex')).toBe('0');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderTable({ defaultSort: { key: 'name', direction: 'ascending' } });
    await expectNoA11yViolations(container);
  });
});
