import { useId } from 'react'

type Props = { size?: number; className?: string }

const EYE =
  'M5.5 20C9.6 13.4 14.4 10.5 20 10.5S30.4 13.4 34.5 20C30.4 26.6 25.6 29.5 20 29.5S9.6 26.6 5.5 20z'
const SCAN_LINES = 'M5 11.5H35M5 13.6H35M5 15.7H35M5 17.8H35M5 19.9H35M5 22H35M5 24.1H35M5 26.2H35M5 28.3H35'

/** V-Rush mark: a scan-line eye with a lens iris on an indigo → purple → pink gradient tile. */
export function BrandLogo({ size = 40, className }: Props) {
  const id = useId().replace(/:/g, '')
  const tile = `vr-tile-${id}`
  const ring = `vr-ring-${id}`
  const clip = `vr-eye-${id}`
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#4f46e5" />
          <stop offset="0.5" stopColor="#9333ea" />
          <stop offset="1" stopColor="#db2777" />
        </linearGradient>
        <linearGradient id={ring} x1="14" y1="14" x2="26" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#67e8f9" />
          <stop offset="1" stopColor="#f0abfc" />
        </linearGradient>
        <clipPath id={clip}>
          <path d={EYE} />
        </clipPath>
      </defs>
      <rect width="40" height="40" rx="9" fill={`url(#${tile})`} />
      <g className="brand-logo__eye">
        <path d={EYE} fill="#1e0b4b" fillOpacity="0.35" />
        <path d={SCAN_LINES} stroke="#fff" strokeOpacity="0.35" strokeWidth="1" clipPath={`url(#${clip})`} />
        <path d={EYE} fill="none" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
        <g className="brand-logo__iris">
          <circle cx="20" cy="20" r="6" fill="#1e0b4b" stroke={`url(#${ring})`} strokeWidth="1.8" />
          <circle cx="20" cy="20" r="2.2" fill="#fff" />
        </g>
        <rect
          className="brand-logo__scan"
          x="6"
          y="19.4"
          width="28"
          height="1.2"
          fill="#67e8f9"
          opacity="0"
        />
      </g>
    </svg>
  )
}
