import { GENDERS } from '@open-timing/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isApiError, useApi, type PublicEvent, type RegistrationClosedReason } from '../../api';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { ErrorSummary, type ErrorSummaryItem } from '../../components/ErrorSummary';
import { Select } from '../../components/Select';
import { TextField } from '../../components/TextField';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { useI18n } from '../../i18n';
import { enqueue } from './offline';
import {
  NO_FEEDBACK,
  fieldMessage,
  interpretSubmitError,
  problemMessage,
  type Feedback,
} from './problems';
import {
  EMPTY_DRAFT,
  FIELDS,
  checkRegistration,
  type FieldName,
  type RegistrationDraft,
} from './validate';

/** Ids of the controls, so that the error summary can move focus to them. */
const IDS: Record<FieldName, string> = {
  firstName: 'registration-first-name',
  lastName: 'registration-last-name',
  birthDate: 'registration-birth-date',
  gender: 'registration-gender',
  contact: 'registration-contact',
  consent: 'registration-consent',
};

/** Stands for a date the visitor started to type but did not finish. It is never valid. */
const INCOMPLETE_DATE = '?';

export interface RegistrationFormProps {
  event: PublicEvent;
  /** Put the cursor in the first field when the form appears (after "register another"). */
  focusOnMount?: boolean;
  /** The server accepted the registration. `firstName` is what the participant entered. */
  onRegistered(firstName: string): void;
  /** Without a connection: the registration is saved on the device instead. */
  onQueued(firstName: string): void;
  /** The server says registration is closed now, although the form was offered. */
  onClosed(reason: RegistrationClosedReason): void;
  /** The server no longer knows the event. */
  onNotFound(): void;
}

/**
 * The self-registration form (Req 1.1, 1.3, 12.3): privacy notice, explicit consent, checks in
 * the browser and the server's answers worded per field. Nothing is sent twice while a
 * submission is pending.
 */
