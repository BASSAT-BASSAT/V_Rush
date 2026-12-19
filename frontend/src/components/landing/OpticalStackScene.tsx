import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, PerformanceMonitor, RoundedBox, useTexture } from '@react-three/drei'
import * as THREE from 'three'
import sourceImage from '../../assets/vision-intersection.webp'

const CARD_W = 2.6
const CARD_H = CARD_W * (1201 / 1800)
const CORNER = 0.07

type Detection = { box: [number, number, number, number]; color: string; label: string }

/** YOLO26 boxes on vision-intersection.webp as [left, top, width, height] fractions of the image. */
const DETECTIONS: Detection[] = [
  { box: [0.115, 0.643, 0.107, 0.355], color: '#ffad66', label: 'person 0.90' },
  { box: [0.46, 0.664, 0.13, 0.316], color: '#62d7e9', label: 'person 0.78' },
  { box: [0.785, 0.728, 0.151, 0.267], color: '#bb9cff', label: 'person 0.80' },
]

/** The three stages, back to front. Accent colours are the logo's layers. */
const STAGES = [
  { index: '01', title: 'Source frame', accent: '#ff4fa3', offset: [-1, 1, -1] },
  { index: '02', title: 'Sobel edges', accent: '#8b5cf6', offset: [0, 0, 0] },
  { index: '03', title: 'YOLO26 detect', accent: '#2ee6b0', offset: [1, -1, 1] },
] as const

/** Distance between neighbouring cards along each axis when fully fanned out. */
const STEP = new THREE.Vector3(0.6, 0.66, 0.55)

/** Image fraction → card-local position (card centred at origin, y up). */
function toCard(fx: number, fy: number): [number, number] {
  return [(fx - 0.5) * CARD_W, (0.5 - fy) * CARD_H]
}

/** A rounded-corner plane whose UVs span the whole rectangle, so images and shaders map edge to edge. */
function roundedPlane(w: number, h: number, r: number) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -h / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + h - r)
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  s.lineTo(x + r, y + h)
  s.quadraticCurveTo(x, y + h, x, y + h - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  const g = new THREE.ShapeGeometry(s, 10)
  const pos = g.attributes.position
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / w + 0.5
    uv[i * 2 + 1] = pos.getY(i) / h + 0.5
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

/** Soft elliptical shadow drawn once into a small canvas. */
function shadowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, 'rgba(8,40,36,0.5)')
  g.addColorStop(0.55, 'rgba(8,40,36,0.16)')
  g.addColorStop(1, 'rgba(8,40,36,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(c)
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
      vec3 bg = vec3(0.05, 0.04, 0.12);
      vec3 ink = mix(vec3(0.55, 0.36, 0.96), vec3(0.75, 0.95, 1.0), e);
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
}: {
  x1: number
  y1: number
  x2: number
  y2: number
  thickness: number
  color: string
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
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
      ))}
    </>
  )
}

function DetectionBox({ box: [l, t, w, h], color, label }: Detection) {
  const [x1, y1] = toCard(l, t)
  const [x2, y2] = toCard(l + w, t + h)
  return (
    <group position={[0, 0, 0.006]}>
      <Outline x1={x1} y1={y1} x2={x2} y2={y2} thickness={0.016} color={color} />
      <Html position={[x1 - 0.008, y1 + 0.008, 0]} zIndexRange={[20, 10]} pointerEvents="none">
        <span className="optical-scene__tag" style={{ background: color }}>
          {label}
        </span>
      </Html>
    </group>
  )
}

