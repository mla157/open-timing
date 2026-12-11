import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useApi, type CertificateLayout, type EventView } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Checkbox } from '../../../components/Checkbox';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { Select } from '../../../components/Select';
import { TextArea } from '../../../components/TextArea';
import { TextField } from '../../../components/TextField';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import { useEvent } from '../events/event-context';
import { DownloadButton } from '../lib/download';
import { serverProblems } from '../lib/field-errors';
import { useNotice } from '../lib/notice';

/** Placeholders of the certificate text (Req 9.5), as the server replaces them. */
export const CERTIFICATE_PLACEHOLDERS = [
  'firstName',
  'lastName',
  'name',
  'event',
  'date',
  'location',
  'rank',
  'ageGroup',
  'ageGroupRank',
  'time',
] as const;

export const MAX_TEMPLATE_LENGTH = 2000;
/** The server accepts images up to 2 MiB. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg'];

type ImageKind = 'logo' | 'background';

/**
 * `/admin/events/:eventId/certificates`: turns certificates on or off (Req 9.7), the text with
 * placeholders (Req 9.5), the logo or background image (Req 9.4) and the combined PDF (Req 9.8).
 */
export default function CertificatesPage() {
  const { t, locale } = useI18n();
  const api = useApi();
  const { event, update } = useEvent();
  const { notice, show } = useNotice();
  const prefix = useId();
  usePageTitle(`${t('admin.certificates.title')} – ${event.name}`);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<EventView>, success: string): Promise<boolean> => {
    setBusy(true);
    try {
      update(await action());
      show(success);
      return true;
    } catch (error) {
      show(describeError(t, error), { variant: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  // --- switch ---------------------------------------------------------------------------
  const [enabled, setEnabled] = useState(event.certificatesEnabled);

  // --- layout ---------------------------------------------------------------------------
  const [layout, setLayout] = useState<CertificateLayout>(event.certificateLayout ?? 'landscape');

  // --- text -----------------------------------------------------------------------------
  const [text, setText] = useState(event.certificateTemplate ?? '');
  const [textError, setTextError] = useState<string>();
  const [caret, setCaret] = useState<number | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const visited = useRef(false);
  const textId = `${prefix}-text`;

  useEffect(() => {
    if (caret === null) return;
    textRef.current?.focus();
    textRef.current?.setSelectionRange(caret, caret);
    setCaret(null);
  }, [caret]);

  const insert = (placeholder: string) => {
    const token = `{${placeholder}}`;
    // A field that never had focus reports the caret at its start. Then the text is extended.
    const start = (visited.current ? textRef.current?.selectionStart : undefined) ?? text.length;
    const end = (visited.current ? textRef.current?.selectionEnd : undefined) ?? text.length;
    setText(`${text.slice(0, start)}${token}${text.slice(end)}`);
    setCaret(start + token.length);
  };

  const saveText = (submitted: FormEvent) => {
    submitted.preventDefault();
    if (text.length > MAX_TEMPLATE_LENGTH) {
      setTextError(t('admin.common.fieldErrors.tooLong', { max: MAX_TEMPLATE_LENGTH }));
      return;
    }
    setTextError(undefined);
    void run(
      () => api.events.update(event.id, { certificateTemplate: text.trim() === '' ? null : text }),
      t('admin.certificates.textSaved'),
    );
  };

  const restoreDefaultText = async () => {
    if (
      await run(
        () => api.events.update(event.id, { certificateTemplate: null }),
        t('admin.certificates.defaultRestored'),
      )
    ) {
      setText('');
      setTextError(undefined);
    }
  };

  // --- image ----------------------------------------------------------------------------
  const [kind, setKind] = useState<ImageKind>('logo');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string>();
  const [uploadedKind, setUploadedKind] = useState<ImageKind>();
  const [version, setVersion] = useState(0);
  const [imageState, setImageState] = useState<'unknown' | 'present' | 'absent'>('unknown');
  const [deleteAsk, setDeleteAsk] = useState(false);
  const fileId = `${prefix}-file`;

  const upload = async (submitted: FormEvent) => {
    submitted.preventDefault();
    if (file === null) {
      setFileError(t('admin.certificates.imageNoFile'));
      return;
    }
    if (!IMAGE_TYPES.includes(file.type)) {
      setFileError(t('admin.certificates.imageWrongType'));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setFileError(t('admin.certificates.imageTooLarge'));
      return;
    }
    setFileError(undefined);
    setBusy(true);
    try {
      await api.certificates.uploadImage(event.id, kind, file);
      setUploadedKind(kind);
      setImageState('unknown');
      setVersion((n) => n + 1);
      show(
        t(kind === 'logo' ? 'admin.certificates.logoSaved' : 'admin.certificates.backgroundSaved'),
      );
    } catch (error) {
      const problems = serverProblems(t, error);
      setFileError(problems.general[0] ?? describeError(t, error));
    } finally {
      setBusy(false);
    }
  };

  const deleteImage = async () => {
    setDeleteAsk(false);
    setBusy(true);
    try {
      await api.certificates.deleteImage(event.id);
      setImageState('absent');
      setUploadedKind(undefined);
      show(t('admin.certificates.imageDeleted'), { focus: true });
    } catch (error) {
      show(describeError(t, error), { variant: 'error', focus: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <h1>{t('admin.certificates.title')}</h1>
      {notice}

      <section className="stack" aria-labelledby={`${prefix}-switch`}>
        <h2 id={`${prefix}-switch`}>{t('admin.certificates.switchHeading')}</h2>
        <form
          className="stack"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            void run(
              () => api.events.update(event.id, { certificatesEnabled: enabled }),
              t(enabled ? 'admin.certificates.enabled' : 'admin.certificates.disabled'),
            );
          }}
        >
          <Checkbox
            label={t('admin.certificates.enable')}
            hint={t('admin.certificates.enableHint')}
            checked={enabled}
            onChange={(changed) => {
              setEnabled(changed.target.checked);
            }}
          />
          <div>
            <Button type="submit" variant="secondary" disabled={busy}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </section>

      <section className="stack" aria-labelledby={`${prefix}-layout`}>
        <h2 id={`${prefix}-layout`}>{t('admin.certificates.layoutHeading')}</h2>
        <form
          className="stack"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            void run(
              () => api.events.update(event.id, { certificateLayout: layout }),
              t('admin.certificates.layoutSaved'),
            );
          }}
        >
          <Select
            label={t('admin.certificates.layout')}
            hint={t('admin.certificates.layoutHint')}
            value={layout}
            options={[
              { value: 'landscape', label: t('admin.certificates.layouts.landscape') },
              { value: 'portrait', label: t('admin.certificates.layouts.portrait') },
            ]}
            onChange={(changed) => {
              setLayout(changed.target.value as CertificateLayout);
            }}
          />
          <div>
            <Button type="submit" variant="secondary" disabled={busy}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </section>

      <section className="stack" aria-labelledby={`${prefix}-text-heading`}>
        <h2 id={`${prefix}-text-heading`}>{t('admin.certificates.textHeading')}</h2>
        <form className="admin-form stack" noValidate onSubmit={saveText}>
          <TextArea
            id={textId}
            ref={textRef}
            label={t('admin.certificates.text')}
            hint={t('admin.certificates.textHint')}
            rows={12}
            value={text}
            error={textError}
            onFocus={() => {
              visited.current = true;
            }}
            onChange={(changed) => {
              setText(changed.target.value);
            }}
          />
          <div className="admin-toolbar admin-toolbar--wrap">
            <Button type="submit" disabled={busy}>
              {t('common.save')}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void restoreDefaultText();
              }}
            >
              {t('admin.certificates.useDefault')}
            </Button>
          </div>
        </form>
        <h3>{t('admin.certificates.placeholdersHeading')}</h3>
        <p>{t('admin.certificates.placeholdersText')}</p>
        <ul className="admin-placeholders">
          {CERTIFICATE_PLACEHOLDERS.map((placeholder) => (
            <li key={placeholder}>
              <Button
                variant="secondary"
                aria-label={t('admin.certificates.insert', { placeholder: `{${placeholder}}` })}
                onClick={() => {
                  insert(placeholder);
                }}
              >
                <code>{`{${placeholder}}`}</code>
              </Button>
              <span>{t(`admin.certificates.placeholders.${placeholder}`)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="stack" aria-labelledby={`${prefix}-image-heading`}>
        <h2 id={`${prefix}-image-heading`}>{t('admin.certificates.imageHeading')}</h2>
        <p>{t('admin.certificates.imageText')}</p>
        <div className="admin-image-preview">
          <img
            key={version}
            src={`${api.certificates.imageUrl(event.id)}?v=${version}`}
            alt={t('admin.certificates.imageAlt')}
            hidden={imageState !== 'present'}
            onLoad={() => {
              setImageState('present');
            }}
            onError={() => {
              setImageState('absent');
            }}
          />
          {imageState === 'present' ? (
            <p>
              {uploadedKind === undefined
                ? t('admin.certificates.imageCurrent')
                : t('admin.certificates.imageCurrentKind', {
                    kind: t(`admin.certificates.kinds.${uploadedKind}`),
                  })}
            </p>
          ) : null}
          {imageState === 'absent' ? <p>{t('admin.certificates.imageNone')}</p> : null}
        </div>
        <form
          className="admin-form stack"
          noValidate
          onSubmit={(submitted) => {
            void upload(submitted);
          }}
        >
          <Select
            label={t('admin.certificates.imageKind')}
            value={kind}
            options={[
              { value: 'logo', label: t('admin.certificates.kinds.logo') },
              { value: 'background', label: t('admin.certificates.kinds.background') },
            ]}
            onChange={(changed) => {
              setKind(changed.target.value === 'background' ? 'background' : 'logo');
            }}
          />
          <TextField
            id={fileId}
            type="file"
            accept="image/png,image/jpeg"
            label={t('admin.certificates.imageFile')}
            hint={t('admin.certificates.imageFileHint')}
            error={fileError}
            onChange={(changed) => {
              setFile(changed.target.files?.[0] ?? null);
              setFileError(undefined);
            }}
          />
          <div className="admin-toolbar admin-toolbar--wrap">
            <Button type="submit" disabled={busy}>
              {t('admin.certificates.imageUpload')}
            </Button>
            {imageState === 'present' ? (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setDeleteAsk(true);
                }}
              >
                {t('admin.certificates.imageDelete')}
              </Button>
            ) : null}
          </div>
        </form>
      </section>

      <section className="stack" aria-labelledby={`${prefix}-all`}>
        <h2 id={`${prefix}-all`}>{t('admin.certificates.allHeading')}</h2>
        <p>{t('admin.certificates.allText')}</p>
        {!event.certificatesEnabled ? (
          <Alert variant="info">{t('admin.certificates.allDisabledNote')}</Alert>
        ) : null}
        <DownloadButton
          fallbackName={`certificates-${event.id}.pdf`}
          load={() => api.certificates.combinedPdf(event.id, locale)}
        >
          {t('admin.certificates.allDownload')}
        </DownloadButton>
        <DownloadButton
          variant="secondary"
          fallbackName={`start-numbers-${event.id}.pdf`}
          load={() => api.certificates.startNumbersPdf(event.id)}
        >
          {t('admin.certificates.startNumbersDownload')}
        </DownloadButton>
      </section>

      <ConfirmDialog
        open={deleteAsk}
        title={t('admin.certificates.imageDeleteTitle')}
        confirmLabel={t('admin.certificates.imageDelete')}
        danger
        onConfirm={() => {
          void deleteImage();
        }}
        onCancel={() => {
          setDeleteAsk(false);
        }}
      >
        <p>{t('admin.certificates.imageDeleteBody')}</p>
      </ConfirmDialog>
    </div>
  );
}