export function RegistrationForm({
  event,
  focusOnMount = false,
  onRegistered,
  onQueued,
  onClosed,
  onNotFound,
}: RegistrationFormProps) {
  const api = useApi();
  const { t } = useI18n();
  const [draft, setDraft] = useState<RegistrationDraft>(EMPTY_DRAFT);
  const [feedback, setFeedback] = useState<Feedback>(NO_FEEDBACK);
  const [attempts, setAttempts] = useState(0);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const firstNameRef = useRef<HTMLInputElement>(null);
  const birthDateRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusOnMount) firstNameRef.current?.focus();
  }, [focusOnMount]);

  const change = <K extends keyof RegistrationDraft>(field: K, value: RegistrationDraft[K]) => {
    setDraft((current) => ({ ...current, [field]: value }));
  };

  const submit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    // The button is disabled while pending, but Enter in a field submits as well.
    if (submitting.current) return;
    setAttempts((n) => n + 1);

    const typed =
      draft.birthDate === '' && birthDateRef.current?.validity.badInput === true
        ? { ...draft, birthDate: INCOMPLETE_DATE }
        : draft;
    const checked = checkRegistration(typed);
    if (!checked.ok) {
      setFeedback({ fields: checked.problems });
      return;
    }

    submitting.current = true;
    setPending(true);
    setFeedback(NO_FEEDBACK);
    try {
      await api.public.register(event.id, checked.input);
      onRegistered(checked.input.firstName);
    } catch (error) {
      const outcome = interpretSubmitError(error);
      if (outcome.kind === 'closed') onClosed(outcome.reason);
      else if (outcome.kind === 'not-found') onNotFound();
      else if (isApiError(error) && error.status === 0) {
        // No connection: keep the registration on the device and send it later (roadmap 6.4).
        const saved = enqueue({
          eventId: event.id,
          input: checked.input,
          firstName: checked.input.firstName,
        });
        if (saved) onQueued(checked.input.firstName);
        else setFeedback({ fields: {}, problem: { kind: 'offlineSaveFailed' } });
      } else setFeedback(outcome.feedback);
    } finally {
      submitting.current = false;
      setPending(false);
    }
  };

  const errors: Partial<Record<FieldName, string>> = {};
  const summary: ErrorSummaryItem[] = [];
  for (const field of FIELDS) {
    const issue = feedback.fields[field];
    if (issue === undefined) continue;
    const message = fieldMessage(t, field, issue);
    errors[field] = message;
    summary.push({ targetId: IDS[field], message });
  }
  if (feedback.problem !== undefined) {
    summary.push({
      // A duplicate is about the name and birth date; the first field is where to start.
      targetId: feedback.problem.kind === 'duplicate' ? IDS.firstName : undefined,
      message: problemMessage(t, feedback.problem),
    });
  }

  const notice =
    event.privacyNotice.trim() === ''
      ? t('registration.form.privacyFallback')
      : event.privacyNotice;

  return (
    <form
      className="registration-form"
      noValidate
      onSubmit={(submitEvent) => {
        void submit(submitEvent);
      }}
    >
      <ErrorSummary
        errors={summary}
        title={
          Object.keys(feedback.fields).length === 0
            ? t('registration.errors.submitFailedTitle')
            : undefined
        }
        focusKey={attempts}
      />

      <p>
        {t('registration.form.intro')} {t('common.requiredLegend')}
      </p>

      <TextField
        ref={firstNameRef}
        id={IDS.firstName}
        label={t('registration.form.firstName')}
        required
        autoComplete="given-name"
        value={draft.firstName}
        onChange={(e) => {
          change('firstName', e.target.value);
        }}
        error={errors.firstName}
      />
      <TextField
        id={IDS.lastName}
        label={t('registration.form.lastName')}
        required
        autoComplete="family-name"
        value={draft.lastName}
        onChange={(e) => {
          change('lastName', e.target.value);
        }}
        error={errors.lastName}
      />
      {/* A date input where the browser has one; otherwise a text input that takes the same
          YYYY-MM-DD form, which the placeholder, the pattern and the hint spell out. */}
      <TextField
        ref={birthDateRef}
        id={IDS.birthDate}
        type="date"
        label={t('registration.form.birthDate')}
        hint={t('registration.form.birthDateHint')}
        required
        autoComplete="bday"
        placeholder={t('registration.form.birthDateFormat')}
        pattern="\d{4}-\d{2}-\d{2}"
        max="9999-12-31"
        value={draft.birthDate}
        onChange={(e) => {
          change('birthDate', e.target.value);
        }}
        error={errors.birthDate}
      />
      <Select
        id={IDS.gender}
        label={t('registration.form.gender')}
        required
        placeholder={t('registration.form.genderPlaceholder')}
        options={GENDERS.map((gender) => ({ value: gender, label: t(`enums.genders.${gender}`) }))}
        value={draft.gender}
        onChange={(e) => {
          change('gender', e.target.value);
        }}
        error={errors.gender}
      />
      <TextField
        id={IDS.contact}
        label={t('registration.form.contact')}
        hint={t('registration.form.contactHint')}
        required
        autoComplete="email"
        value={draft.contact}
        onChange={(e) => {
          change('contact', e.target.value);
        }}
        error={errors.contact}
      />

      <section className="registration-privacy" aria-labelledby="registration-privacy-title">
        <h2 id="registration-privacy-title" className="registration-privacy__title">
          {t('registration.form.privacyTitle')}
        </h2>
        <p className="registration-privacy__text">{notice}</p>
      </section>
      <Checkbox
        id={IDS.consent}
        label={t('registration.form.consent')}
        required
        checked={draft.consent}
        onChange={(e) => {
          change('consent', e.target.checked);
        }}
        error={errors.consent}
      />

      <Button type="submit" className="registration-form__submit" disabled={pending}>
        {pending ? t('registration.form.submitting') : t('registration.form.submit')}
      </Button>
      <VisuallyHidden role="status">
        {pending ? t('registration.form.submitting') : ''}
      </VisuallyHidden>
    </form>
  );
}
