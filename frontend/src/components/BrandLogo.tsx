type Props = { size?: number; className?: string }

/** Layers top → bottom: each is one pipeline stage, drawn as a thin isometric slab. */
const LAYERS = [
  { cy: 26.6, color: '#ff4fa3' },
  { cy: 21.4, color: '#8b5cf6' },
  { cy: 16.2, color: '#2fa8ff' },
  { cy: 11, color: '#2ee6b0' },
] as const

const HALF_W = 14
const HALF_H = 7
const DEPTH = 2.4

function slab(cy: number, color: string, i: number) {
  const top = `20,${cy - HALF_H} ${20 + HALF_W},${cy} 20,${cy + HALF_H} ${20 - HALF_W},${cy}`
  const left = `${20 - HALF_W},${cy} 20,${cy + HALF_H} 20,${cy + HALF_H + DEPTH} ${20 - HALF_W},${cy + DEPTH}`
  const right = `20,${cy + HALF_H} ${20 + HALF_W},${cy} ${20 + HALF_W},${cy + DEPTH} 20,${cy + HALF_H + DEPTH}`
  return (
    <g key={cy} className="brand-logo__layer" style={{ ['--i' as string]: i }}>
      <polygon points={left} fill={color} />
      <polygon points={left} fill="#000" fillOpacity="0.22" />
      <polygon points={right} fill={color} />
      <polygon points={right} fill="#000" fillOpacity="0.4" />
      <polygon points={top} fill={color} stroke="#fff" strokeOpacity="0.35" strokeWidth="0.5" strokeLinejoin="round" />
    </g>
  )
}

/**
 * V-Rush mark: four separated colour layers (the stages of a pipeline) with a V laid flat on the top layer.
 * Class names are shared with the intro animation: __layer drops each slab in (bottom first), __iris stamps the V, __scan sweeps.
 */
export function BrandLogo({ size = 40, className }: Props) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <g className="brand-logo__eye">{LAYERS.map((l, i) => slab(l.cy, l.color, i))}</g>
      <g className="brand-logo__iris">
        <path
          d="M14.2 7.2H17.4L20 11.7L22.6 7.2H25.8L20 15.4Z"
          fill="#064e3b"
          fillOpacity="0.45"
          transform="translate(0 0.9)"
        />
        <path d="M14.2 7.2H17.4L20 11.7L22.6 7.2H25.8L20 15.4Z" fill="#fff" />
      </g>
      <rect className="brand-logo__scan" x="6" y="10.4" width="28" height="1.2" fill="#fff" opacity="0" />
    </svg>
  )
}
