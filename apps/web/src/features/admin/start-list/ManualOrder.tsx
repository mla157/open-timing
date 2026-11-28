import { useEffect, useId, useRef, useState } from 'react';
import type { RegistrationView } from '../../../api';
import { Button } from '../../../components/Button';
import { VisuallyHidden } from '../../../components/VisuallyHidden';
import { useI18n } from '../../../i18n';

export interface ManualOrderProps {
  /** The registrations that still need a start number, in their current order. */
  registrations: readonly RegistrationView[];
  /** Called with the ids in the order the organizer chose. */
  onChange: (orderedIds: string[]) => void;
}

/**
 * Puts the start order by hand (Req 4.4, order "manual"). Each entry has buttons to move it up
 * or down, so the list works with keyboard and screen reader without dragging. Focus follows the
 * moved entry, and the new position is announced.
 */
export function ManualOrder({ registrations, onChange }: ManualOrderProps) {
  const { t, format } = useI18n();
  const prefix = useId();
  const [order, setOrder] = useState<string[]>(() => registrations.map((r) => r.id));
  const [announcement, setAnnouncement] = useState('');
  const moved = useRef<{ id: string; direction: 'up' | 'down' } | null>(null);

  useEffect(() => {
    onChange(order);
  }, [order, onChange]);

  useEffect(() => {
    const target = moved.current;
    if (target === null) return;
    moved.current = null;
    const position = order.indexOf(target.id);
    // At the end of the list the pressed button is disabled: focus goes to the other one.
    const wanted =
      target.direction === 'up' && position === 0
        ? 'down'
        : target.direction === 'down' && position === order.length - 1
          ? 'up'
          : target.direction;
    document.getElementById(`${prefix}-${target.id}-${wanted}`)?.focus();
  }, [order, prefix]);

  const byId = new Map(registrations.map((r) => [r.id, r]));
  const name = (id: string) => {
    const registration = byId.get(id);
    return registration === undefined ? '' : `${registration.lastName}, ${registration.firstName}`;
  };

  const move = (id: string, direction: 'up' | 'down') => {
    const from = order.indexOf(id);
    const to = direction === 'up' ? from - 1 : from + 1;
    if (from < 0 || to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, id);
    moved.current = { id, direction };
    setOrder(next);
    setAnnouncement(
      t('admin.startList.manual.moved', {
        name: name(id),
        position: format.number(to + 1),
        total: format.number(next.length),
      }),
    );
  };

  return (
    <div className="stack">
      <ol className="admin-manual-order" aria-label={t('admin.startList.manual.listLabel')}>
        {order.map((id, index) => (
          <li key={id}>
            <span className="admin-manual-order__name">{name(id)}</span>
            <span className="admin-row-actions">
              <Button
                id={`${prefix}-${id}-up`}
                variant="secondary"
                disabled={index === 0}
                aria-label={t('admin.startList.manual.up', { name: name(id) })}
                onClick={() => {
                  move(id, 'up');
                }}
              >
                <span aria-hidden="true">↑</span>
              </Button>
              <Button
                id={`${prefix}-${id}-down`}
                variant="secondary"
                disabled={index === order.length - 1}
                aria-label={t('admin.startList.manual.down', { name: name(id) })}
                onClick={() => {
                  move(id, 'down');
                }}
              >
                <span aria-hidden="true">↓</span>
              </Button>
            </span>
          </li>
        ))}
      </ol>
      <VisuallyHidden role="status">{announcement}</VisuallyHidden>
    </div>
  );
}
