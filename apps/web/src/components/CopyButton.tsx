import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { Button } from './Button';

export interface CopyButtonProps {
  /** The text that is copied, for example an absolute URL. */
  value: string;
  /** Overrides the default "Copy link" label. */
  label?: string;
}

/**
 * Copies a link to the clipboard. The label confirms the copy for a few seconds; a failed
 * clipboard (permissions, insecure context) is reported in a live region instead of failing
 * silently.
 */
export function CopyButton({ value, label }: CopyButtonProps) {
  const { t } = useI18n();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (state !== 'copied') return undefined;
    const timer = window.setTimeout(() => {
      setState('idle');
    }, 3000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      setState('failed');
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          void copy();
        }}
      >
        {state === 'copied' ? t('components.copy.copied') : (label ?? t('components.copy.label'))}
      </Button>
      <span role="status" className="visually-hidden">
        {state === 'failed' ? t('components.copy.failed') : ''}
      </span>
    </>
  );
}
