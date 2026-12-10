import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isApiError, useApi, type UserImportReport } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Dialog } from '../../../components/Dialog';
import { Table, type TableColumn } from '../../../components/Table';
import { TextField } from '../../../components/TextField';
import { describeError, useI18n } from '../../../i18n';

export interface ImportUsersDialogProps {
  onClose: () => void;
  /** Called after an import that created users, so the page can reload its table. */
  onImported: () => void;
}

/** Reads a file as text. FileReader works in every browser and in the test DOM. */
function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsText(file);
  });
}

type Rejected = UserImportReport['rejected'][number];

/**
 * Bulk user import from a CSV file (roadmap 4.4): one row per account with email, display name
 * and roles. Existing addresses are skipped, new accounts get an invitation email.
 */
export function ImportUsersDialog({ onClose, onImported }: ImportUsersDialogProps) {
  const { t, format } = useI18n();
  const api = useApi();
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<UserImportReport | null>(null);
  const [problem, setProblem] = useState<{ message: string; detail?: string }>();
  const reportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (report !== null) reportRef.current?.focus();
  }, [report]);

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    if (file === null) {
      setProblem({ message: t('admin.users.import.noFile') });
      document.getElementById(fileId)?.focus();
      return;
    }
    setProblem(undefined);
    setReport(null);
    setBusy(true);
    try {
      const result = await api.users.importCsv(await readFileText(file));
      setReport(result);
      if (result.created > 0) onImported();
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

  const rejectedColumns: TableColumn<Rejected>[] = [
    {
      key: 'row',
      header: t('admin.users.import.row'),
      align: 'end',
      rowHeader: true,
      cell: (row) => format.number(row.row),
    },
    {
      key: 'line',
      header: t('admin.users.import.line'),
      align: 'end',
      cell: (row) => format.number(row.line),
    },
    {
      key: 'column',
      header: t('admin.users.import.column'),
      cell: (row) => row.column ?? '–',
    },
    {
      key: 'message',
      header: t('admin.users.import.reason'),
      cell: (row) => row.message,
    },
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('admin.users.import.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button type="submit" form={`${fileId}-form`} disabled={busy}>
            {t('admin.users.import.submit')}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p>{t('admin.users.import.intro')}</p>
        <p>
          <strong>{t('admin.users.import.columns')}</strong> <code>email, display_name, roles</code>
          <br />
          {t('admin.users.import.rolesHint')}
        </p>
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
            label={t('admin.users.import.file')}
            error={problem?.message}
            onChange={(changed) => {
              setFile(changed.target.files?.[0] ?? null);
              setProblem(undefined);
              setReport(null);
            }}
          />
          {problem?.detail === undefined ? null : (
            <p className="admin-report-detail">
              <span>{t('admin.users.import.serverDetail')}</span> <code>{problem.detail}</code>
            </p>
          )}
        </form>

        {report === null ? null : (
          <div ref={reportRef} tabIndex={-1} className="stack admin-notice">
            <Alert
              variant={report.rejected.length === 0 ? 'success' : 'warning'}
              title={t('admin.users.import.reportTitle')}
            >
              {t('admin.users.import.summary', {
                created: format.number(report.created),
                skipped: format.number(report.skipped),
                total: format.number(report.total),
              })}
            </Alert>
            {report.rejected.length === 0 ? null : (
              <Table
                caption={t('admin.users.import.rejectedCaption')}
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
