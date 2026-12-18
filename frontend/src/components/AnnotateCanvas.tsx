import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  AnnotationBox,
  AnnotationMode,
  AnnotationSegmentation,
  ReIdIdentity,
} from '../types/annotate'
import { REID_COLOR_PALETTE } from '../types/annotate'
import { clampBbox, createIdentity, newBoxId } from '../lib/reidHelpers'
import { maskAlphaCanvas, polygonClickAction, segmentationAlphaCanvas, type Point } from '../lib/annotateMask'

type ResizeHandle = 'tl' | 'tr' | 'bl' | 'br'

interface Props {
  imageUrl: string
  width: number
  height: number
  boxes: AnnotationBox[]
  segmentations: AnnotationSegmentation[]
  mode: AnnotationMode
  segmentationTool: 'polygon' | 'brush-add' | 'brush-erase'
  /** Brush diameter in on-screen CSS pixels. */
  brushSize: number
  identities: Record<string, ReIdIdentity>
  selectedBoxId: string | null
  selectedSegmentationId: string | null
  activeReidId: string | null
  defaultClassName: string
  /** `newIdentity` is set when the change also creates an identity, so both land in one edit. */
  onBoxesChange: (boxes: AnnotationBox[], newIdentity?: ReIdIdentity) => void
  onSegmentationsChange: (segmentations: AnnotationSegmentation[]) => void
  onSelectBox: (id: string | null) => void
  onSelectSegmentation: (id: string | null) => void
}

const HANDLE = 8
/** On-screen radius (CSS px) for snapping to the first polygon point. */
const CLOSE_RADIUS = 10

function clientToImage(
  clientX: number,
  clientY: number,
  canvas: HTMLCanvasElement,
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect()
  const sx = canvas.width / rect.width
  const sy = canvas.height / rect.height
  return {
    x: (clientX - rect.left) * sx,
    y: (clientY - rect.top) * sy,
  }
}

function hitBox(x: number, y: number, box: AnnotationBox): boolean {
  const [x1, y1, x2, y2] = box.bbox
  return x >= x1 && x <= x2 && y >= y1 && y <= y2
}

/** Image pixels per CSS pixel, so strokes/labels/handles keep a constant on-screen size. */
function displayScale(canvas: HTMLCanvasElement): number {
  const w = canvas.getBoundingClientRect().width
  return w > 0 ? Math.max(1, canvas.width / w) : 1
}

