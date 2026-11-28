import type { PublicEvent, RegistrationClosedReason } from '../../api';
import { Alert } from '../../components/Alert';
import { useI18n, type MessageKey } from '../../i18n';

const REASON_KEYS = {
  closed: 'registration.closed.closed',
  deadline_passed: 'registration.closed.deadlinePassed',
  limit_reached: 'registration.closed.limitReached',
} as const satisfies Record<RegistrationClosedReason, MessageKey>;

/** Says why nobody can register any more. The form is not shown with it (Req 1.6). */
export function ClosedNotice({
  event,
  reason,
}: {
  event: PublicEvent;
  reason: RegistrationClosedReason;
}) {
  const { t, format } = useI18n();
  return (
    <Alert variant="warning" title={t('registration.closed.title')}>
      <p>{t(REASON_KEYS[reason], { deadline: format.dateTime(event.registrationDeadline) })}</p>
      <p>{t('registration.closed.help')}</p>
    </Alert>
  );
}
