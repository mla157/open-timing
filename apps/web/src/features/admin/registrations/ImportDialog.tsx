import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isApiError, useApi, type CsvImportReport } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Dialog } from '../../../components/Dialog';
import { Table, type TableColumn } from '../../../components/Table';
import { TextField } from '../../../components/TextField';
import { describeError, useI18n } from '../../../i18n';

export interface ImportDialogProps {
  eventId: string;
  onClose: () => void;
  /** Called after an import that created registrations, so the page can reload its table. */
  onImported: () => void;
}

type Rejected = CsvImportReport['rejected'][number];

/**
 * Import of registrations from a CSV file (Req 4.5). The file goes to the server as it is, so the
 * server can reject a wrong encoding. The answer lists every rejected row with its reason; rows
 * that are valid were created.
 */
export function ImportDialog({ eventId, onClose, onImported }: ImportDialogProps) {
  const { t, format } = useI18n();
  const api = useApi();
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<CsvImportReport | null>(null);
  const [problem, setProblem] = useState<{ message: string; detail?: string }>();
  const reportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (report !== null) reportRef.current?.focus();
  }, [report]);

  const submit = async (submitted: FormEvent) => {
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
      const result = await api.registrations.importCsv(eventId, file);
      setReport(result);
      if (result.imported > 0) onImported();
    } catch (error) {
      setProblem({
        message: describeError(t, error),
        ...(isApiError(error) && error.code === 'invalid_csv' ? { detail: error.message } : {}),
      });
      document.getElementById(fileId)?.focus();
    } finally {
      setBusy(false);
    }
  };

  const columns: TableColumn<Rejected>[] = [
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
            void submit(submitted);
          }}
        >
          <TextField
            id={fileId}
            type="file"
            accept=".csv,text/csv"
            label={t('admin.registrations.import.file')}
            error={problem?.message}
            onChange={(changed) => {
              setFile(changed.target.files?.[0] ?? null);
              setProblem(undefined);
              setReport(null);
            }}
          />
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
              title={t('admin.registrations.import.reportTitle')}
            >
              {t('admin.registrations.import.summary', {
                imported: format.number(report.imported),
                total: format.number(report.total),
              })}{' '}
              {report.rejected.length === 0
                ? null
                : t('admin.registrations.import.rejectedCount', { count: report.rejected.length })}
            </Alert>
            {report.rejected.length === 0 ? null : (
              <Table
                caption={t('admin.registrations.import.rejectedCaption')}
                columns={columns}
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