/** True for bright hex colors (yellow, cyan, green) that need dark label text. */
function isLight(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return false
  const n = parseInt(m[1], 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150
}

function hitHandle(
  x: number,
  y: number,
  box: AnnotationBox,
  scale = 1,
): ResizeHandle | null {
  const [x1, y1, x2, y2] = box.bbox
  const pts: Array<{ h: ResizeHandle; px: number; py: number }> = [
    { h: 'tl', px: x1, py: y1 },
    { h: 'tr', px: x2, py: y1 },
    { h: 'bl', px: x1, py: y2 },
    { h: 'br', px: x2, py: y2 },
  ]
  for (const p of pts) {
    if (Math.abs(x - p.px) <= HANDLE * scale && Math.abs(y - p.py) <= HANDLE * scale) return p.h
  }
  return null
}

export function AnnotateCanvas({
  imageUrl,
  width,
  height,
  boxes,
  segmentations,
  mode,
  segmentationTool,
  brushSize,
  identities,
  selectedBoxId,
  selectedSegmentationId,
  activeReidId,
  defaultClassName,
  onBoxesChange,
  onSegmentationsChange,
  onSelectBox,
  onSelectSegmentation,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const maskImagesRef = useRef<Map<string, HTMLImageElement>>(new Map())
  const tintCacheRef = useRef<Map<string, { src: string; color: string; canvas: HTMLCanvasElement }>>(new Map())
  const [maskRevision, setMaskRevision] = useState(0)
  const [ghost, setGhost] = useState<[number, number, number, number] | null>(null)
  // A half-finished polygon belongs to one tool on one frame: switching either drops it.
  const draftKey = `${mode}|${segmentationTool}|${imageUrl}`
  const [draftKeySeen, setDraftKeySeen] = useState(draftKey)
  const [polygonDraft, setPolygonDraftState] = useState<Point[]>([])
  if (draftKeySeen !== draftKey) {
    setDraftKeySeen(draftKey)
    setPolygonDraftState([])
  }
  const setPolygonDraft = setPolygonDraftState
  const [brushDraft, setBrushDraft] = useState<Point[]>([])
  const [hover, setHover] = useState<Point | null>(null)
  const brushDrawingRef = useRef(false)
  const brushPxRef = useRef(brushSize)

  const selectedSeg = segmentations.find((item) => item.id === selectedSegmentationId) ?? null
  const isBrush = mode === 'segmentation' && segmentationTool !== 'polygon'
  // Erase needs an unlocked mask to work on; brush add only refuses a locked one.
  const brushBlocked =
    isBrush && (segmentationTool === 'brush-erase' ? !selectedSeg || selectedSeg.locked : !!selectedSeg?.locked)

  const dragRef = useRef<
    | {
        mode: 'draw' | 'move' | 'resize'
        boxId: string | null
        handle: ResizeHandle | null
        startX: number
        startY: number
        orig: [number, number, number, number]
      }
    | null
  >(null)

  const drawScene = useCallback(() => {
    void maskRevision
    const canvas = canvasRef.current
    const img = imgRef.current
    if (!canvas || !img || !img.complete) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const s = displayScale(canvas)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, width, height)

    for (const segmentation of segmentations) {
      if (!segmentation.visible) continue
      const identity = segmentation.reidId ? identities[segmentation.reidId] : null
      const color = identity?.color ?? segmentation.color
      const maskImage = maskImagesRef.current.get(segmentation.id)
      if (maskImage?.complete && maskImage.naturalWidth > 0) {
        // Masks are stored black/white; draw them as a tint in the layer color, not as gray.
        let tint = tintCacheRef.current.get(segmentation.id)
        if (tint?.src !== maskImage.src || tint.color !== color) {
          const canvasTint = maskAlphaCanvas(maskImage, width, height)
          const tctx = canvasTint.getContext('2d')
          if (tctx) {
            tctx.globalCompositeOperation = 'source-in'
            tctx.fillStyle = color
            tctx.fillRect(0, 0, width, height)
          }
          tint = { src: maskImage.src, color, canvas: canvasTint }
          tintCacheRef.current.set(segmentation.id, tint)
        }
        ctx.globalAlpha = segmentation.id === selectedSegmentationId ? 0.6 : 0.42
        ctx.drawImage(tint.canvas, 0, 0)
        ctx.globalAlpha = 1
      }
      for (const ring of segmentation.polygons) {
        if (ring.length < 3) continue
        ctx.beginPath()
        ctx.moveTo(ring[0][0], ring[0][1])
        for (const [x, y] of ring.slice(1)) ctx.lineTo(x, y)
        ctx.closePath()
        ctx.globalAlpha = segmentation.id === selectedSegmentationId ? 0.34 : 0.22
        ctx.fillStyle = color
        ctx.fill()
        ctx.globalAlpha = 1
        ctx.strokeStyle = color
        ctx.lineWidth = (segmentation.id === selectedSegmentationId ? 3 : 2) * s
        ctx.stroke()
      }
    }

    if (polygonDraft.length) {
      const pts = hover ? [...polygonDraft, hover] : polygonDraft
      if (pts.length >= 3) {
        ctx.beginPath()
        ctx.moveTo(pts[0][0], pts[0][1])
        for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y)
        ctx.closePath()
        ctx.globalAlpha = 0.18
        ctx.fillStyle = '#62d7e9'
        ctx.fill()
        ctx.globalAlpha = 1
      }
      ctx.beginPath()
      ctx.moveTo(pts[0][0], pts[0][1])
      for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y)
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)'
      ctx.lineWidth = 4 * s
      ctx.stroke()
      ctx.strokeStyle = '#62d7e9'
      ctx.lineWidth = 2 * s
      ctx.setLineDash([6 * s, 4 * s])
      ctx.stroke()
      ctx.setLineDash([])
      polygonDraft.forEach(([x, y], i) => {
        ctx.beginPath()
        ctx.arc(x, y, (i === 0 ? 5 : 3.5) * s, 0, Math.PI * 2)
        ctx.fillStyle = i === 0 ? '#fff' : '#62d7e9'
        ctx.fill()
        ctx.strokeStyle = '#0b1015'
        ctx.lineWidth = 1.5 * s
        ctx.stroke()
      })
      // Ring on the first point when the next click would close the shape.
      if (hover && polygonClickAction(polygonDraft, hover, CLOSE_RADIUS * s) === 'close') {
        ctx.beginPath()
        ctx.arc(polygonDraft[0][0], polygonDraft[0][1], CLOSE_RADIUS * s, 0, Math.PI * 2)
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 2 * s
        ctx.stroke()
      }
    }

    const erase = segmentationTool === 'brush-erase'
    if (brushDraft.length > 0) {
      ctx.beginPath()
      ctx.moveTo(brushDraft[0][0], brushDraft[0][1])
      for (const [x, y] of brushDraft) ctx.lineTo(x, y)
      ctx.globalAlpha = 0.6
      ctx.strokeStyle = erase ? '#ff5c7c' : '#62d7e9'
      ctx.lineWidth = brushPxRef.current
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.stroke()
      ctx.globalAlpha = 1
    }

    // Brush footprint under the pointer, at the exact size the stroke will paint.
    if (isBrush && hover && !brushBlocked) {
      ctx.beginPath()
      ctx.arc(hover[0], hover[1], (brushSize * s) / 2, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)'
      ctx.lineWidth = 3 * s
      ctx.stroke()
      ctx.strokeStyle = erase ? '#ff5c7c' : '#fff'
      ctx.lineWidth = 1.5 * s
      ctx.stroke()
    }

    // Phone-width canvas: smaller chips with the name only, so crowded scenes stay readable.
    const compact = canvas.width / s < 520
    const chips: Array<{ text: string; color: string; x1: number; y1: number; y2: number; sel: boolean }> = []
    for (const box of boxes) {
      const ident = identities[box.reidId]
      const color = ident?.color ?? '#ff3838'
      const [x1, y1, x2, y2] = box.bbox
      const isSel = box.id === selectedBoxId
      // Dark halo under the colored stroke keeps boxes visible on bright and busy frames.
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)'
      ctx.lineWidth = (isSel ? 5 : 4) * s
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1)
      ctx.strokeStyle = color
      ctx.lineWidth = (isSel ? 3 : 2) * s
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1)

      // "Person 6 · 76%" rather than "Person 6 (person) 76%": skip the class when the name already says it.
      const name = ident?.displayName ?? box.className
      const parts = [name]
      if (ident && !name.toLowerCase().startsWith(box.className.toLowerCase())) parts.push(box.className)
      if (!compact && box.confidence != null) parts.push(`${Math.round(box.confidence * 100)}%`)
      if (!compact && ident?.caption) parts.push(ident.caption.slice(0, 40))
      chips.push({ text: parts.join(' · '), color, x1, y1, y2, sel: isSel })

      if (isSel) {
        const hs = HANDLE * s
        for (const [hx, hy] of [
          [x1, y1],
          [x2, y1],
          [x1, y2],
          [x2, y2],
        ]) {
          ctx.fillStyle = '#fff'
          ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs)
          ctx.strokeStyle = color
          ctx.lineWidth = 2 * s
          ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs)
        }
      }
    }

    // Labels go on top of every box, and step down when they would collide with an earlier label.
    const fontPx = (compact ? 10 : 12) * s
    const padX = (compact ? 3 : 5) * s
    const chipH = (compact ? 14 : 18) * s
    ctx.font = `600 ${fontPx}px system-ui, sans-serif`
    ctx.textBaseline = 'middle'
    const placed: Array<[number, number, number]> = []
    const hits = (x: number, y: number, w: number) =>
      placed.some(([px, py, pw]) => x < px + pw && x + w > px && y < py + chipH && y + chipH > py)
    // Selected label last so it is never covered.
    for (const chip of [...chips.filter((c) => !c.sel), ...chips.filter((c) => c.sel)]) {
      const chipW = ctx.measureText(chip.text).width + padX * 2
      const chipX = Math.min(Math.max(0, chip.x1 - s), Math.max(0, width - chipW))
      let chipY = chip.y1 - chipH >= 0 ? chip.y1 - chipH : chip.y1
      while (hits(chipX, chipY, chipW) && chipY + chipH * 2 <= Math.min(chip.y2, height)) {
        chipY = Math.max(chipY + chipH, chip.y1)
      }
      placed.push([chipX, chipY, chipW])
      ctx.fillStyle = chip.color
      ctx.fillRect(chipX, chipY, chipW, chipH)
      ctx.fillStyle = isLight(chip.color) ? '#0b1015' : '#fff'
      ctx.fillText(chip.text, chipX + padX, chipY + chipH / 2)
    }
    ctx.textBaseline = 'alphabetic'

    if (ghost) {
      const ident = activeReidId ? identities[activeReidId] : null
      ctx.strokeStyle = ident?.color ?? '#38d9ff'
      ctx.lineWidth = 2 * s
      ctx.setLineDash([6 * s, 4 * s])
      const [gx1, gy1, gx2, gy2] = ghost
      ctx.strokeRect(gx1, gy1, gx2 - gx1, gy2 - gy1)
      ctx.setLineDash([])
    }
  }, [
    boxes,
    segmentations,
    identities,
    selectedBoxId,
    selectedSegmentationId,
    activeReidId,
    ghost,
    polygonDraft,
    brushDraft,
    hover,
    isBrush,
    brushBlocked,
    segmentationTool,
    brushSize,
    width,
    height,
    maskRevision,
  ])

  useEffect(() => {
    const activeIds = new Set(segmentations.map((segmentation) => segmentation.id))
    for (const id of maskImagesRef.current.keys()) {
      if (!activeIds.has(id)) maskImagesRef.current.delete(id)
    }
    for (const id of tintCacheRef.current.keys()) {
      if (!activeIds.has(id)) tintCacheRef.current.delete(id)
    }
    for (const segmentation of segmentations) {
      if (!segmentation.maskDataUrl) continue
      const existing = maskImagesRef.current.get(segmentation.id)
      if (existing?.src === segmentation.maskDataUrl) continue
      const mask = new Image()
      mask.onload = () => setMaskRevision((revision) => revision + 1)
      mask.src = segmentation.maskDataUrl
      maskImagesRef.current.set(segmentation.id, mask)
    }
  }, [segmentations])

  useEffect(() => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      imgRef.current = img
      drawScene()
    }
    img.src = imageUrl
    return () => {
      imgRef.current = null
    }
  }, [imageUrl, drawScene])

  useEffect(() => {
    drawScene()
    const canvas = canvasRef.current
    if (!canvas || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => drawScene())
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [drawScene])

  const updateBox = useCallback(
    (id: string, bbox: [number, number, number, number]) => {
      onBoxesChange(
        boxes.map((b) => (b.id === id ? { ...b, bbox: clampBbox(bbox, width, height) } : b)),
      )
    },
    [boxes, onBoxesChange, width, height],
  )

  /** A new mask needs no identity: it starts unassigned, in the next palette color. */
  const newMask = useCallback(
    (fields: Pick<AnnotationSegmentation, 'polygons' | 'maskDataUrl' | 'source'>): AnnotationSegmentation => ({
      id: crypto.randomUUID(),
      className: defaultClassName.toLowerCase(),
      reidId: null,
      caption: '',
      color: REID_COLOR_PALETTE[segmentations.length % REID_COLOR_PALETTE.length],
      visible: true,
      locked: false,
      ...fields,
    }),
    [defaultClassName, segmentations.length],
  )

  const commitPolygon = useCallback(
    (points: Point[]) => {
      setPolygonDraft([])
      if (points.length < 3) return
      const segmentation = newMask({ polygons: [points], maskDataUrl: null, source: 'polygon' })
      onSegmentationsChange([...segmentations, segmentation])
      onSelectSegmentation(segmentation.id)
    },
    [setPolygonDraft, newMask, onSegmentationsChange, segmentations, onSelectSegmentation],
  )

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return
      const canvas = canvasRef.current
      if (!canvas) return
      const { x, y } = clientToImage(e.clientX, e.clientY, canvas)
      // Keyboard shortcuts (Enter, Esc, Backspace) act on the canvas, so give it focus.
      canvas.focus({ preventScroll: true })

      if (mode === 'segmentation') {
        onSelectBox(null)
        if (segmentationTool === 'polygon') {
          const action = polygonClickAction(polygonDraft, [x, y], CLOSE_RADIUS * displayScale(canvas))
          if (action === 'close') commitPolygon(polygonDraft)
          else if (action === 'add') setPolygonDraft((points) => [...points, [x, y]])
          return
        }
        if (brushBlocked) return
        canvas.setPointerCapture(e.pointerId)
        brushPxRef.current = brushSize * displayScale(canvas)
        brushDrawingRef.current = true
        setBrushDraft([[x, y]])
        return
      }
      canvas.setPointerCapture(e.pointerId)

      // Captions only selects; boxes and Re-ID can also move, resize and draw.
      if (mode === 'captions') {
        const hit = [...boxes].reverse().find((b) => hitBox(x, y, b))
        onSelectBox(hit?.id ?? null)
        return
      }

      const selected = boxes.find((b) => b.id === selectedBoxId)
      if (selected) {
        const handle = hitHandle(x, y, selected, displayScale(canvas))
        if (handle) {
          dragRef.current = {
            mode: 'resize',
            boxId: selected.id,
            handle,
            startX: x,
            startY: y,
            orig: [...selected.bbox],
          }
          return
        }
        if (hitBox(x, y, selected)) {
          dragRef.current = {
            mode: 'move',
            boxId: selected.id,
            handle: null,
            startX: x,
            startY: y,
            orig: [...selected.bbox],
          }
          return
        }
      }

      for (const b of [...boxes].reverse()) {
        if (hitBox(x, y, b)) {
          onSelectBox(b.id)
          dragRef.current = {
            mode: 'move',
            boxId: b.id,
            handle: null,
            startX: x,
            startY: y,
            orig: [...b.bbox],
          }
          return
        }
      }

      onSelectBox(null)
      dragRef.current = {
        mode: 'draw',
        boxId: null,
        handle: null,
        startX: x,
        startY: y,
        orig: [x, y, x, y],
      }
      setGhost([x, y, x, y])
    },
    [
      boxes,
      selectedBoxId,
      onSelectBox,
      mode,
      segmentationTool,
      polygonDraft,
      setPolygonDraft,
      brushBlocked,
      brushSize,
      commitPolygon,
    ],
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current
      const drag = dragRef.current
      if (!canvas) return
      const { x, y } = clientToImage(e.clientX, e.clientY, canvas)

      if (mode === 'segmentation') {
        setHover([x, y])
        if (brushDrawingRef.current) setBrushDraft((points) => [...points, [x, y]])
        return
      }
      if (!drag) return

      if (drag.mode === 'draw') {
        const x1 = Math.min(drag.startX, x)
        const y1 = Math.min(drag.startY, y)
        const x2 = Math.max(drag.startX, x)
        const y2 = Math.max(drag.startY, y)
        setGhost([x1, y1, x2, y2])
        drawScene()
        return
      }

      if (drag.mode === 'move' && drag.boxId) {
        const dx = x - drag.startX
        const dy = y - drag.startY
        const [ox1, oy1, ox2, oy2] = drag.orig
        updateBox(drag.boxId, [ox1 + dx, oy1 + dy, ox2 + dx, oy2 + dy])
        return
      }

      if (drag.mode === 'resize' && drag.boxId && drag.handle) {
        let [x1, y1, x2, y2] = drag.orig
        if (drag.handle === 'tl') {
          x1 = x
          y1 = y
        } else if (drag.handle === 'tr') {
          x2 = x
          y1 = y
        } else if (drag.handle === 'bl') {
          x1 = x
          y2 = y
        } else {
          x2 = x
          y2 = y
        }
        updateBox(drag.boxId, [x1, y1, x2, y2])
      }
    },
    [updateBox, drawScene, mode],
  )

  const commitBrush = useCallback(
    async (points: Point[]) => {
      if (points.length === 0) return
      const selected = segmentations.find((item) => item.id === selectedSegmentationId)
      const erase = segmentationTool === 'brush-erase'
      if (selected?.locked || (erase && !selected)) return
      // Work on an alpha canvas (white = mask), then flatten to black/white like MobileSAM output.
      // A polygon mask becomes pixels here, so the eraser can cut into it.
      const work = selected
        ? await segmentationAlphaCanvas(selected, width, height)
        : Object.assign(document.createElement('canvas'), { width, height })
      const context = work.getContext('2d')
      if (!context) return
      context.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
      context.strokeStyle = '#fff'
      context.lineWidth = brushPxRef.current
      context.lineCap = 'round'
      context.lineJoin = 'round'
      context.beginPath()
      context.moveTo(points[0][0], points[0][1])
      for (const [x, y] of points) context.lineTo(x, y)
      context.stroke()
      const out = Object.assign(document.createElement('canvas'), { width, height })
      const outCtx = out.getContext('2d')
      if (!outCtx) return
      outCtx.fillStyle = '#000'
      outCtx.fillRect(0, 0, width, height)
      outCtx.drawImage(work, 0, 0)
      const maskDataUrl = out.toDataURL('image/png')
      if (selected) {
        onSegmentationsChange(
          segmentations.map((item) =>
            item.id === selected.id
              ? { ...item, maskDataUrl, polygons: [], source: 'brush' as const }
              : item,
          ),
        )
        return
      }
      const segmentation = newMask({ polygons: [], maskDataUrl, source: 'brush' })
      onSegmentationsChange([...segmentations, segmentation])
      onSelectSegmentation(segmentation.id)
    },
    [
      segmentations,
      selectedSegmentationId,
      segmentationTool,
      width,
      height,
      onSegmentationsChange,
      newMask,
      onSelectSegmentation,
    ],
  )

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current
      const drag = dragRef.current
      if (!canvas) return

      if (mode === 'segmentation' && brushDrawingRef.current) {
        brushDrawingRef.current = false
        const points = brushDraft
        setBrushDraft([])
        if (e.pointerType !== 'mouse') setHover(null)
        void commitBrush(points)
        try {
          canvas.releasePointerCapture(e.pointerId)
        } catch {
          /* */
        }
        return
      }
      if (!drag) return

      if (drag.mode === 'draw') {
        const { x, y } = clientToImage(e.clientX, e.clientY, canvas)
        const x1 = Math.min(drag.startX, x)
        const y1 = Math.min(drag.startY, y)
        const x2 = Math.max(drag.startX, x)
        const y2 = Math.max(drag.startY, y)
        if (x2 - x1 > 4 && y2 - y1 > 4) {
          let reidId = activeReidId
          let created: ReIdIdentity | undefined
          if (!reidId || !identities[reidId]) {
            created = createIdentity(defaultClassName, identities)
            reidId = created.id
          }
          const newBox: AnnotationBox = {
            id: newBoxId(),
            className: defaultClassName.toLowerCase(),
            reidId: reidId!,
            bbox: clampBbox([x1, y1, x2, y2], width, height),
            confidence: null,
            source: 'manual',
            caption: '',
          }
          onBoxesChange([...boxes, newBox], created)
          onSelectBox(newBox.id)
        }
        setGhost(null)
      }

      dragRef.current = null
      try {
        canvas.releasePointerCapture(e.pointerId)
      } catch {
        /* */
      }
      drawScene()
    },
    [
      boxes,
      identities,
      activeReidId,
      defaultClassName,
      width,
      height,
      onBoxesChange,
      onSelectBox,
      drawScene,
      mode,
      brushDraft,
      commitBrush,
    ],
  )

  const layerSummary = [
    `${boxes.length} box${boxes.length === 1 ? '' : 'es'}`,
    `${segmentations.length} mask${segmentations.length === 1 ? '' : 's'}`,
    `${segmentations.filter((item) => item.visible).length} visible`,
    `${segmentations.filter((item) => item.locked).length} locked`,
  ].join(', ')

  return (
    <div className="annotate-canvas-wrap">
      <p className="visually-hidden" aria-live="polite">
        Annotation layers: {layerSummary}.
        {selectedBoxId ? ` Selected box ${selectedBoxId}.` : ''}
        {selectedSegmentationId ? ` Selected mask ${selectedSegmentationId}.` : ''}
      </p>
      <canvas
        ref={canvasRef}
        className={`annotate-canvas${mode === 'captions' ? '' : ' annotate-canvas--draw'}${
          brushBlocked ? ' annotate-canvas--blocked' : ''
        }`}
        width={width}
        height={height}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={
          mode === 'segmentation' && segmentationTool === 'polygon'
            ? () => commitPolygon(polygonDraft)
            : undefined
        }
        onKeyDown={(event) => {
          if (polygonDraft.length === 0) return
          // While a polygon is open these keys edit it; stop them reaching the page shortcuts.
          const undoKey = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z'
          if (event.key === 'Enter') commitPolygon(polygonDraft)
          else if (event.key === 'Escape') setPolygonDraft([])
          else if (event.key === 'Backspace' || event.key === 'Delete' || undoKey) {
            setPolygonDraft((points) => points.slice(0, -1))
          } else return
          event.preventDefault()
          event.stopPropagation()
        }}
        tabIndex={0}
        aria-label={
          mode === 'segmentation'
            ? segmentationTool === 'polygon'
              ? 'Annotation canvas: click to add polygon points, then press Enter, double-click or click the first point to finish'
              : 'Annotation canvas: drag to paint the mask'
            : mode === 'captions'
              ? 'Annotation canvas: click a box to select it'
              : 'Annotation canvas: drag to draw boxes, click a box to select it'
        }
      />
    </div>
  )
}
