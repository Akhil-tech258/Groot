import type { PageId } from '../../data/types';

interface IconProps {
  size?: number;
}

export function GrootMark({ size = 18 }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 20V11"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M12 13C12 8.8 14.9 5.5 19.2 5.2C19.2 9.8 16.4 13 12 13Z"
        fill="currentColor"
      />
      <path
        d="M12 15C12 11.4 9.5 8.5 5.4 8.2C5.4 12.1 8.1 15 12 15Z"
        fill="currentColor"
        fillOpacity="0.62"
      />
      <path
        d="M8.2 20H15.8"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

function DashboardIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="2.5" y="2.5" width="7" height="10" rx="1.6" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.5" />
      <rect x="11.5" y="2.5" width="6" height="6" rx="1.6" stroke="currentColor" strokeWidth="1.5" />
      <rect x="11.5" y="10.5" width="6" height="2" rx="0.9" fill="currentColor" />
      <rect x="2.5" y="14.5" width="15" height="3" rx="1.2" fill="currentColor" />
    </svg>
  );
}

function LeadsIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M2.5 8L4.2 3.2H15.8L17.5 8H2.5Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M4 8V16.8H16V8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <rect x="8.1" y="11.4" width="3.8" height="5.4" rx="0.7" fill="currentColor" />
    </svg>
  );
}

function OutreachIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect
        x="2.5"
        y="4.2"
        width="15"
        height="11.6"
        rx="2"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M3.2 5.4L10 10.6L16.8 5.4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <rect x="13" y="11.6" width="3" height="2.4" rx="0.6" fill="currentColor" />
    </svg>
  );
}

function FollowUpsIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect
        x="2.5"
        y="4.5"
        width="15"
        height="13"
        rx="2"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path d="M2.5 8.2H17.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.5 2.5V5.4M13.5 2.5V5.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path
        d="M7.2 12.6H12.4M10.4 10.5L12.6 12.6L10.4 14.7"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ProposalsIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M4.2 2.5H12.4L15.8 5.9V17.5H4.2V2.5Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M12.2 2.6V6.1H15.7" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="6.7" y="8.2" width="6.6" height="2" rx="0.6" fill="currentColor" />
      <path d="M6.7 12.6H13.3M6.7 15H10.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function SettingsIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M2.5 6.4H17.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <rect x="5" y="4.2" width="4.4" height="4.4" rx="1.4" fill="currentColor" />
      <path d="M2.5 13.6H17.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <rect
        x="10.6"
        y="11.4"
        width="4.4"
        height="4.4"
        rx="1.4"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function NavIcon({ pageId, size = 18 }: { pageId: PageId; size?: number }) {
  switch (pageId) {
    case 'dashboard':
      return <DashboardIcon size={size} />;
    case 'leads':
      return <LeadsIcon size={size} />;
    case 'outreach':
      return <OutreachIcon size={size} />;
    case 'follow-ups':
      return <FollowUpsIcon size={size} />;
    case 'proposals':
      return <ProposalsIcon size={size} />;
    case 'settings':
      return <SettingsIcon size={size} />;
  }
}

export function SunGlyph({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="3.2" fill="currentColor" />
      <path
        d="M8 1.5V3M8 13V14.5M1.5 8H3M13 8H14.5M3.4 3.4L4.5 4.5M11.5 11.5L12.6 12.6M12.6 3.4L11.5 4.5M4.5 11.5L3.4 12.6"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function MoonGlyph({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M12.9 10.2A5.3 5.3 0 0 1 5.8 3.1a5.5 5.5 0 1 0 7.1 7.1Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function SearchGlyph({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle
        cx="9"
        cy="9"
        r="5.2"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path d="M13 13L17 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function PlusGlyph({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M10 4V16M4 10H16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function CloseGlyph({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M5 5L15 15M15 5L5 15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function PhoneGlyph({ size = 13 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.2 2.4H5.8L7 5.5L5.3 6.8C6 8.3 7.3 9.6 8.8 10.3L10.1 8.6L13.2 9.8V12.4C13.2 13 12.7 13.5 12.1 13.5C6.8 13.2 2.8 9.2 2.5 3.9C2.5 3.1 2.7 2.4 3.2 2.4Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MailGlyph({ size = 13 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect
        x="2"
        y="3.4"
        width="12"
        height="9.2"
        rx="1.6"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path d="M2.6 4.4L8 8.6L13.4 4.4" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
    </svg>
  );
}

export function GlobeGlyph({ size = 13 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.3" />
      <ellipse cx="8" cy="8" rx="2.5" ry="5.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2.8 8H13.2" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
