/** Locale selection for formatted output (Req 13.5). */
export const FALLBACK_LOCALE = 'de';

function valid(tag: string | undefined): string | undefined {
  if (tag === undefined || tag === '' || tag === '*') return undefined;
  try {
    return Intl.getCanonicalLocales(tag)[0];
  } catch {
    return undefined;
  }
}

/**
 * The explicitly requested locale if valid, else the first valid `Accept-Language` tag, else
 * German.
 */
export function resolveLocale(requested?: string, acceptLanguage?: string): string {
  const explicit = valid(requested?.trim());
  if (explicit !== undefined) return explicit;
  for (const part of (acceptLanguage ?? '').split(',')) {
    const found = valid(part.split(';')[0]?.trim());
    if (found !== undefined) return found;
  }
  return FALLBACK_LOCALE;
}

/**
 * A calendar date (`YYYY-MM-DD`) in its long local form for printed documents, such as
 * "15. Juni 2024" or "15 June 2024" (Req 13.5). The PDF texts exist in German and English and the
 * standard PDF fonts cannot print other scripts, so other languages get the German form. Input
 * that is not a plain date is returned unchanged.
 */
export function formatDocumentDate(isoDate: string, locale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (match === null) return isoDate;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const language = languageOf(locale);
  try {
    return new Intl.DateTimeFormat(language === 'en' || language === 'de' ? locale : 'de', {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(date);
  } catch {
    return isoDate;
  }
}

/** Language subtag of a locale, e.g. `en` for `en-GB`. */
export function languageOf(locale: string): string {
  return locale.split('-')[0]?.toLowerCase() ?? FALLBACK_LOCALE;
}
