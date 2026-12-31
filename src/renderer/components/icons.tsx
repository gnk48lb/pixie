/** Pincers' own icons, drawn on an 18px grid. */
import type { ReactNode } from 'react'
import smallCrab from '../../../build/icon-16.svg'
import crab from '../../../build/icon.svg'

function Icon({ size = 18, width = 1.5, children }: { size?: number; width?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {children}
    </svg>
  )
}

export const FolderIcon = () => (
  <Icon>
    <path d="M2.5 5A1.5 1.5 0 0 1 4 3.5h3L8.5 5.5H14A1.5 1.5 0 0 1 15.5 7v6A1.5 1.5 0 0 1 14 14.5H4A1.5 1.5 0 0 1 2.5 13z" />
  </Icon>
)

export const NewSessionIcon = () => (
  <Icon>
    <path d="M8.5 3.5H5A2 2 0 0 0 3 5.5v7.5a2 2 0 0 0 2 2h7.5a2 2 0 0 0 2-2V9.5" />
    <path d="M12.9 2.9a1.4 1.4 0 0 1 2 2L9.5 10.3l-2.6.6.6-2.6z" />
  </Icon>
)

export const SidebarIcon = () => (
  <Icon>
    <rect x="2.5" y="3" width="13" height="12" rx="2" />
    <path d="M7 3v12" />
  </Icon>
)

export const SearchIcon = () => (
  <Icon size={15}>
    <circle cx="8" cy="8" r="4.8" />
    <path d="m11.6 11.6 3 3" />
  </Icon>
)

export const TerminalIcon = () => (
  <Icon>
    <path d="M3.5 5 7.5 9l-4 4M9.5 13h5" />
  </Icon>
)

export const ChangesIcon = () => (
  <Icon>
    <path d="M9 3v7M5.5 6.5h7M5.5 14h7" />
  </Icon>
)

export const RefreshIcon = () => (
  <Icon size={15}>
    <path d="M14.5 9a5.5 5.5 0 1 1-1.6-3.9M14.5 2.5v3h-3" />
  </Icon>
)

export const PlusIcon = () => (
  <Icon>
    <path d="M9 3.5v11M3.5 9h11" />
  </Icon>
)

export const ArrowDownIcon = () => (
  <Icon width={1.7}>
    <path d="M9 3.5v11M4.5 10 9 14.5l4.5-4.5" />
  </Icon>
)

export const ExportIcon = () => (
  <Icon>
    <path d="M9 2.8v8.4M5.7 8 9 11.3 12.3 8M3.5 12v1.5A1.5 1.5 0 0 0 5 15h8a1.5 1.5 0 0 0 1.5-1.5V12" />
  </Icon>
)

export const GearIcon = () => (
  <Icon width={1.3}>
    <path d="M7.6 3.6 7.9 1.9h2.2l.3 1.7 1.4.6 1.4-1 1.6 1.6-1 1.4.6 1.4 1.7.3v2.2l-1.7.3-.6 1.4 1 1.4-1.6 1.6-1.4-1-1.4.6-.3 1.7H7.9l-.3-1.7-1.4-.6-1.4 1-1.6-1.6 1-1.4-.6-1.4-1.7-.3V7.9l1.7-.3.6-1.4-1-1.4 1.6-1.6 1.4 1z" />
    <circle cx="9" cy="9" r="2.3" />
  </Icon>
)

export const TrashIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.6 9.5h6.8L12 4M6.5 6.5v4.5M9.5 6.5v4.5" />
  </svg>
)

export const MoreIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <circle cx="3.5" cy="8" r="1.3" />
    <circle cx="8" cy="8" r="1.3" />
    <circle cx="12.5" cy="8" r="1.3" />
  </svg>
)

export const CloseIcon = ({ size = 14 }: { size?: number }) => (
  <Icon size={size}>
    <path d="M4.5 4.5l9 9M13.5 4.5l-9 9" />
  </Icon>
)

export const CopyIcon = ({ size = 15 }: { size?: number }) => (
  <Icon size={size}>
    <rect x="6" y="6" width="9" height="9" rx="2" />
    <path d="M12 3.5H5A1.5 1.5 0 0 0 3.5 5v7" />
  </Icon>
)

export const RewindIcon = () => (
  <Icon size={18}>
    <path d="M4.1 6.5a5.75 5.75 0 1 1-.85 3" />
    <path d="M3.5 3v3.75h3.75" />
  </Icon>
)

export const CheckIcon = ({ size = 15 }: { size?: number }) => (
  <Icon size={size}>
    <path d="M3.5 9.5 7 13l7.5-8" />
  </Icon>
)

export const ShieldIcon = () => (
  <Icon>
    <path d="M9 2.5 14.5 4.5v4c0 3.4-2.3 5.8-5.5 7-3.2-1.2-5.5-3.6-5.5-7v-4z" />
    <path d="M9 6.5v3M9 12h.01" />
  </Icon>
)

export const ChevronRight = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    <path d="M4.5 2.5 8 6l-3.5 3.5" />
  </svg>
)

export const ChevronDown = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    <path d="M2.5 4.5 6 8l3.5-3.5" />
  </svg>
)

export const StopIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
    <rect x="2" y="2" width="8" height="8" rx="1.5" fill="currentColor" />
  </svg>
)

export const SendIcon = () => (
  <Icon size={16} width={1.8}>
    <path d="M9 14.5v-11M4.5 8 9 3.5 13.5 8" />
  </Icon>
)

/** The Pincers crab. Pixel art stays sharp only when each art pixel covers a whole number of screen pixels. */
export function Mark({ size = 18 }: { size?: number }) {
  // Small sizes have their own drawing; the large one turns to mush when shrunk.
  const art = size <= 24 ? { url: smallCrab, pixels: 16 } : { url: crab, pixels: 32 }
  const scale = window.devicePixelRatio
  const side = (Math.max(1, Math.round((size * scale) / art.pixels)) * art.pixels) / scale
  return <img src={art.url} alt="" style={{ width: side, height: side }} className="shrink-0" />
}
