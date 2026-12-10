import { AGE_BASES, TIME_RESOLUTIONS } from '@open-timing/shared';
import type {
  AgeBasis,
  CreateEventInput,
  EventTemplateSettings,
  EventView,
  TimeResolution,
  UpdateEventInput,
} from '../../../api';
import type { Translate } from '../../../i18n';
import { fromLocalInputValue, toLocalInputValue } from '../lib/datetime';
import type { FieldErrors } from '../lib/field-errors';
import { msToSecondsText, parseDecimal, parseWholeNumber } from '../lib/numbers';

/** What the event form holds: every input as text, named like the server's field. */
export interface EventValues {
  name: string;
  date: string;
  location: string;
  registrationDeadline: string;
  participantLimit: string;
  /** Seconds, possibly with decimals. The server counts milliseconds. */
  startInterval: string;
  ageBasis: AgeBasis;
  timeResolution: TimeResolution;
  maxRecordsPerNumber: string;
  transponderIntervalMs: string;
  transponderCodeLength: string;
  syncThresholdMs: string;
  registrationOpen: boolean;
  emailConfirmationEnabled: boolean;
  privacyNotice: string;
}

export const DEFAULT_SYNC_THRESHOLD_MS = 100;

export function emptyEventValues(): EventValues {
  return {
    name: '',
    date: '',
    location: '',
    registrationDeadline: '',
    participantLimit: '',
    startInterval: '',
    ageBasis: 'event_date',
    timeResolution: 'milliseconds',
    maxRecordsPerNumber: '',
    transponderIntervalMs: '',
    transponderCodeLength: '',
    syncThresholdMs: String(DEFAULT_SYNC_THRESHOLD_MS),
    registrationOpen: false,
    emailConfirmationEnabled: false,
    privacyNotice: '',
  };
}

const text = (value: number | undefined): string => (value === undefined ? '' : String(value));

export function valuesFromEvent(event: EventView): EventValues {
  return {
    name: event.name,
    date: event.date,
    location: event.location,
    registrationDeadline: toLocalInputValue(event.registrationDeadline),
    participantLimit: text(event.participantLimit),
    startInterval: event.startInterval === undefined ? '' : msToSecondsText(event.startInterval),
    ageBasis: event.ageBasis,
    timeResolution: event.timeResolution,
    maxRecordsPerNumber: text(event.maxRecordsPerNumber),
    transponderIntervalMs: text(event.transponderIntervalMs),
    transponderCodeLength: text(event.transponderCodeLength),
    syncThresholdMs: String(event.syncThresholdMs),
    registrationOpen: event.registrationOpen,
    emailConfirmationEnabled: event.emailConfirmationEnabled,
    privacyNotice: event.privacyNotice,
  };
}

/**
 * Form values of an event template (roadmap 4.6). Name, date, place and deadline stay empty:
 * they belong to the new event. Settings the form does not show (type, certificates) are left
 * to the server, which fills them from the template.
 */
