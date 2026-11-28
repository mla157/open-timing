import { useState, type ReactNode } from 'react';
import type { DownloadedFile } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button, type ButtonVariant } from '../../../components/Button';
import { describeError, useT } from '../../../i18n';

/** Hands a downloaded file to the browser's save function. */
export function saveFile(file: DownloadedFile, fallbackName: string): void {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename ?? fallbackName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The browser has started reading the blob once the click is handled.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export interface DownloadButtonProps {
  /** Fetches the file, for example `() => api.registrations.exportCsv(eventId)`. */
  load: () => Promise<DownloadedFile>;
  /** Name of the saved file when the server sent none. */
  fallbackName: string;
  variant?: ButtonVariant;
  children: ReactNode;
}

/**
 * A button that downloads a file. A failed download (no permission, nothing to export, network)
 * is explained next to the button, instead of saving the error answer as a file.
 */
export function DownloadButton({
  load,
  fallbackName,
  variant = 'secondary',
  children,
}: DownloadButtonProps) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const download = async () => {
    setBusy(true);
    setError(undefined);
    try {
      saveFile(await load(), fallbackName);
    } catch (failure) {
      setError(describeError(t, failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-download">
      <Button
        variant={variant}
        disabled={busy}
        onClick={() => {
          void download();
        }}
      >
        {children}
      </Button>
      {error === undefined ? null : <Alert variant="error">{error}</Alert>}
    </div>
  );
}
