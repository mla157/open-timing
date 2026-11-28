import type { AgeGroup, RegistrationView } from '../../../api';
import type { SortState } from '../../../components/Table';

export type AssignmentFilter = 'all' | 'unassigned' | 'assigned';

/** Lower case without accents, so `muller` finds `Müller`. */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

/**
 * Whether a registration matches what the organizer typed into the search field (Req 4.1): every
 * word must appear in the first name, last name, start number or transponder code. The order of
 * the words does not matter, so `Anna Muster` and `Muster Anna` find the same person.
 */
export function matchesSearch(registration: RegistrationView, query: string): boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalize(
    [
      registration.firstName,
      registration.lastName,
      registration.startNumber?.toString() ?? '',
      registration.transponderCode ?? '',
    ].join(' '),
  );
  return words.every((word) => haystack.includes(word));
}

export function filterRegistrations(
  registrations: readonly RegistrationView[],
  query: string,
  assignment: AssignmentFilter,
): RegistrationView[] {
  return registrations.filter(
    (registration) =>
      (assignment === 'all' || registration.assignmentStatus === assignment) &&
      matchesSearch(registration, query),
  );
}

type SortValue = string | number | undefined;

/** The value a column sorts by. A missing value (no start number yet) is listed last. */
export function sortValueOf(
  registration: RegistrationView,
  key: string,
  groupName: (groupId: string | undefined) => string | undefined,
): SortValue {
  switch (key) {
    case 'startNumber':
      return registration.startNumber;
    case 'name':
      return `${registration.lastName} ${registration.firstName}`;
    case 'birthDate':
      return registration.birthDate;
    case 'gender':
      return registration.gender;
    case 'ageGroup':
      // Registrations without an age group come first, where the organizer looks for them.
      return registration.assignmentStatus === 'unassigned'
        ? ''
        : (groupName(registration.ageGroupId) ?? '');
    case 'transponderCode':
      return registration.transponderCode;
    case 'participationStatus':
      return registration.participationStatus;
    default:
      return undefined;
  }
}

/** Sorts a copy of `registrations`; the table shows the sort state and the page shows the result. */
export function sortRegistrations(
  registrations: readonly RegistrationView[],
  sort: SortState | null,
  collator: Intl.Collator,
  groups: readonly AgeGroup[],
): RegistrationView[] {
  if (sort === null) return [...registrations];
  const groupName = (id: string | undefined) => groups.find((group) => group.id === id)?.name;
  const sign = sort.direction === 'ascending' ? 1 : -1;
  return [...registrations].sort((a, b) => {
    const x = sortValueOf(a, sort.key, groupName);
    const y = sortValueOf(b, sort.key, groupName);
    if (x === undefined || y === undefined) {
      return x === y ? 0 : x === undefined ? 1 : -1;
    }
    const order =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : collator.compare(String(x), String(y));
    return sign * order;
  });
}
