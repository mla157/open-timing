import type { messages as coreMessages } from './locales/de';

/** A (nested) dictionary of translated texts. */
export interface Messages {
  readonly [key: string]: string | Messages;
}

/** The same shape as `T`, with the leaves free to hold any text. `en` must match `de` exactly. */
export type Translation<T> = {
  [K in keyof T]: T[K] extends string ? string : Translation<T[K]>;
};

/**
 * Feature namespaces. Every `features/<name>/messages.ts` adds its own entry by module
 * augmentation, so no shared file changes when a feature adds texts (see apps/web/README.md):
 *
 *     declare module '../../i18n/types' {
 *       interface FeatureMessages { registration: typeof de }
 *     }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface FeatureMessages {}

export type CoreMessages = typeof coreMessages;
export type AllMessages = CoreMessages & FeatureMessages;

type Join<Prefix extends string, Key extends string> = Prefix extends '' ? Key : `${Prefix}.${Key}`;

type FlattenKeys<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string
    ? Join<Prefix, K>
    : FlattenKeys<T[K], Join<Prefix, K>>;
}[keyof T & string];

/** Every translation key, e.g. `common.save` or `registration.title`. */
export type MessageKey = FlattenKeys<AllMessages>;

/** Plural messages are stored as `<key>_one` and `<key>_other`; this is the shared `<key>`. */
export type PluralMessageKey = MessageKey extends infer K
  ? K extends `${infer Base}_other`
    ? Base
    : never
  : never;

export type TranslateParams = Readonly<Record<string, string | number>>;
export type PluralParams = TranslateParams & { readonly count: number };

export interface Translate {
  (key: MessageKey, params?: TranslateParams): string;
  /** Picks `<key>_one` / `<key>_other` (any CLDR category) by `params.count`. */
  (key: PluralMessageKey, params: PluralParams): string;
  /** Whether a key exists in the active language or the German fallback. */
  has(key: string): boolean;
}
