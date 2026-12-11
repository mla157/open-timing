import {
  REGISTRATION_CSV_COLUMNS,
  REGISTRATION_CSV_REQUIRED_COLUMNS,
  readRegistrationCsvHeader,
  suggestRegistrationCsvMapping,
  type RegistrationCsvColumn,
  type RegistrationCsvMapping,
} from '@open-timing/domain';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isApiError, useApi, type CsvImportReport } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Dialog } from '../../../components/Dialog';
import { Select } from '../../../components/Select';
import { Table, type TableColumn } from '../../../components/Table';
import { TextField } from '../../../components/TextField';
import { describeError, useI18n, type MessageKey, type Translate } from '../../../i18n';

export interface ImportDialogProps {
  eventId: string;
  onClose: () => void;
  /** Called after an import that created registrations, so the page can reload its table. */
  onImported: () => void;
}

type Rejected = CsvImportReport['rejected'][number];

/** Excel files go to the server as they are; the first sheet is read like a CSV file. */
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const isExcel = (file: File): boolean => /\.xlsx$/i.test(file.name) || file.type === XLSX_TYPE;

/** Reads a file as text. FileReader works in every browser and in the test DOM. */
function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsText(file);
  });
}

/** Label of a registration column in the mapping table (reuses the registration form texts). */
const COLUMN_LABEL_KEYS: Record<RegistrationCsvColumn, MessageKey> = {
  first_name: 'admin.registrations.form.firstName',
  last_name: 'admin.registrations.form.lastName',
  birth_date: 'admin.registrations.form.birthDate',
  gender: 'admin.registrations.form.gender',
  contact: 'admin.registrations.form.contact',
  start_number: 'admin.registrations.form.startNumber',
  start_time: 'admin.registrations.form.startTime',
  transponder_code: 'admin.registrations.form.transponderCode',
  participation_status: 'admin.registrations.form.participationStatus',
};

function columnLabel(t: Translate, column: RegistrationCsvColumn): string {
  return t(COLUMN_LABEL_KEYS[column]);
}

/**
 * Import of registrations from a CSV or Excel file (Req 4.5, roadmap 3.4). The file goes to the
 * server as it is, so the server can reject a wrong encoding. The answer lists every rejected row
 * with its reason; rows that are valid were created.
 *
 * After a CSV file is chosen its header row is read in the browser: the columns can be mapped to
 * the registration fields (roadmap 5.2), so exports of club databases work without editing the
 * file. The mapping is guessed from the header names and can be changed before the import. An
 * Excel file is imported with the column names of its first row.
 */
