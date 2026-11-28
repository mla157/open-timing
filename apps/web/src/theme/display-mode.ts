/**
 * Outdoor mode (Req 20) is a display mode of the whole document: `<html data-outdoor="true">`.
 * The tokens in styles/theme.css react to that attribute. Keeping the setting on the device
 * and restoring it when the timekeeping view opens is the job of that view (task 16.5).
 */
export const OUTDOOR_ATTRIBUTE = 'data-outdoor';

export function isOutdoorMode(root: HTMLElement = document.documentElement): boolean {
  return root.getAttribute(OUTDOOR_ATTRIBUTE) === 'true';
}

export function setOutdoorMode(
  enabled: boolean,
  root: HTMLElement = document.documentElement,
): void {
  if (enabled) root.setAttribute(OUTDOOR_ATTRIBUTE, 'true');
  else root.removeAttribute(OUTDOOR_ATTRIBUTE);
}