/** A mint scan line that sweeps down the card, with a faint trailing band. */
function ScanLine() {
  const line = useRef<THREE.Group>(null)
  useFrame((state) => {
    const g = line.current
    if (!g) return
    const t = (state.clock.elapsedTime % 3.2) / 3.2
    const y = CARD_H / 2 - 0.06 - t * (CARD_H - 0.12)
    g.position.y = y
    const fade = Math.min(1, t * 8, (1 - t) * 8)
    g.children.forEach((c) => {
      const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial
      m.opacity = (c.userData.base as number) * fade
    })
  })
  return (
    <group ref={line} position={[0, 0, 0.008]}>
      <mesh userData={{ base: 0.95 }}>
        <planeGeometry args={[CARD_W - 0.08, 0.018]} />
        <meshBasicMaterial color="#5fffd0" transparent toneMapped={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh position={[0, 0.11, 0]} userData={{ base: 0.16 }}>
        <planeGeometry args={[CARD_W - 0.08, 0.22]} />
        <meshBasicMaterial color="#2ee6b0" transparent toneMapped={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </group>
  )
}

function Card({
  cardRef,
  accent,
  index,
  title,
  plane,
  children,
}: {
  cardRef: (g: THREE.Group | null) => void
  accent: string
  index: string
  title: string
  plane: THREE.BufferGeometry
  children: ReactNode
}) {
  const glow = useMemo(() => new THREE.Color(accent), [accent])
  return (
    <group ref={cardRef}>
      {/* Soft stage-colored halo — depth without a solid candy slab. */}
      <mesh position={[0, 0, -0.055]}>
        <planeGeometry args={[CARD_W + 0.28, CARD_H + 0.22]} />
        <meshBasicMaterial
          color={glow}
          transparent
          opacity={0.2}
          depthWrite={false}
          toneMapped={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh position={[CARD_W * 0.38, CARD_H * 0.34, -0.1]}>
        <sphereGeometry args={[0.07, 14, 14]} />
        <meshBasicMaterial
          color={glow}
          transparent
          opacity={0.45}
          depthWrite={false}
          toneMapped={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {/* Graphite frame with a subtle accent edge-light. */}
      <RoundedBox args={[CARD_W + 0.055, CARD_H + 0.055, 0.052]} radius={CORNER} smoothness={6} position={[0, 0, -0.028]}>
        <meshStandardMaterial
          color="#121820"
          roughness={0.38}
          metalness={0.45}
          emissive={glow}
          emissiveIntensity={0.12}
        />
      </RoundedBox>
      {/* Thin accent rim for legible pipeline stage color. */}
      <RoundedBox args={[CARD_W + 0.068, CARD_H + 0.068, 0.054]} radius={CORNER + 0.008} smoothness={6} position={[0, 0, -0.027]}>
        <meshStandardMaterial
          color={glow}
          roughness={0.25}
          metalness={0.55}
          transparent
          opacity={0.58}
          depthWrite={false}
        />
      </RoundedBox>
      <mesh geometry={plane} position={[0, 0, 0.01]}>
        {children}
      </mesh>
      <Html position={[-CARD_W / 2 + 0.02, CARD_H / 2 + 0.06, 0.02]} zIndexRange={[20, 10]} pointerEvents="none">
        <span className="optical-scene__step" style={{ ['--step-accent' as string]: accent }}>
          <b>{index}</b> {title}
        </span>
      </Html>
    </group>
  )
}

function Deck({ pointer, hover }: { pointer: RefObject<[number, number]>; hover: RefObject<boolean> }) {
  const texture = useTexture(sourceImage)
  const tilt = useRef<THREE.Group>(null)
  const cards = useRef<Array<THREE.Group | null>>([])
  const spread = useRef(0)
  const viewport = useThree((s) => s.viewport)
  // The fanned deck is about 5 × 3.7 world units; tight fit so it reads large in the hero.
  const fit = Math.min(viewport.width / 4.65, viewport.height / 3.65)

  const plane = useMemo(() => roundedPlane(CARD_W, CARD_H, CORNER), [])
  const shadow = useMemo(() => shadowTexture(), [])

  const photo = useMemo(() => {
    const t = texture.clone()
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    t.needsUpdate = true
    return t
  }, [texture])

  const sobelUniforms = useMemo(
    () => ({ map: { value: texture }, texel: { value: new THREE.Vector2(1.6 / 1800, 1.6 / 1201) } }),
    [texture],
  )

  useFrame((state, delta) => {
    const g = tilt.current
    if (!g) return
    const [px, py] = pointer.current ?? [0, 0]
    const idle = state.clock.elapsedTime * 0.9
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, -0.48 + px * 0.32 + Math.sin(idle) * 0.05, 6, delta)
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, 0.2 - py * 0.2 + Math.cos(idle * 0.8) * 0.035, 6, delta)
    g.position.y = THREE.MathUtils.damp(g.position.y, Math.sin(idle * 0.9) * 0.06, 5, delta)

    // Fan out on load, a little further while the pointer is over the deck.
    const target = hover.current ? 1.18 : 1
    spread.current = THREE.MathUtils.damp(spread.current, target, 2.6, delta)
    const s = spread.current
    STAGES.forEach((stage, i) => {
      const c = cards.current[i]
      if (!c) return
      c.position.set(stage.offset[0] * STEP.x * s, stage.offset[1] * STEP.y * s, stage.offset[2] * STEP.z * s)
    })
  })

  return (
    <group scale={fit} position={[-0.18 * fit, -0.2 * fit, 0]}>
      {/* Soft contact shadow under the deck; outside the tilt so it stays on the "floor". */}
      <mesh position={[0.1, -1.55, -0.4]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[5.2, 2.2]} />
        <meshBasicMaterial map={shadow} transparent depthWrite={false} toneMapped={false} />
      </mesh>

      <group ref={tilt}>
        <Card
          cardRef={(g) => (cards.current[0] = g)}
          plane={plane}
          accent={STAGES[0].accent}
          index={STAGES[0].index}
          title={STAGES[0].title}
        >
          <meshBasicMaterial map={photo} toneMapped={false} />
        </Card>

        <Card
          cardRef={(g) => (cards.current[1] = g)}
          plane={plane}
          accent={STAGES[1].accent}
          index={STAGES[1].index}
          title={STAGES[1].title}
        >
          <shaderMaterial args={[sobelShader]} uniforms={sobelUniforms} toneMapped={false} />
        </Card>

        <Card
          cardRef={(g) => (cards.current[2] = g)}
          plane={plane}
          accent={STAGES[2].accent}
          index={STAGES[2].index}
          title={STAGES[2].title}
        >
          <meshBasicMaterial map={photo} color="#dfe7ea" toneMapped={false} />
        </Card>
        {/* Overlays for the front card follow it through a child group positioned each frame. */}
        <FrontOverlays cards={cards} />
      </group>
    </group>
  )
}

/** Detection boxes + scan line, glued to the front card's live position. */
function FrontOverlays({ cards }: { cards: RefObject<Array<THREE.Group | null>> }) {
  const g = useRef<THREE.Group>(null)
  const [reduceMotion, setReduceMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduceMotion(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useFrame(() => {
    const front = cards.current?.[2]
    if (g.current && front) g.current.position.copy(front.position)
  })
  return (
    <group ref={g}>
      {DETECTIONS.map((d) => (
        <DetectionBox key={d.label} {...d} />
      ))}
      {!reduceMotion && <ScanLine />}
    </group>
  )
}

export default function OpticalStackScene() {
  const host = useRef<HTMLDivElement>(null)
  const pointer = useRef<[number, number]>([0, 0])
  const hover = useRef(false)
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
        hover.current = true
      }}
      onPointerLeave={() => {
        pointer.current = [0, 0]
        hover.current = false
      }}
      aria-hidden
    >
      <Canvas
        dpr={dpr}
        frameloop={visible ? 'always' : 'never'}
        camera={{ position: [0.12, -0.08, 5.35], fov: 34 }}
        gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
        style={{ width: '100%', height: '100%', display: 'block' }}
      >
        <ambientLight intensity={0.65} />
        <directionalLight position={[4, 6, 5]} intensity={1.35} color="#f0fffe" />
        <directionalLight position={[-5, -2, -3]} intensity={0.55} color="#c4b5fd" />
        <pointLight position={[-2.5, 1.5, 3]} intensity={0.9} color="#2ee6b0" distance={12} />
        <pointLight position={[2.8, -1.2, 2]} intensity={0.65} color="#ff4fa3" distance={11} />
        <Suspense fallback={null}>
          <Deck pointer={pointer} hover={hover} />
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
