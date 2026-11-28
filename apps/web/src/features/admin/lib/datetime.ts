const pad = (value: number, length = 2): string => String(value).padStart(length, '0');

/**
 * Epoch milliseconds as the value of an `<input type="datetime-local">` in the browser's time
 * zone: `2027-05-12T09:30` (with seconds: `2027-05-12T09:30:15`).
 */
export function toLocalInputValue(epochMs: number, withSeconds = false): string {
  const date = new Date(epochMs);
  const day = `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return `${day}T${time}${withSeconds ? `:${pad(date.getSeconds())}` : ''}`;
}

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** The reverse of `toLocalInputValue`; undefined for an empty or invalid value. */
export function fromLocalInputValue(value: string): number | undefined {
  const match = LOCAL_DATE_TIME.exec(value.trim());
  if (match === null) return undefined;
  const part = (index: number): number => Number(match[index] ?? 0);
  const [year, month, day] = [part(1), part(2), part(3)];
  const date = new Date(year, month - 1, day, part(4), part(5), part(6));
  // `new Date(2027, 1, 31)` rolls over to March: reject dates that do not exist.
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return undefined;
  }
  const time = date.getTime();
  return Number.isNaN(time) ? undefined : time;
}