export function ImportDialog({ eventId, onClose, onImported }: ImportDialogProps) {
  const { t, format } = useI18n();
  const api = useApi();
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [columns, setColumns] = useState<string[] | undefined>();
  const [mapping, setMapping] = useState<RegistrationCsvMapping>({});
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [report, setReport] = useState<CsvImportReport | null>(null);
  const [problem, setProblem] = useState<{ message: string; detail?: string }>();
  const reportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (report !== null) reportRef.current?.focus();
  }, [report]);

  const chooseFile = async (chosen: File | null) => {
    setFile(chosen);
    setProblem(undefined);
    setReport(null);
    setColumns(undefined);
    setMapping({});
    if (chosen === null) return;
    // The header is only for the mapping UI; the server still parses the file itself.
    // An Excel file cannot be read as text here, so it is imported with its own header names.
    if (isExcel(chosen)) return;
    try {
      const header = readRegistrationCsvHeader(await readFileText(chosen));
      if (header.ok) {
        setColumns(header.columns);
        setMapping(suggestRegistrationCsvMapping(header.columns));
      }
    } catch {
      // Unreadable file: no mapping UI, the import still reports the problem.
    }
  };

  const submit = async (submitted: FormEvent, dryRun = false) => {
    submitted.preventDefault();
    if (file === null) {
      setProblem({ message: t('admin.registrations.import.noFile') });
      document.getElementById(fileId)?.focus();
      return;
    }
    setProblem(undefined);
    setReport(null);
    setBusy(true);
    try {
      const result = isExcel(file)
        ? await api.registrations.importExcel(eventId, file, dryRun)
        : await api.registrations.importCsv(
            eventId,
            file,
            columns === undefined ? undefined : mapping,
            dryRun,
          );
      setReport(result);
      setPreview(dryRun);
      if (!dryRun && result.imported > 0) onImported();
    } catch (error) {
      setProblem({
        message: describeError(t, error),
        ...(isApiError(error) && (error.code === 'invalid_csv' || error.code === 'invalid_mapping')
          ? { detail: error.message }
          : {}),
      });
      document.getElementById(fileId)?.focus();
    } finally {
      setBusy(false);
    }
  };

  const rejectedColumns: TableColumn<Rejected>[] = [
    {
      key: 'row',
      header: t('admin.registrations.import.row'),
      align: 'end',
      rowHeader: true,
      cell: (row) => format.number(row.row),
    },
    {
      key: 'line',
      header: t('admin.registrations.import.line'),
      align: 'end',
      cell: (row) => (row.line === undefined ? '–' : format.number(row.line)),
    },
    {
      key: 'column',
      header: t('admin.registrations.import.column'),
      cell: (row) => row.column ?? '–',
    },
    {
      key: 'message',
      header: t('admin.registrations.import.reason'),
      cell: (row) => row.message,
    },
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('admin.registrations.import.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button
            variant="secondary"
            type="submit"
            form={`${fileId}-form`}
            disabled={busy}
            name="dryRun"
            value="true"
          >
            {t('admin.registrations.import.preview')}
          </Button>
          <Button type="submit" form={`${fileId}-form`} disabled={busy}>
            {t('admin.registrations.import.submit')}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p>{t('admin.registrations.import.intro')}</p>
        <p>
          <strong>{t('admin.registrations.import.columnsRequired')}</strong>{' '}
          <code>first_name, last_name, birth_date, gender, contact</code>
          <br />
          <strong>{t('admin.registrations.import.columnsOptional')}</strong>{' '}
          <code>start_number, start_time, transponder_code, participation_status</code>
        </p>
        <p>{t('admin.registrations.import.formats')}</p>
        <form
          id={`${fileId}-form`}
          className="stack"
          noValidate
          onSubmit={(submitted) => {
            // The "preview" submitter sends `dryRun=true`: validate without writing (roadmap 1.7).
            const dryRun =
              (submitted.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'dryRun';
            void submit(submitted, dryRun);
          }}
        >
          <TextField
            id={fileId}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            label={t('admin.registrations.import.file')}
            error={problem?.message}
            onChange={(changed) => {
              void chooseFile(changed.target.files?.[0] ?? null);
            }}
          />
          {columns === undefined ? null : (
            <fieldset className="admin-import-mapping">
              <legend>{t('admin.registrations.import.mappingTitle')}</legend>
              <p>{t('admin.registrations.import.mappingHint')}</p>
              <div className="admin-form__group">
                {REGISTRATION_CSV_COLUMNS.map((column) => (
                  <Select
                    key={column}
                    label={columnLabel(t, column)}
                    required={REGISTRATION_CSV_REQUIRED_COLUMNS.includes(column)}
                    placeholder={t('admin.registrations.import.mappingIgnore')}
                    options={columns.map((header) => ({ value: header, label: header }))}
                    value={mapping[column] ?? ''}
                    onChange={(changed) => {
                      const value = changed.target.value;
                      setMapping((current) => {
                        const next = { ...current };
                        if (value === '') delete next[column];
                        else next[column] = value;
                        return next;
                      });
                    }}
                  />
                ))}
              </div>
            </fieldset>
          )}
          {problem?.detail === undefined ? null : (
            <p className="admin-report-detail">
              <span>{t('admin.registrations.import.serverDetail')}</span>{' '}
              <code>{problem.detail}</code>
            </p>
          )}
        </form>

        {report === null ? null : (
          <div ref={reportRef} tabIndex={-1} className="stack admin-notice">
            <Alert
              variant={report.rejected.length === 0 ? 'success' : 'warning'}
              title={t(
                preview
                  ? 'admin.registrations.import.previewTitle'
                  : 'admin.registrations.import.reportTitle',
              )}
            >
              {t(
                preview
                  ? 'admin.registrations.import.previewSummary'
                  : 'admin.registrations.import.summary',
                {
                  imported: format.number(report.imported),
                  total: format.number(report.total),
                },
              )}{' '}
              {report.rejected.length === 0
                ? null
                : t('admin.registrations.import.rejectedCount', { count: report.rejected.length })}
            </Alert>
            {report.rejected.length === 0 ? null : (
              <Table
                caption={t('admin.registrations.import.rejectedCaption')}
                columns={rejectedColumns}
                rows={report.rejected}
                getRowKey={(row) => `${row.row}-${row.column ?? ''}-${row.message}`}
              />
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
