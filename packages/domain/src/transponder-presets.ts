/**
 * Presets for common RFID transponder systems (roadmap 5.3).
 *
 * A reader is configured by two numbers: the read interval (repeated reads of the same code
 * within it are discarded, Req 17.14) and the length of the code it emits. The preset names a
 * chip family, because that is what decides both values; the organizer picks one in the event
 * settings instead of typing the numbers.
 *
 * The labels are technical names of chip families and frequencies: they are shown as they are
 * in both languages and are not translated.
 */
export interface TransponderPreset {
  readonly id: string;
  /** Chip family and frequency. */
  readonly label: string;
  /** Read lockout in milliseconds: a repeated read of the same code within it is discarded. */
  readonly intervalMs: number;
  /** Expected number of characters of the code as the reader emits it. */
  readonly codeLength: number;
}

export const TRANSPONDER_PRESETS: readonly TransponderPreset[] = [
  // 10 hex digits, e.g. "0F0A1B2C3D": HDX/EM4100 low-frequency tags.
  { id: 'em4100', label: 'EM4100 / EM4200 · 125 kHz', intervalMs: 2000, codeLength: 10 },
  // 15 decimal digits of the animal/transponder ID: FDX-B tags.
  { id: 'fdxb', label: 'ISO 11784/11785 FDX-B · 134.2 kHz', intervalMs: 2000, codeLength: 15 },
  // 8 hex digits: the card serial of contactless smart cards.
  { id: 'mifare-uid', label: 'MIFARE UID · 13.56 MHz', intervalMs: 2000, codeLength: 8 },
  // 24 hex digits: the EPC of UHF race chips; they are read in bulk, so the lockout is longer.
  { id: 'uhf-epc', label: 'UHF EPC Gen2 · 865–928 MHz', intervalMs: 5000, codeLength: 24 },
];

export function findTransponderPreset(id: string): TransponderPreset | undefined {
  return TRANSPONDER_PRESETS.find((preset) => preset.id === id);
}

/** The preset an event's settings correspond to, if any (for preselecting it in the form). */
export function matchTransponderPreset(
  intervalMs?: number,
  codeLength?: number,
): TransponderPreset | undefined {
  if (intervalMs === undefined || codeLength === undefined) return undefined;
  return TRANSPONDER_PRESETS.find(
    (preset) => preset.intervalMs === intervalMs && preset.codeLength === codeLength,
  );
}
