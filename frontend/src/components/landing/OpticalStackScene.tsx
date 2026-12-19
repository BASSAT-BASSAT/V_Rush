import { Suspense, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, PerformanceMonitor, useTexture } from '@react-three/drei'
import * as THREE from 'three'
import sourceImage from '../../assets/vision-intersection.webp'

const CARD_W = 2.6
const CARD_H = CARD_W * (1201 / 1800)

type Detection = { box: [number, number, number, number]; color: string; label: string }

/** YOLO26 boxes on vision-intersection.webp as [left, top, width, height] fractions of the image. */
const DETECTIONS: Detection[] = [
  { box: [0.115, 0.643, 0.107, 0.355], color: '#ffad66', label: 'person 0.90' },
  { box: [0.46, 0.664, 0.13, 0.316], color: '#62d7e9', label: 'person 0.78' },
  { box: [0.785, 0.728, 0.151, 0.267], color: '#bb9cff', label: 'person 0.80' },
]

/** Image fraction → card-local position (card centred at origin, y up). */
function toCard(fx: number, fy: number): [number, number] {
  return [(fx - 0.5) * CARD_W, (0.5 - fy) * CARD_H]
}

const sobelShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D map;
    uniform vec2 texel;
    varying vec2 vUv;
    float luma(vec2 uv) { return dot(texture2D(map, uv).rgb, vec3(0.299, 0.587, 0.114)); }
    void main() {
      vec2 t = texel;
      float tl = luma(vUv + vec2(-t.x, t.y));
      float tc = luma(vUv + vec2(0.0, t.y));
      float tr = luma(vUv + vec2(t.x, t.y));
      float ml = luma(vUv + vec2(-t.x, 0.0));
      float mr = luma(vUv + vec2(t.x, 0.0));
      float bl = luma(vUv + vec2(-t.x, -t.y));
      float bc = luma(vUv + vec2(0.0, -t.y));
      float br = luma(vUv + vec2(t.x, -t.y));
      float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
      float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
      float e = smoothstep(0.12, 0.55, length(vec2(gx, gy)));
      vec3 bg = vec3(0.027, 0.063, 0.09);
      vec3 ink = vec3(0.384, 0.843, 0.914);
      gl_FragColor = vec4(mix(bg, ink, e), 1.0);
    }
  `,
}

/** Rectangle outline built from four thin planes (WebGL lines are always 1px). */
function Outline({
  x1,
  y1,
  x2,
  y2,
  thickness,
  color,
  opacity = 1,
}: {
  x1: number
  y1: number
  x2: number
  y2: number
  thickness: number
  color: string
  opacity?: number
}) {
  const w = x2 - x1
  const h = y1 - y2
  const bars: Array<[number, number, number, number]> = [
    [x1 + w / 2, y1, w + thickness, thickness],
    [x1 + w / 2, y2, w + thickness, thickness],
    [x1, y1 - h / 2, thickness, h],
    [x2, y1 - h / 2, thickness, h],
  ]
  return (
    <>
      {bars.map(([x, y, bw, bh], i) => (
        <mesh key={i} position={[x, y, 0]}>
          <planeGeometry args={[bw, bh]} />
          <meshBasicMaterial color={color} transparent={opacity < 1} opacity={opacity} toneMapped={false} />
        </mesh>
      ))}
    </>
  )
}

function DetectionBox({ box: [l, t, w, h], color, label }: Detection) {
  const [x1, y1] = toCard(l, t)
  const [x2, y2] = toCard(l + w, t + h)
  return (
    <group position={[0, 0, 0.004]}>
      <Outline x1={x1} y1={y1} x2={x2} y2={y2} thickness={0.014} color={color} />
      <Html position={[x1 - 0.007, y1 + 0.007, 0]} zIndexRange={[20, 10]} pointerEvents="none">
        <span className="optical-scene__tag" style={{ background: color }}>
          {label}
        </span>
      </Html>
    </group>
  )
}

function Card({
  position,
  frame,
  frameOpacity,
  index,
  title,
  children,
}: {
  position: [number, number, number]
  frame: string
  frameOpacity: number
  index: string
  title: string
  children: React.ReactNode
}) {
  return (
    <group position={position}>
      {children}
      <group position={[0, 0, 0.002]}>
        <Outline
          x1={-CARD_W / 2}
          y1={CARD_H / 2}
          x2={CARD_W / 2}
          y2={-CARD_H / 2}
          thickness={0.008}
          color={frame}
          opacity={frameOpacity}
        />
      </group>
      <Html position={[-CARD_W / 2, CARD_H / 2, 0.01]} zIndexRange={[20, 10]} pointerEvents="none">
        <span className="optical-scene__step">
          <b>{index}</b> {title}
        </span>
      </Html>
    </group>
  )
}

function Deck({ pointer }: { pointer: RefObject<[number, number]> }) {
  const texture = useTexture(sourceImage)
  const group = useRef<THREE.Group>(null)
  // Scale the deck (≈4.4 × 3.2 world units incl. labels) to fill whatever box the hero gives it.
  const viewport = useThree((s) => s.viewport)
  const fit = Math.min(viewport.width / 4.4, viewport.height / 3.2)

  const photo = useMemo(() => {
    const t = texture.clone()
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    t.needsUpdate = true
    return t
  }, [texture])

  const sobelUniforms = useMemo(
    () => ({
      map: { value: texture },
      texel: { value: new THREE.Vector2(1.6 / 1800, 1.6 / 1201) },
    }),
    [texture],
  )

  useFrame((state, delta) => {
    const g = group.current
    if (!g) return
    const [px, py] = pointer.current ?? [0, 0]
    // Idle sway: ~1.1 rad/s with visible amplitude; snappy pointer follow (damp 8).
    const idle = state.clock.elapsedTime * 1.1
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, -0.42 + px * 0.3 + Math.sin(idle) * 0.09, 8, delta)
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, 0.1 - py * 0.2 + Math.cos(idle * 0.8) * 0.045, 8, delta)
    g.position.y = THREE.MathUtils.damp(g.position.y, Math.sin(idle * 0.9) * 0.08, 6, delta)
  })

  // Back to front: source → edges → detection, fanned on a diagonal so every stage stays readable.
  return (
    <group position={[-0.1 * fit, 0.22 * fit, 0]} scale={fit}>
    <group ref={group}>
      <Card position={[-0.95, 0.55, -1.1]} frame="#ffffff" frameOpacity={0.25} index="01" title="Source frame">
        <mesh>
          <planeGeometry args={[CARD_W, CARD_H]} />
          <meshBasicMaterial map={photo} toneMapped={false} />
        </mesh>
      </Card>

      <Card position={[-0.2, 0.05, -0.35]} frame="#62d7e9" frameOpacity={0.45} index="02" title="Sobel edges">
        <mesh>
          <planeGeometry args={[CARD_W, CARD_H]} />
          <shaderMaterial args={[sobelShader]} uniforms={sobelUniforms} toneMapped={false} />
        </mesh>
      </Card>

      <Card position={[0.6, -0.45, 0.4]} frame="#ffffff" frameOpacity={0.5} index="03" title="YOLO26 detect">
        <mesh>
          <planeGeometry args={[CARD_W, CARD_H]} />
          <meshBasicMaterial map={photo} color="#b9c4ca" toneMapped={false} />
        </mesh>
        {DETECTIONS.map((d) => (
          <DetectionBox key={d.color} {...d} />
        ))}
      </Card>
    </group>
    </group>
  )
}

export default function OpticalStackScene() {
  const host = useRef<HTMLDivElement>(null)
  const pointer = useRef<[number, number]>([0, 0])
  const [visible, setVisible] = useState(true)
  const [dpr, setDpr] = useState<number | [number, number]>([1, 1.75])

  // Stop rendering while the hero is scrolled out of view.
  useEffect(() => {
    const el = host.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <div
      ref={host}
      className="optical-scene optical-scene--webgl"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        pointer.current = [(e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5]
      }}
      onPointerLeave={() => {
        pointer.current = [0, 0]
      }}
      aria-hidden
    >
      <Canvas
        dpr={dpr}
        frameloop={visible ? 'always' : 'never'}
        camera={{ position: [0, 0, 5.6], fov: 38 }}
        gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
      >
        <Suspense fallback={null}>
          <Deck pointer={pointer} />
          <PerformanceMonitor
            flipflops={3}
            onDecline={() => setDpr(1)}
            onIncline={() => setDpr([1, 1.75])}
            onFallback={() => setDpr(1)}
          />
        </Suspense>
      </Canvas>
    </div>
  )
}
