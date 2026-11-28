import type { PublicEvent } from '../../api';
import { useI18n } from '../../i18n';

/** Name, date, place and deadline of the event, in the visitor's language (Req 13.5). */
export function EventSummary({ event }: { event: PublicEvent }) {
  const { t, format } = useI18n();
  return (
    <div className="registration-event">
      <h2 className="registration-event__name">{event.name}</h2>
      <dl className="registration-event__facts">
        <dt>{t('registration.event.date')}</dt>
        <dd>
          <time dateTime={event.date}>{format.isoDate(event.date, { dateStyle: 'full' })}</time>
        </dd>
        <dt>{t('registration.event.location')}</dt>
        <dd>{event.location}</dd>
        <dt>{t('registration.event.deadline')}</dt>
        <dd>
          <time dateTime={new Date(event.registrationDeadline).toISOString()}>
            {format.dateTime(event.registrationDeadline)}
          </time>
        </dd>
      </dl>
    </div>
  );
}