export function valuesFromTemplate(settings: EventTemplateSettings): EventValues {
  const optionalText = (value: number | undefined): string =>
    value === undefined ? '' : String(value);
  return {
    ...emptyEventValues(),
    participantLimit: optionalText(settings.participantLimit),
    startInterval:
      settings.startInterval === undefined ? '' : msToSecondsText(settings.startInterval),
    ageBasis: settings.ageBasis,
    timeResolution: settings.timeResolution,
    maxRecordsPerNumber: optionalText(settings.maxRecordsPerNumber),
    transponderIntervalMs: optionalText(settings.transponderIntervalMs),
    transponderCodeLength: optionalText(settings.transponderCodeLength),
    syncThresholdMs: String(settings.syncThresholdMs),
    emailConfirmationEnabled: settings.emailConfirmationEnabled,
    privacyNotice: settings.privacyNotice,
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Checks the form the way the server will (Req 2.1) and words each problem. A saved event always
 * has a privacy notice, so the field may only be empty while creating (the default text is used).
 */
export function validateEventValues(
  t: Translate,
  values: EventValues,
  mode: 'create' | 'edit',
): FieldErrors {
  const errors: Record<string, string> = {};
  const required = t('admin.common.fieldErrors.required');

  const name = values.name.trim();
  if (name === '') errors['name'] = required;
  else if (name.length > 200) errors['name'] = t('admin.common.fieldErrors.tooLong', { max: 200 });

  if (!ISO_DATE.test(values.date)) {
    errors['date'] = values.date === '' ? required : t('admin.common.fieldErrors.date');
  }

  const location = values.location.trim();
  if (location === '') errors['location'] = required;
  else if (location.length > 200) {
    errors['location'] = t('admin.common.fieldErrors.tooLong', { max: 200 });
  }

  if (fromLocalInputValue(values.registrationDeadline) === undefined) {
    errors['registrationDeadline'] =
      values.registrationDeadline === '' ? required : t('admin.common.fieldErrors.dateTime');
  }

  const optionalWhole = (field: keyof EventValues, minimum: number) => {
    const raw = String(values[field]);
    if (raw.trim() === '') return;
    const number = parseWholeNumber(raw);
    if (number === undefined) errors[field] = t('admin.common.fieldErrors.integer');
    else if (number < minimum) errors[field] = t('admin.common.fieldErrors.min', { min: minimum });
  };
  optionalWhole('participantLimit', 1);
  optionalWhole('maxRecordsPerNumber', 1);
  optionalWhole('transponderIntervalMs', 0);
  optionalWhole('transponderCodeLength', 1);
  const codeLength = parseWholeNumber(values.transponderCodeLength);
  if (codeLength !== undefined && codeLength > 100) {
    errors['transponderCodeLength'] = t('admin.common.fieldErrors.max', { max: 100 });
  }

  if (values.startInterval.trim() !== '') {
    const seconds = parseDecimal(values.startInterval);
    if (seconds === undefined) errors['startInterval'] = t('admin.common.fieldErrors.decimal');
    else if (Math.round(seconds * 1000) < 1) {
      errors['startInterval'] = t('admin.common.fieldErrors.positive');
    }
  }

  if (values.syncThresholdMs.trim() === '') errors['syncThresholdMs'] = required;
  else if (parseWholeNumber(values.syncThresholdMs) === undefined) {
    errors['syncThresholdMs'] = t('admin.common.fieldErrors.integer');
  }

  if (!AGE_BASES.includes(values.ageBasis))
    errors['ageBasis'] = t('admin.common.fieldErrors.choice');
  if (!TIME_RESOLUTIONS.includes(values.timeResolution)) {
    errors['timeResolution'] = t('admin.common.fieldErrors.choice');
  }
  if (values.privacyNotice.length > 5000) {
    errors['privacyNotice'] = t('admin.common.fieldErrors.tooLong', { max: 5000 });
  } else if (mode === 'edit' && values.privacyNotice.trim() === '') {
    errors['privacyNotice'] = required;
  }
  return errors;
}

const wholeOrUndefined = (value: string): number | undefined =>
  value.trim() === '' ? undefined : parseWholeNumber(value);

function intervalMs(value: string): number | undefined {
  const seconds = value.trim() === '' ? undefined : parseDecimal(value);
  return seconds === undefined ? undefined : Math.round(seconds * 1000);
}

/** The body of `POST /api/events`. Empty optional inputs are left out. */
export function toCreateInput(values: EventValues): CreateEventInput {
  const participantLimit = wholeOrUndefined(values.participantLimit);
  const startInterval = intervalMs(values.startInterval);
  const maxRecordsPerNumber = wholeOrUndefined(values.maxRecordsPerNumber);
  const transponderIntervalMs = wholeOrUndefined(values.transponderIntervalMs);
  const transponderCodeLength = wholeOrUndefined(values.transponderCodeLength);
  const privacyNotice = values.privacyNotice.trim();
  return {
    name: values.name.trim(),
    date: values.date,
    location: values.location.trim(),
    registrationDeadline: fromLocalInputValue(values.registrationDeadline) ?? 0,
    registrationOpen: values.registrationOpen,
    ageBasis: values.ageBasis,
    timeResolution: values.timeResolution,
    syncThresholdMs: parseWholeNumber(values.syncThresholdMs) ?? DEFAULT_SYNC_THRESHOLD_MS,
    emailConfirmationEnabled: values.emailConfirmationEnabled,
    ...(participantLimit !== undefined ? { participantLimit } : {}),
    ...(startInterval !== undefined ? { startInterval } : {}),
    ...(maxRecordsPerNumber !== undefined ? { maxRecordsPerNumber } : {}),
    ...(transponderIntervalMs !== undefined ? { transponderIntervalMs } : {}),
    ...(transponderCodeLength !== undefined ? { transponderCodeLength } : {}),
    // Without a text the server uses its default notice (Req 12.3).
    ...(privacyNotice !== '' ? { privacyNotice: values.privacyNotice } : {}),
  };
}

/**
 * The body of `PATCH /api/events/:id`: only what differs from the saved event. A cleared
 * optional input becomes `null`, which removes the setting. Registration open or closed is
 * not part of it: it has its own buttons that apply at once (Req 2.3).
 */
export function toUpdateInput(values: EventValues, event: EventView): UpdateEventInput {
  const patch: UpdateEventInput = {};
  const name = values.name.trim();
  const location = values.location.trim();
  const deadline = fromLocalInputValue(values.registrationDeadline);
  const syncThresholdMs = parseWholeNumber(values.syncThresholdMs);
  if (name !== event.name) patch.name = name;
  if (values.date !== event.date) patch.date = values.date;
  if (location !== event.location) patch.location = location;
  if (deadline !== undefined && deadline !== event.registrationDeadline) {
    patch.registrationDeadline = deadline;
  }
  if (values.ageBasis !== event.ageBasis) patch.ageBasis = values.ageBasis;
  if (values.timeResolution !== event.timeResolution) patch.timeResolution = values.timeResolution;
  if (syncThresholdMs !== undefined && syncThresholdMs !== event.syncThresholdMs) {
    patch.syncThresholdMs = syncThresholdMs;
  }
  if (values.emailConfirmationEnabled !== event.emailConfirmationEnabled) {
    patch.emailConfirmationEnabled = values.emailConfirmationEnabled;
  }
  if (values.privacyNotice !== event.privacyNotice) patch.privacyNotice = values.privacyNotice;

  // An optional setting that was emptied is removed on the server with `null`.
  const wanted = {
    participantLimit: wholeOrUndefined(values.participantLimit),
    startInterval: intervalMs(values.startInterval),
    maxRecordsPerNumber: wholeOrUndefined(values.maxRecordsPerNumber),
    transponderIntervalMs: wholeOrUndefined(values.transponderIntervalMs),
    transponderCodeLength: wholeOrUndefined(values.transponderCodeLength),
  };
  for (const key of Object.keys(wanted) as (keyof typeof wanted)[]) {
    if (wanted[key] !== event[key]) patch[key] = wanted[key] ?? null;
  }
  return patch;
}
