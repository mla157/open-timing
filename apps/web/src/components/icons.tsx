/** Decorative symbols that repeat what the text says. They are hidden from screen readers. */
import type { ReactNode } from 'react';

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icon"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function InfoIcon() {
  return (
    <Icon>
      <circle cx="10" cy="10" r="8" />
      <path d="M10 9v5M10 6h.01" />
    </Icon>
  );
}

export function SuccessIcon() {
  return (
    <Icon>
      <circle cx="10" cy="10" r="8" />
      <path d="m6.5 10.5 2.5 2.5 4.5-5" />
    </Icon>
  );
}

export function WarningIcon() {
  return (
    <Icon>
      <path d="M10 2.5 18 16.5H2z" />
      <path d="M10 8v4M10 14.5h.01" />
    </Icon>
  );
}

export function ErrorIcon() {
  return (
    <Icon>
      <circle cx="10" cy="10" r="8" />
      <path d="m7 7 6 6M13 7l-6 6" />
    </Icon>
  );
}

export function PlayIcon() {
  return (
    <Icon>
      <path d="M6.5 4.5 15 10l-8.5 5.5Z" />
    </Icon>
  );
}

export function FlagIcon() {
  return (
    <Icon>
      <path d="M5.5 17.5v-13M5.5 4.5h9l-2 3 2 3h-9" />
    </Icon>
  );
}

export function UsersIcon() {
  return (
    <Icon>
      <circle cx="7" cy="8" r="3" />
      <path d="M2.5 17c.5-3 2.5-4.5 4.5-4.5S11 14 11.5 17" />
      <circle cx="14" cy="8" r="2.5" />
      <path d="M13.5 12.6c2 .2 3.6 1.6 4 4.4" />
    </Icon>
  );
}

export function SmartphoneIcon() {
  return (
    <Icon>
      <rect x="6" y="2.5" width="8" height="15" rx="1.5" />
      <path d="M9 15.5h2" />
    </Icon>
  );
}

export function ChartIcon() {
  return (
    <Icon>
      <path d="M3.5 17.5h13" />
      <path d="M6 17.5v-5M10 17.5V8M14 17.5v-8" />
    </Icon>
  );
}

export function CertificateIcon() {
  return (
    <Icon>
      <rect x="4" y="3" width="12" height="10" rx="1" />
      <path d="M7 6.5h6M7 9h4" />
      <circle cx="14" cy="14.5" r="2.5" />
      <path d="M12.5 16.5 11.5 19l2.5-1.2L16.5 19l-1-2.5" />
    </Icon>
  );
}

export function ShieldIcon() {
  return (
    <Icon>
      <path d="M10 2.5 17 5v5c0 4-3 6.5-7 7.5C6 16.5 3 14 3 10V5Z" />
      <path d="m7 9.5 2 2 4-4" />
    </Icon>
  );
}

export function GlobeIcon() {
  return (
    <Icon>
      <circle cx="10" cy="10" r="8" />
      <path d="M2 10h16" />
      <path d="M10 2c2.4 2.3 3.7 5 3.7 8s-1.3 5.7-3.7 8c-2.4-2.3-3.7-5-3.7-8S7.6 4.3 10 2Z" />
    </Icon>
  );
}

export function ThemeIcon() {
  return (
    <Icon>
      <circle cx="10" cy="10" r="8" />
      <path d="M10 2a8 8 0 0 1 0 16Z" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function ServerIcon() {
  return (
    <Icon>
      <rect x="3.5" y="4" width="13" height="5" rx="1" />
      <rect x="3.5" y="11" width="13" height="5" rx="1" />
      <path d="M6 6.5h.01M6 13.5h.01M9 6.5h5M9 13.5h5" />
    </Icon>
  );
}
