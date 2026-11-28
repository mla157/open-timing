/** Results export as PDF (Req 7.7). A4 portrait table with a repeated header on each page. */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Event } from '@open-timing/shared';
import type { ResultLine } from '../events/results-view.js';
import { fitText } from './text.js';

const PAGE: [number, number] = [595.28, 841.89];
const MARGIN = 40;
const ROW_HEIGHT = 17;
const FONT_SIZE = 10;

interface Column {
  title: string;
  width: number;
  value(line: ResultLine): string;
}

export interface ResultsPdfLabels {
  rank: string;
  startNumber: string;
  name: string;
  ageGroup: string;
  time: string;
}

export const RESULTS_LABELS: Record<'de' | 'en', ResultsPdfLabels> = {
  de: { rank: 'Platz', startNumber: 'Nr.', name: 'Name', ageGroup: 'Altersklasse', time: 'Zeit' },
  en: { rank: 'Rank', startNumber: 'No.', name: 'Name', ageGroup: 'Age group', time: 'Time' },
};

export async function createResultsPdf(
  event: Pick<Event, 'name' | 'date' | 'location'>,
  lines: readonly ResultLine[],
  labels: ResultsPdfLabels,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(event.name);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const columns: Column[] = [
    { title: labels.rank, width: 40, value: (l) => (l.rank === undefined ? '' : String(l.rank)) },
    {
      title: labels.startNumber,
      width: 40,
      value: (l) => (l.startNumber === undefined ? '' : String(l.startNumber)),
    },
    { title: labels.name, width: 200, value: (l) => l.displayName },
    { title: labels.ageGroup, width: 130, value: (l) => l.ageGroupName ?? '' },
    { title: labels.time, width: 105, value: (l) => l.elapsed ?? l.status },
  ];

  let page: PDFPage = doc.addPage(PAGE);
  let y = PAGE[1] - MARGIN;
  page.drawText(fitText(bold, event.name, 16, PAGE[0] - 2 * MARGIN), {
    x: MARGIN,
    y: y - 16,
    size: 16,
    font: bold,
  });
  y -= 22;
  page.drawText(fitText(font, `${event.date}, ${event.location}`, 10, PAGE[0] - 2 * MARGIN), {
    x: MARGIN,
    y: y - 10,
    size: 10,
    font,
  });
  y -= 30;

  const header = (p: PDFPage, top: number): number => {
    let x = MARGIN;
    for (const c of columns) {
      p.drawText(fitText(bold, c.title, FONT_SIZE, c.width - 4), {
        x,
        y: top - FONT_SIZE,
        size: FONT_SIZE,
        font: bold,
      });
      x += c.width;
    }
    p.drawLine({
      start: { x: MARGIN, y: top - ROW_HEIGHT + 3 },
      end: { x: PAGE[0] - MARGIN, y: top - ROW_HEIGHT + 3 },
      thickness: 0.7,
      color: rgb(0, 0, 0),
    });
    return top - ROW_HEIGHT - 2;
  };
  y = header(page, y);

  for (const line of lines) {
    if (y - ROW_HEIGHT < MARGIN) {
      page = doc.addPage(PAGE);
      y = header(page, PAGE[1] - MARGIN);
    }
    drawRow(page, font, columns, line, y);
    y -= ROW_HEIGHT;
  }
  return doc.save();
}

function drawRow(
  page: PDFPage,
  font: PDFFont,
  columns: readonly Column[],
  line: ResultLine,
  y: number,
): void {
  let x = MARGIN;
  for (const c of columns) {
    page.drawText(fitText(font, c.value(line), FONT_SIZE, c.width - 4), {
      x,
      y: y - FONT_SIZE,
      size: FONT_SIZE,
      font,
    });
    x += c.width;
  }
}
