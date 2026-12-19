import '../styles/loadWorkspace'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnnotateCanvas } from '../components/AnnotateCanvas'
import { AnnotateReviewPanel } from '../components/AnnotateReviewPanel'
import { BoxInspector } from '../components/BoxInspector'
import { interpolateTrack } from '../lib/annotationReview'
import { AnnotateVideoUpload } from '../components/AnnotateVideoUpload'
import {
  deleteLocalAnnotationProject,
  fetchAnnotateCapabilities,
  listLocalAnnotationProjects,
  saveLocalAnnotationProject,
  type AnnotationProjectSummary,
} from '../api/cv'
import { processImage } from '../api/cv'
import { useAuth } from '../hooks/useAuth'
import { detectAndMergeFrame } from '../lib/annotateDetect'
import {
  countBoxes,
  deleteProjectFromIndexedDb,
  downloadAndPurgeProject,
  listProjectsFromIndexedDb,
  loadProjectFromIndexedDb,
  newProjectId,
  revokeProjectFrameUrls,
  saveProjectToIndexedDb,
  verifyProjectInIndexedDb,
} from '../lib/annotationStorage'
import {
  createIdentity,
  forwardBoxesToNextFrame,
  identityHotkeyBadge,
  identityHotkeyIndex,
  pruneUnusedIdentities,
} from '../lib/reidHelpers'
import { extractVideoFrames } from '../lib/videoFrames'
import { COCO80_CLASS_NAMES } from '../lib/coco80'
import { maskBBox, padBox, segmentationAlphaCanvas } from '../lib/annotateMask'
import type {
  AnnotatedFrame,
  AnnotationBox,
  AnnotationMode,
  AnnotationSegmentation,
  ReIdIdentity,
  VideoAnnotationProject,
} from '../types/annotate'


async function blobFromImageUrl(url: string): Promise<Blob> {
  const res = await fetch(url)
  return await res.blob()
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  let binary = ''
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

function touchUpdated(project: VideoAnnotationProject): VideoAnnotationProject {
  return { ...project, updatedAt: new Date().toISOString() }
}

export function AnnotatePage() {
  const { accessToken } = useAuth()
  const [project, setProject] = useState<VideoAnnotationProject | null>(null)
  const [frameIndex, setFrameIndex] = useState(0)
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null)
  const [selectedSegmentationId, setSelectedSegmentationId] = useState<string | null>(null)
  const [annotationMode, setAnnotationMode] = useState<AnnotationMode>('boxes')
  const [segmentationTool, setSegmentationTool] = useState<'polygon' | 'brush-add' | 'brush-erase'>('brush-add')
  const [brushSize, setBrushSize] = useState(24)
  /** Free-text label for new boxes, masks and identities (YOLO still uses COCO classes). */
  const [label, setLabel] = useState('person')
  const newLabel = label.trim().toLowerCase() || 'person'
  const [propagateCount, setPropagateCount] = useState(10)
  const [propagating, setPropagating] = useState<string | null>(null)
  const propagateCancel = useRef(false)
  const [activeReidId, setActiveReidId] = useState<string | null>(null)
  const [extracting, setExtracting] = useState(false)
  const [extractProgress, setExtractProgress] = useState('')
  const [detecting, setDetecting] = useState(false)
  const [segmenting, setSegmenting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedList, setSavedList] = useState<AnnotationProjectSummary[]>([])
  const [localDisk, setLocalDisk] = useState(false)
  const [sampleFps, setSampleFps] = useState(2)
  const [maxFrames, setMaxFrames] = useState(60)
  const [conf, setConf] = useState(0.25)
  const [maxDet] = useState(50)
  const [targetClasses, setTargetClasses] = useState<string[]>(['person'])
  const [propagateReid, setPropagateReid] = useState(true)
  const [appearanceReid, setAppearanceReid] = useState(true)
  const [classFilter, setClassFilter] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)
  const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const undoStack = useRef<VideoAnnotationProject[]>([])
  const redoStack = useRef<VideoAnnotationProject[]>([])

  const currentFrame = project?.frames[frameIndex] ?? null
  const selectedBox = useMemo(
    () => currentFrame?.boxes.find((b) => b.id === selectedBoxId) ?? null,
    [currentFrame, selectedBoxId],
  )
  const selectedSegmentation = useMemo(
    () => currentFrame?.segmentations.find((item) => item.id === selectedSegmentationId) ?? null,
    [currentFrame, selectedSegmentationId],
  )

  const identityList = useMemo(
    () => (project ? Object.values(project.identities) : []),
    [project],
  )

  const refreshSaved = useCallback(async () => {
    const idb = await listProjectsFromIndexedDb()
    setSavedList(
      idb.map((p) => ({
        id: p.id,
        videoName: p.videoName,
        frameCount: p.frameCount,
        boxCount: p.boxCount,
        segmentationCount: p.segmentationCount,
        identityCount: p.identityCount,
        updatedAt: p.updatedAt,
      })),
    )
    try {
      const caps = await fetchAnnotateCapabilities(accessToken)
      setLocalDisk(caps.local_disk_enabled)
      if (caps.local_disk_enabled) {
        const local = await listLocalAnnotationProjects(accessToken)
        const merged = new Map<string, AnnotationProjectSummary>()
        for (const p of idb.map((x) => ({ ...x, updatedAt: x.updatedAt }))) merged.set(p.id, p)
        for (const p of local) merged.set(p.id, p)
        setSavedList([...merged.values()].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')))
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'API unavailable'
      if (msg.includes('503') || msg.toLowerCase().includes('not configured for authentication')) {
        setError(
          'API auth is not configured. For local dev set KERNELLAB_AUTH_DISABLED=1 in backend/.env (or set SUPABASE_JWT_SECRET), then restart uvicorn.',
        )
      }
    }
  }, [accessToken])

  useEffect(() => {
    void refreshSaved()
  }, [refreshSaved])

  const setProjectSafe = useCallback((next: VideoAnnotationProject | null) => {
    revokeProjectFrameUrls(project)
    setProject(next)
    setFrameIndex(0)
    setSelectedBoxId(null)
    setSelectedSegmentationId(null)
    const firstId = next ? Object.keys(next.identities)[0] ?? null : null
    setActiveReidId(firstId)
    undoStack.current = []
    redoStack.current = []
  }, [project])

  const commitProject = useCallback(
    (next: VideoAnnotationProject) => {
      if (project) {
        undoStack.current = [...undoStack.current.slice(-29), project]
        redoStack.current = []
      }
      setProject(touchUpdated(next))
    },
    [project],
  )

  const undo = useCallback(() => {
    const previous = undoStack.current.at(-1)
    if (!previous || !project) return
    undoStack.current = undoStack.current.slice(0, -1)
    redoStack.current = [project, ...redoStack.current].slice(0, 30)
    setProject(previous)
    setSelectedBoxId(null)
    setSelectedSegmentationId(null)
    setInfoMessage('Undid the last annotation edit.')
  }, [project])

  const redo = useCallback(() => {
    const next = redoStack.current[0]
    if (!next || !project) return
    redoStack.current = redoStack.current.slice(1)
    undoStack.current = [...undoStack.current.slice(-29), project]
    setProject(next)
    setSelectedBoxId(null)
    setSelectedSegmentationId(null)
    setInfoMessage('Restored the annotation edit.')
  }, [project])

  const updateFrameBoxes = useCallback(
    (boxes: AnnotationBox[], newIdentity?: ReIdIdentity) => {
      if (!project || !currentFrame) return
      const frames = project.frames.map((f) =>
        f.frameIndex === currentFrame.frameIndex ? { ...f, boxes } : f,
      )
      const identities = pruneUnusedIdentities(
        frames,
        newIdentity ? { ...project.identities, [newIdentity.id]: newIdentity } : project.identities,
      )
      commitProject({ ...project, frames, identities })
      setActiveReidId((prev) =>
        newIdentity ? newIdentity.id : prev && identities[prev] ? prev : Object.keys(identities)[0] ?? null,
      )
    },
    [project, currentFrame, commitProject],
  )

  const updateFrameSegmentations = useCallback(
    (segmentations: AnnotationSegmentation[]) => {
      if (!project || !currentFrame) return
      const frames = project.frames.map((frame) =>
        frame.frameIndex === currentFrame.frameIndex ? { ...frame, segmentations } : frame,
      )
      const identities = pruneUnusedIdentities(frames, project.identities)
      commitProject({ ...project, frames, identities })
    },
    [project, currentFrame, commitProject],
  )

  const updateCurrentFrameMetadata = useCallback(
    (updates: Pick<AnnotatedFrame, 'caption' | 'tags'>) => {
      if (!project || !currentFrame) return
      commitProject({
        ...project,
        frames: project.frames.map((frame) =>
          frame.frameIndex === currentFrame.frameIndex ? { ...frame, ...updates } : frame,
        ),
      })
    },
    [project, currentFrame, commitProject],
  )

  const jumpTo = useCallback((frameArrayIndex: number, boxId?: string) => {
    setFrameIndex(frameArrayIndex)
    setSelectedBoxId(boxId ?? null)
    setSelectedSegmentationId(null)
  }, [])

  const interpolateIdentity = useCallback(
    (reidId: string) => {
      if (!project) return
      const { project: next, added } = interpolateTrack(project, reidId)
      if (added === 0) {
        setInfoMessage('Nothing to interpolate: this identity needs boxes on two frames with a gap between them.')
        return
      }
      commitProject(next)
      setInfoMessage(`Interpolated ${added} box(es) for ${project.identities[reidId]?.displayName ?? reidId}. Review them (marked ~), then undo if needed.`)
    },
    [project, commitProject],
  )

  const interpolateAllIdentities = useCallback(() => {
    if (!project) return
    let working = project
    let total = 0
    for (const reidId of Object.keys(project.identities)) {
      const res = interpolateTrack(working, reidId)
      working = res.project
      total += res.added
    }
    if (total === 0) {
      setInfoMessage('No track gaps to fill.')
      return
    }
    // One commit, so a single Undo removes the whole pass.
    commitProject(working)
    setInfoMessage(`Interpolated ${total} box(es) across all tracks. Interpolated boxes are marked ~ in the box list.`)
  }, [project, commitProject])

  const deleteSelectedBox = useCallback(() => {
    if (!selectedBoxId || !currentFrame) return
    updateFrameBoxes(currentFrame.boxes.filter((b) => b.id !== selectedBoxId))
    setSelectedBoxId(null)
    setInfoMessage('Box removed from this frame.')
  }, [selectedBoxId, currentFrame, updateFrameBoxes])

  const deleteSelectedSegmentation = useCallback(() => {
    if (!selectedSegmentationId || !currentFrame) return
    updateFrameSegmentations(
      currentFrame.segmentations.filter((item) => item.id !== selectedSegmentationId),
    )
    setSelectedSegmentationId(null)
    setInfoMessage('Segmentation removed from this frame.')
  }, [selectedSegmentationId, currentFrame, updateFrameSegmentations])

  const runMobileSamForSelectedBox = useCallback(async () => {
    if (!currentFrame || !selectedBox) {
      setError('Select a bounding box to use as the MobileSAM prompt.')
      return
    }
    setSegmenting(true)
    setError(null)
    try {
      const sourceBlob = await blobFromImageUrl(currentFrame.imageUrl)
      const sourceFile = new File([sourceBlob], `frame-${currentFrame.frameIndex}.png`, {
        type: sourceBlob.type || 'image/png',
      })
      const [x1, y1, x2, y2] = selectedBox.bbox
      const result = await processImage(
        sourceFile,
        [{
          op: 'mobile_sam',
          params: {
            prompt_type: 'box',
            output: 'mask',
            box_x1_frac: x1 / currentFrame.width,
            box_y1_frac: y1 / currentFrame.height,
            box_x2_frac: x2 / currentFrame.width,
            box_y2_frac: y2 / currentFrame.height,
          },
        }],
        accessToken,
      )
      if (!result.sam_mask_png_base64) {
        throw new Error('MobileSAM completed without returning a mask.')
      }
      const identity = project?.identities[selectedBox.reidId]
      const segmentation: AnnotationSegmentation = {
        id: crypto.randomUUID(),
        className: selectedBox.className,
        reidId: selectedBox.reidId,
        polygons: [],
        maskDataUrl: `data:image/png;base64,${result.sam_mask_png_base64}`,
        source: 'mobile_sam',
        caption: selectedBox.caption,
        color: identity?.color ?? '#62d7e9',
        visible: true,
        locked: false,
      }
      updateFrameSegmentations([...currentFrame.segmentations, segmentation])
      setSelectedSegmentationId(segmentation.id)
      setSelectedBoxId(null)
      setAnnotationMode('segmentation')
      setInfoMessage('MobileSAM mask added as an editable annotation layer.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'MobileSAM segmentation failed')
    } finally {
      setSegmenting(false)
    }
  }, [currentFrame, selectedBox, accessToken, project, updateFrameSegmentations])

  /** MobileSAM on later frames, prompted by the previous frame's mask box padded by 10%. */
  const propagateSelectedMask = useCallback(async () => {
    if (!project || !currentFrame || !selectedSegmentation) return
    const source = selectedSegmentation
    propagateCancel.current = false
    setError(null)
    setInfoMessage(null)
    let frames = project.frames
    let prev = maskBBox(
      (await segmentationAlphaCanvas(source, currentFrame.width, currentFrame.height))
        .getContext('2d')!
        .getImageData(0, 0, currentFrame.width, currentFrame.height).data,
      currentFrame.width,
      currentFrame.height,
    )
    let done = 0
    let stopReason = ''
    try {
      for (let k = frameIndex + 1; k <= frameIndex + propagateCount && k < frames.length; k++) {
        if (!prev) {
          stopReason = 'the mask is empty'
          break
        }
        if (propagateCancel.current) {
          stopReason = 'cancelled'
          break
        }
        setPropagating(`Frame ${k - frameIndex} of ${Math.min(propagateCount, frames.length - 1 - frameIndex)}`)
        const frame = frames[k]
        const [x1, y1, x2, y2] = padBox(prev.bbox, 0.1, frame.width, frame.height)
        const blob = await blobFromImageUrl(frame.imageUrl)
        const result = await processImage(
          new File([blob], `frame-${frame.frameIndex}.png`, { type: blob.type || 'image/png' }),
          [{
            op: 'mobile_sam',
            params: {
              prompt_type: 'box',
              output: 'mask',
              box_x1_frac: x1 / frame.width,
              box_y1_frac: y1 / frame.height,
              box_x2_frac: x2 / frame.width,
              box_y2_frac: y2 / frame.height,
            },
          }],
          accessToken,
        )
        if (!result.sam_mask_png_base64) {
          stopReason = 'MobileSAM returned no mask'
          break
        }
        const maskDataUrl = `data:image/png;base64,${result.sam_mask_png_base64}`
        const next = maskBBox(
          (await segmentationAlphaCanvas({ maskDataUrl, polygons: [] }, frame.width, frame.height))
            .getContext('2d')!
            .getImageData(0, 0, frame.width, frame.height).data,
          frame.width,
          frame.height,
        )
        // A mask that vanishes or changes area more than 3x has most likely lost the object.
        if (!next || next.area > prev.area * 3 || next.area * 3 < prev.area) {
          stopReason = `the mask changed too much on frame ${frame.frameIndex}`
          break
        }
        const copy: AnnotationSegmentation = {
          ...source,
          id: crypto.randomUUID(),
          polygons: [],
          maskDataUrl,
          source: 'mobile_sam',
          locked: false,
          visible: true,
        }
        frames = frames.map((f, i) => (i === k ? { ...f, segmentations: [...f.segmentations, copy] } : f))
        prev = next
        done++
      }
    } catch (e) {
      stopReason = e instanceof Error ? e.message : 'MobileSAM failed'
    } finally {
      setPropagating(null)
    }
    // One commit, so a single Undo removes the whole run.
    if (done > 0) commitProject({ ...project, frames })
    const summary = `Propagated the mask to ${done} frame${done === 1 ? '' : 's'}`
    if (stopReason && stopReason !== 'cancelled' && done === 0) setError(`Could not propagate: ${stopReason}.`)
    else setInfoMessage(stopReason ? `${summary}; stopped because ${stopReason}.` : `${summary}.`)
  }, [project, currentFrame, selectedSegmentation, frameIndex, propagateCount, accessToken, commitProject])

  const canForwardToNext =
    project !== null && frameIndex < project.frames.length - 1 && (currentFrame?.boxes.length ?? 0) > 0

  const forwardBoxesToNext = useCallback(() => {
    if (!project || currentFrame === null) return
    const nextFrame = project.frames[frameIndex + 1]
    if (!nextFrame) return
    if (currentFrame.boxes.length === 0) {
      setError('Draw at least one box on this frame before forwarding.')
      setInfoMessage(null)
      return
    }
    if (
      nextFrame.boxes.length > 0 &&
      !window.confirm('Replace boxes on the next frame with copies from this frame?')
    ) {
      return
    }
    setError(null)
    try {
      const next = forwardBoxesToNextFrame(project, frameIndex)
      commitProject(next)
      setFrameIndex(frameIndex + 1)
      setSelectedBoxId(null)
      setInfoMessage(
        `Forwarded ${currentFrame.boxes.length} box(es) to frame ${nextFrame.frameIndex}. Adjust positions, then forward again.`,
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not forward boxes')
    }
  }, [project, currentFrame, frameIndex, commitProject])

  const applyReidToSelection = useCallback(
    (reidId: string) => {
      if (!project) return
      const label = project.identities[reidId]?.displayName ?? reidId
      if (selectedBoxId && currentFrame) {
        updateFrameBoxes(
          currentFrame.boxes.map((b) => (b.id === selectedBoxId ? { ...b, reidId } : b)),
        )
        setInfoMessage(`Re-ID set to ${label} (box kept, no redraw).`)
      } else if (selectedSegmentationId && currentFrame) {
        updateFrameSegmentations(
          currentFrame.segmentations.map((item) =>
            item.id === selectedSegmentationId ? { ...item, reidId } : item,
          ),
        )
        setInfoMessage(`Identity set to ${label} for the selected segmentation.`)
      }
      setActiveReidId(reidId)
    },
    [
      project,
      selectedBoxId,
      selectedSegmentationId,
      currentFrame,
      updateFrameBoxes,
      updateFrameSegmentations,
    ],
  )

  const detectOpts = useMemo(
    () => ({
      conf,
      maxDet,
      targetClasses,
      propagateReid,
      appearanceReid,
      accessToken,
    }),
    [conf, maxDet, targetClasses, propagateReid, appearanceReid, accessToken],
  )

  const addIdentity = useCallback(() => {
    if (!project) return
    const ident = createIdentity(newLabel, project.identities)
    commitProject({
      ...project,
      identities: { ...project.identities, [ident.id]: ident },
    })
    setActiveReidId(ident.id)
  }, [project, newLabel, commitProject])

  const onMediaSelected = useCallback(
    async (file: File) => {
      setError(null)
      setExtracting(true)
      setExtractProgress('0%')
      try {
        if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(file.name)) {
          const bitmap = await createImageBitmap(file)
          const imageUrl = URL.createObjectURL(file)
          const id = newProjectId()
          setProjectSafe({
            schemaVersion: 2,
            id,
            videoName: file.name,
            width: bitmap.width,
            height: bitmap.height,
            durationSec: 0,
            sampleFps: 1,
            targetClasses,
            imageCaption: '',
            tags: [],
            identities: {},
            frames: [{
              frameIndex: 0,
              timestampSec: 0,
              imageUrl,
              width: bitmap.width,
              height: bitmap.height,
              boxes: [],
              segmentations: [],
              caption: '',
              tags: [],
            }],
            updatedAt: new Date().toISOString(),
          })
          bitmap.close()
          setActiveReidId(null)
          setInfoMessage(null)
          return
        }
        const { frames, durationSec, width, height } = await extractVideoFrames(file, {
          sampleFps,
          maxFrames,
          onProgress: (d, t) => setExtractProgress(`${Math.round((d / t) * 100)}%`),
        })
        const annotated: AnnotatedFrame[] = frames.map((f) => ({
          frameIndex: f.frameIndex,
          timestampSec: f.timestampSec,
          imageUrl: f.objectUrl,
          width: f.width,
          height: f.height,
          boxes: [],
          segmentations: [],
          caption: '',
          tags: [],
        }))
        const id = newProjectId()
        setProjectSafe({
          schemaVersion: 2,
          id,
          videoName: file.name,
          width,
          height,
          durationSec,
          sampleFps,
          targetClasses,
          imageCaption: '',
          tags: [],
          identities: {},
          frames: annotated,
          updatedAt: new Date().toISOString(),
        })
        setActiveReidId(null)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to extract frames')
      } finally {
        setExtracting(false)
        setExtractProgress('')
      }
    },
    [sampleFps, maxFrames, targetClasses, setProjectSafe],
  )

  const runYoloCurrent = useCallback(async () => {
    if (!project) return
    setDetecting(true)
    setError(null)
    setInfoMessage(null)
    try {
      const next = await detectAndMergeFrame(project, frameIndex, detectOpts)
      commitProject(next)
      const n = next.frames[frameIndex]?.boxes.length ?? 0
      setInfoMessage(
        n > 0
          ? `YOLO found ${n} box(es) on this frame.`
          : 'YOLO finished with 0 detections on this frame (try lowering conf or checking backend/yolo26n.onnx).',
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Detection failed')
    } finally {
      setDetecting(false)
    }
  }, [project, frameIndex, detectOpts, commitProject])

  const runYoloAll = useCallback(async () => {
    if (!project) return
    setDetecting(true)
    setError(null)
    setInfoMessage(null)
    try {
      let working = project
      const total = working.frames.length
      for (let i = 0; i < total; i++) {
        setExtractProgress(`YOLO ${i + 1} / ${total}`)
        working = await detectAndMergeFrame(working, i, detectOpts)
      }
      commitProject(working)
      const boxCount = countBoxes(working.frames)
      setInfoMessage(
        boxCount > 0
          ? `YOLO all frames done: ${boxCount} total boxes. Click Save project to keep them.`
          : `YOLO ran on ${total} frames but found 0 boxes — lower conf, pick classes (e.g. person), or ensure backend has yolo26n.onnx.`,
      )
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Batch detection failed'
      setError(`${msg} (partial results may be on screen — save if needed.)`)
    } finally {
      setDetecting(false)
      setExtractProgress('')
    }
  }, [project, detectOpts, commitProject])

  useEffect(() => {
    if (!project || extracting || detecting) return
    setAutosaveState('saving')
    const timer = window.setTimeout(() => {
      saveProjectToIndexedDb(project)
        .then(() => setAutosaveState('saved'))
        .catch(() => setAutosaveState('error'))
    }, 900)
    return () => window.clearTimeout(timer)
  }, [project, extracting, detecting])

  const persistProject = useCallback(async () => {
    if (!project) return
    setSaving(true)
    setSaveMessage(null)
    setError(null)
    try {
      const next = touchUpdated(project)
      setProject(next)
      const boxCount = countBoxes(next.frames)
      await saveProjectToIndexedDb(next)
      const verify = await verifyProjectInIndexedDb(next.id, next.frames.length, boxCount)
      let diskNote = ''
      if (localDisk) {
        const framesPayload = await Promise.all(
          next.frames.map(async (f) => {
            const blob = await blobFromImageUrl(f.imageUrl)
            return {
              frameIndex: f.frameIndex,
              timestampSec: f.timestampSec,
              imageBase64: await blobToBase64(blob),
              mime: blob.type || 'image/jpeg',
              boxes: f.boxes,
              segmentations: f.segmentations,
              caption: f.caption,
              tags: f.tags,
            }
          }),
        )
        await saveLocalAnnotationProject(
          {
            schemaVersion: 2,
            id: next.id,
            videoName: next.videoName,
            width: next.width,
            height: next.height,
            durationSec: next.durationSec,
            sampleFps: next.sampleFps,
            targetClasses: next.targetClasses,
            imageCaption: next.imageCaption,
            tags: next.tags,
            identities: next.identities,
            frames: framesPayload,
            updatedAt: next.updatedAt,
          },
          accessToken,
        )
        diskNote = ' Also synced to local disk (backend/annotations/).'
      }
      if (!verify.ok) {
        setError(verify.message)
      } else {
        setSaveMessage(`${verify.message}${diskNote}`)
      }
      await refreshSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save project')
    } finally {
      setSaving(false)
    }
  }, [project, localDisk, accessToken, refreshSaved])

  const loadSaved = useCallback(
    async (id: string) => {
      const loaded = await loadProjectFromIndexedDb(id)
      if (loaded) setProjectSafe(loaded)
    },
    [setProjectSafe],
  )

  const downloadSaved = useCallback(
    async (id: string) => {
      const loaded = await loadProjectFromIndexedDb(id)
      if (!loaded) return
      const purge = import.meta.env.PROD || !localDisk
      await downloadAndPurgeProject(loaded, { purgeFromIndexedDb: purge })
      if (localDisk) {
        try {
          await deleteLocalAnnotationProject(id, accessToken)
        } catch {
          /* */
        }
      }
      revokeProjectFrameUrls(loaded)
      if (project?.id === id) setProjectSafe(null)
      await refreshSaved()
    },
    [localDisk, accessToken, project, refreshSaved, setProjectSafe],
  )

  const deleteSaved = useCallback(
    async (id: string) => {
      await deleteProjectFromIndexedDb(id)
      if (localDisk) {
        try {
          await deleteLocalAnnotationProject(id, accessToken)
        } catch {
          /* */
        }
      }
      if (project?.id === id) setProjectSafe(null)
      await refreshSaved()
    },
    [localDisk, accessToken, project, refreshSaved, setProjectSafe],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!project) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
        return
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setFrameIndex((i) => Math.max(0, i - 1))
        setSelectedBoxId(null)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setFrameIndex((i) => Math.min(project.frames.length - 1, i + 1))
        setSelectedBoxId(null)
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!currentFrame) return
        if (selectedBoxId) {
          e.preventDefault()
          deleteSelectedBox()
        } else if (selectedSegmentationId) {
          e.preventDefault()
          deleteSelectedSegmentation()
        }
      } else if (e.key === 'Escape') {
        setSelectedBoxId(null)
        setSelectedSegmentationId(null)
      } else if (e.key === 'n' || e.key === 'N') {
        addIdentity()
      } else if (e.key === '[' || e.key === ']') {
        if (identityList.length === 0) return
        e.preventDefault()
        const selectedReid =
          selectedBoxId && currentFrame
            ? currentFrame.boxes.find((b) => b.id === selectedBoxId)?.reidId
            : null
        const curIdx = selectedReid
          ? identityList.findIndex((i) => i.id === selectedReid)
          : identityList.findIndex((i) => i.id === activeReidId)
        const base = curIdx >= 0 ? curIdx : 0
        const nextIdx =
          e.key === ']'
            ? (base + 1) % identityList.length
            : (base - 1 + identityList.length) % identityList.length
        const ident = identityList[nextIdx]
        if (ident) applyReidToSelection(ident.id)
      } else {
        const idx = identityHotkeyIndex(e.key)
        if (idx !== null) {
          const ident = identityList[idx]
          if (ident) applyReidToSelection(ident.id)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    project,
    selectedBoxId,
    selectedSegmentationId,
    currentFrame,
    deleteSelectedBox,
    deleteSelectedSegmentation,
    addIdentity,
    identityList,
    applyReidToSelection,
    activeReidId,
    undo,
    redo,
  ])

  const filteredCoco = useMemo(() => {
    const q = classFilter.trim().toLowerCase()
    if (!q) return COCO80_CLASS_NAMES.slice(0, 24)
    return COCO80_CLASS_NAMES.filter((n) => n.toLowerCase().includes(q)).slice(0, 40)
  }, [classFilter])

  const toggleClass = (name: string) => {
    const key = name.toLowerCase()
    setTargetClasses((prev) =>
      prev.includes(key) ? prev.filter((c) => c !== key) : [...prev, key].sort(),
    )
  }

  const multiFrame = (project?.frames.length ?? 0) > 1
  const labelOptions = [
    ...new Set([
      ...(project?.frames.flatMap((f) => [...f.boxes, ...f.segmentations].map((o) => o.className)) ?? []),
      ...COCO80_CLASS_NAMES.map((n) => n.toLowerCase()),
    ]),
  ]
  const labelField = (
    <label className="annotate__inline-field" title="Type any label. New boxes, masks and people use it.">
      Label
      <input
        className="annotate__label-input"
        list="annotate-labels"
        value={label}
        placeholder="person"
        onChange={(e) => setLabel(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
    </label>
  )
  const objectLabelInput = (value: string, onChange: (next: string) => void) => (
    <label>
      Label
      <input list="annotate-labels" value={value} onChange={(e) => onChange(e.target.value.toLowerCase())} />
    </label>
  )
  const yoloButtons = project && (
    <>
      <button
        type="button"
        className="btn btn--primary btn--sm"
        disabled={detecting}
        onClick={() => void runYoloCurrent()}
      >
        {detecting ? 'Running YOLO…' : multiFrame ? 'YOLO this frame' : 'Detect with YOLO'}
      </button>
      {multiFrame && (
        <button type="button" className="btn btn--sm" disabled={detecting} onClick={() => void runYoloAll()}>
          YOLO all frames
        </button>
      )}
    </>
  )
  const hasBoxes = (currentFrame?.boxes.length ?? 0) > 0
  const taskHint = (() => {
    if (annotationMode === 'boxes') {
      return hasBoxes
        ? 'Drag a box to move it, drag a corner to resize, or drag on empty space for a new one. Del removes the selected box.'
        : `Detect with YOLO (it knows the 80 COCO classes), or drag on the image to draw a "${newLabel}" box.`
    }
    if (annotationMode === 'segmentation') {
      if (segmentationTool === 'polygon') {
        return 'Click to add points. Enter, double-click or click the first point to finish. Backspace removes the last point, Esc cancels.'
      }
      if (selectedSegmentation?.locked) return 'This mask is locked. Untick "Lock brush edits" to change it.'
      if (segmentationTool === 'brush-erase') {
        return selectedSegmentation
          ? 'Drag to erase from the selected mask.'
          : 'Nothing to erase yet. Select a mask in Layers, or paint one with Brush first.'
      }
      return selectedSegmentation
        ? 'Drag to add to the selected mask. Press Esc to start a new mask instead.'
        : `Drag on the image to paint a new "${newLabel}" mask.`
    }
    if (annotationMode === 'identities') {
      if (!hasBoxes) return 'Step 1: detect or draw boxes on this frame.'
      return selectedBox
        ? 'Click a person on the right, or press 1–9, to give this box that ID.'
        : 'Click a box on the image to select it.'
    }
    return 'Describe the image and this frame. Select a box or mask to caption it.'
  })()

  // The brush cannot act: eraser with no mask, or any brush on a locked mask.
  const hintWarn =
    annotationMode === 'segmentation' &&
    segmentationTool !== 'polygon' &&
    (selectedSegmentation ? selectedSegmentation.locked : segmentationTool === 'brush-erase')

  return (
    <div className="annotate">
      <header className="annotate__head">
        <h1 className="annotate__head-title">Annotate</h1>
        <p className="annotate__head-lede">
          Upload an image or video, choose what to make, then export COCO, YOLO or V-Rush JSON.
        </p>
      </header>

      {error && <div className="banner banner--error">{error}</div>}
      {saveMessage && <div className="banner banner--ok">{saveMessage}</div>}
      {infoMessage && <div className="banner banner--ok">{infoMessage}</div>}

      <section className={`dock-panel annotate__panel${project ? ' annotate__panel--loaded' : ''}`}>
        <h2 className="dock-panel__title">
          <span className="dock-panel__dot dock-panel__dot--violet" />
          {project ? project.videoName : 'Image or video'}
        </h2>
        <AnnotateVideoUpload
          disabled={false}
          extracting={extracting}
          progress={extractProgress}
          sampleFps={sampleFps}
          maxFrames={maxFrames}
          onSampleFpsChange={setSampleFps}
          onMaxFramesChange={setMaxFrames}
          onFile={(f) => void onMediaSelected(f)}
        />
        {project && (
          <div className="annotate__actions">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={saving}
              onClick={() => void persistProject()}
            >
              {saving ? 'Saving…' : 'Save project'}
            </button>
            <span className={`annotate__autosave annotate__autosave--${autosaveState}`} role="status">
              {autosaveState === 'saving'
                ? 'Autosaving…'
                : autosaveState === 'saved'
                  ? 'Autosaved locally'
                  : autosaveState === 'error'
                    ? 'Autosave failed'
                    : 'Autosave ready'}
            </span>
          </div>
        )}
        {detecting && extractProgress && <p className="panel-hint">{extractProgress}</p>}
      </section>

      {project && currentFrame && (
        <div className="annotate__workspace">
          <datalist id="annotate-labels">
            {labelOptions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <section className="annotate__main dock-panel">
            <div className="annotate__mode-tabs" role="tablist" aria-label="What do you want to make?">
              {([
                ['boxes', 'Boxes', 'Rectangles around objects, for detection'],
                ['segmentation', 'Masks', 'Pixel outlines, painted or drawn'],
                ['identities', 'Re-ID', 'The same person keeps one ID across frames'],
                ['captions', 'Captions', 'Text for the image, frames and objects'],
              ] as Array<[AnnotationMode, string, string]>).map(([mode, label, desc]) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={annotationMode === mode}
                  className={`annotate__task${annotationMode === mode ? ' annotate__task--on' : ''}`}
                  onClick={() => {
                    setAnnotationMode(mode)
                    // Keep a selected box: it is the MobileSAM prompt in Masks and the target in Re-ID.
                    setSelectedSegmentationId(null)
                  }}
                >
                  <span className="annotate__task-name">{label}</span>
                  <span className="annotate__task-desc">{desc}</span>
                </button>
              ))}
            </div>

            <div className="annotate__taskbar">
              {annotationMode === 'boxes' && (
                <>
                  {labelField}
                  {yoloButtons}
                  <label className="annotate__inline-field">
                    Min confidence
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={conf}
                      onChange={(e) => setConf(Number(e.target.value))}
                    />
                  </label>
                  <details className="annotate__classes">
                    <summary>YOLO classes: {targetClasses.length ? targetClasses.join(', ') : 'all'}</summary>
                        <span className="annotate__label" id="annotate-classes-label">
                          Target classes · {targetClasses.length ? targetClasses.join(', ') : 'person (default)'}
                        </span>
                        <div className="annotate__class-pick">
                          <input
                            type="search"
                            className="annotate__input"
                            placeholder="Filter COCO classes…"
                            aria-label="Filter COCO classes"
                            value={classFilter}
                            onChange={(e) => setClassFilter(e.target.value)}
                          />
                          <div className="annotate__class-list" role="group" aria-labelledby="annotate-classes-label">
                            {filteredCoco.map((name) => (
                              <button
                                key={name}
                                type="button"
                                className={`annotate__chip annotate__chip--sm${
                                  targetClasses.includes(name.toLowerCase()) ? ' annotate__chip--on' : ''
                                }`}
                                onClick={() => toggleClass(name)}
                              >
                                {name}
                              </button>
                            ))}
                          </div>
                        </div>
                  </details>
                </>
              )}
              {annotationMode === 'segmentation' && (
                <>
                  {labelField}
                  <div className="annotate__toolgroup" role="group" aria-label="Mask tool">
                    {([
                      ['brush-add', 'Brush'],
                      ['brush-erase', 'Eraser'],
                      ['polygon', 'Polygon'],
                    ] as const).map(([tool, label]) => (
                      <button
                        key={tool}
                        type="button"
                        aria-pressed={segmentationTool === tool}
                        className={`btn btn--sm${segmentationTool === tool ? '' : ' btn--ghost'}`}
                        onClick={() => setSegmentationTool(tool)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {segmentationTool !== 'polygon' && (
                    <label className="annotate__inline-field">
                      Size
                      <input
                        type="range"
                        min={4}
                        max={120}
                        value={brushSize}
                        onChange={(event) => setBrushSize(Number(event.target.value))}
                      />
                      <span className="annotate__mono">{brushSize}px</span>
                    </label>
                  )}
                  {multiFrame && selectedSegmentation && (
                    <span className="annotate__inline-field">
                      {propagating ? (
                        <>
                          <span role="status">Propagating · {propagating}</span>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => {
                              propagateCancel.current = true
                            }}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn--sm"
                            disabled={segmenting || frameIndex >= project.frames.length - 1}
                            onClick={() => void propagateSelectedMask()}
                            title="Track this mask into the next frames with MobileSAM"
                          >
                            Propagate → next
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            aria-label="Frames to propagate"
                            value={propagateCount}
                            onChange={(e) => setPropagateCount(Math.max(1, Number(e.target.value) || 1))}
                          />
                          frames
                        </>
                      )}
                    </span>
                  )}
                  {hasBoxes && (
                    <button
                      type="button"
                      className="btn btn--sm annotate__push"
                      disabled={!selectedBoxId || segmenting}
                      onClick={() => void runMobileSamForSelectedBox()}
                      title={selectedBoxId ? 'Mask the selected box with MobileSAM' : 'Select a box in Layers first'}
                    >
                      {segmenting ? 'Segmenting…' : selectedBoxId ? 'MobileSAM from box' : 'MobileSAM: select a box'}
                    </button>
                  )}
                </>
              )}
              {annotationMode === 'identities' && (
                <>
                  <ol className="annotate__steps">
                    <li>Detect or draw boxes</li>
                    <li>Click a box, then a person (or press 1–9)</li>
                    <li>{multiFrame ? 'Forward to the next frame: IDs stay' : 'Export: IDs are saved with each box'}</li>
                  </ol>
                  {labelField}
                  {yoloButtons}
                  {multiFrame && (
                    <label className="annotate__check">
                      <input
                        type="checkbox"
                        checked={propagateReid}
                        onChange={(e) => setPropagateReid(e.target.checked)}
                      />
                      YOLO keeps IDs across frames
                    </label>
                  )}
                  {multiFrame && propagateReid && (
                    <label className="annotate__check" title="Compares clothing colours as well as box overlap, and re-finds people hidden for up to 8 frames.">
                      <input
                        type="checkbox"
                        checked={appearanceReid}
                        onChange={(e) => setAppearanceReid(e.target.checked)}
                      />
                      Match by appearance (re-find after occlusion)
                    </label>
                  )}
                  {multiFrame && (
                    <button
                      type="button"
                      className="btn btn--sm"
                      disabled={!canForwardToNext}
                      onClick={forwardBoxesToNext}
                      title="Copy this frame's boxes and IDs to the next frame"
                    >
                      Forward to next frame
                    </button>
                  )}
                </>
              )}
              {annotationMode === 'captions' && (
                <span>Write captions on the right. Click a box or mask to caption that object.</span>
              )}
            </div>
            {multiFrame && (
              <div className="annotate__frame-strip">
                {project.frames.map((f, i) => (
                  <button
                    key={f.frameIndex}
                    type="button"
                    className={`annotate__thumb${i === frameIndex ? ' annotate__thumb--on' : ''}${
                      f.boxes.length > 0 ? ' annotate__thumb--complete' : ''
                    }`}
                    onClick={() => {
                      setFrameIndex(i)
                      setSelectedBoxId(null)
                      setSelectedSegmentationId(null)
                    }}
                    title={`Frame ${f.frameIndex} · ${f.boxes.length} boxes · ${f.segmentations.length} masks`}
                  >
                    <img src={f.imageUrl} alt="" />
                    <span className="annotate__thumb-badge">
                      {f.boxes.length}/{f.segmentations.length}
                    </span>
                    {(f.boxes.length > 0 || f.segmentations.length > 0 || f.caption.trim()) && (
                      <span className="annotate__thumb-state" aria-label="Annotated">✓</span>
                    )}
                  </button>
                ))}
              </div>
            )}
            <AnnotateCanvas
              imageUrl={currentFrame.imageUrl}
              width={currentFrame.width}
              height={currentFrame.height}
              boxes={currentFrame.boxes}
              segmentations={currentFrame.segmentations}
              mode={annotationMode}
              segmentationTool={segmentationTool}
              brushSize={brushSize}
              identities={project.identities}
              selectedBoxId={selectedBoxId}
              selectedSegmentationId={selectedSegmentationId}
              activeReidId={activeReidId}
              defaultClassName={newLabel}
              onBoxesChange={updateFrameBoxes}
              onSegmentationsChange={updateFrameSegmentations}
              onSelectBox={(id) => {
                setSelectedBoxId(id)
                if (id) setSelectedSegmentationId(null)
              }}
              onSelectSegmentation={(id) => {
                setSelectedSegmentationId(id)
                if (id) setSelectedBoxId(null)
              }}
            />
            <div className="annotate__canvas-bar">
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={undoStack.current.length === 0}
                onClick={undo}
              >
                Undo
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={redoStack.current.length === 0}
                onClick={redo}
              >
                Redo
              </button>
              {selectedBoxId && (
                <button type="button" className="btn btn--ghost btn--sm" onClick={deleteSelectedBox}>
                  Delete box
                </button>
              )}
              {selectedSegmentationId && (
                <button type="button" className="btn btn--ghost btn--sm" onClick={deleteSelectedSegmentation}>
                  Delete mask
                </button>
              )}
              <p
                className={`panel-hint annotate__hints${hintWarn ? ' annotate__hints--warn' : ''}`}
                aria-live="polite"
              >
                {taskHint}
              </p>
            </div>
          </section>

          <aside className="annotate__dock dock-panel">
            {annotationMode === 'captions' && (
              <>
                <h3 className="annotate__dock-title">Captions & tags</h3>
                <label className="annotate__caption-field">
                  <span>Project / image caption</span>
                  <textarea
                    rows={2}
                    value={project.imageCaption}
                    onChange={(event) =>
                      commitProject({ ...project, imageCaption: event.target.value })
                    }
                    placeholder="Describe the complete image or video."
                  />
                </label>
                <label className="annotate__caption-field">
                  <span>Current frame caption</span>
                  <textarea
                    rows={2}
                    value={currentFrame.caption}
                    onChange={(event) =>
                      updateCurrentFrameMetadata({
                        caption: event.target.value,
                        tags: currentFrame.tags,
                      })
                    }
                    placeholder="Describe this frame."
                  />
                </label>
                <label className="annotate__caption-field">
                  <span>Frame tags (comma separated)</span>
                  <input
                    value={currentFrame.tags.join(', ')}
                    onChange={(event) =>
                      updateCurrentFrameMetadata({
                        caption: currentFrame.caption,
                        tags: event.target.value
                          .split(',')
                          .map((tag) => tag.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder="outdoor, occluded, night"
                  />
                </label>
              </>
            )}
            {annotationMode === 'identities' && (
              <>
                <h3 className="annotate__dock-title">Re-ID identities</h3>
                <button type="button" className="btn btn--sm" onClick={addIdentity}>
                  + New person
                </button>
                <p className="panel-hint annotate__identity-hint">
                  {selectedBox
                    ? 'Reassign: click a person, 1–9/0 for first ten, or [ ] to cycle everyone.'
                    : 'Active for new boxes: click a person, 1–9/0 for first ten, or [ ] to cycle.'}
                </p>
                <ul className="annotate__identity-list">
                  {identityList.map((ident, i) => {
                    const hotkey = identityHotkeyBadge(i)
                    return (
                    <li key={ident.id}>
                      <button
                        type="button"
                        className={`annotate__identity${
                          selectedBox?.reidId === ident.id ? ' annotate__identity--assigned' : ''
                        }${activeReidId === ident.id ? ' annotate__identity--on' : ''}`}
                        onClick={() => applyReidToSelection(ident.id)}
                      >
                        <span className="annotate__swatch" style={{ background: ident.color }} />
                        <span>{ident.displayName}</span>
                        {hotkey ? (
                          <kbd className="annotate__kbd">{hotkey}</kbd>
                        ) : (
                          <span className="annotate__kbd annotate__kbd--muted" title="Use [ ] to cycle">
                            {i + 1}
                          </span>
                        )}
                      </button>
                      <label className="annotate__caption-field">
                        <span>Identity caption</span>
                        <textarea
                          rows={2}
                          value={ident.caption}
                          onChange={(e) => {
                            setProject(
                              touchUpdated({
                                ...project,
                                identities: {
                                  ...project.identities,
                                  [ident.id]: { ...ident, caption: e.target.value },
                                },
                              }),
                            )
                          }}
                        />
                      </label>
                      <input
                        type="color"
                        value={ident.color}
                        title="Identity color"
                        onChange={(e) => {
                          setProject(
                            touchUpdated({
                              ...project,
                              identities: {
                                ...project.identities,
                                [ident.id]: { ...ident, color: e.target.value },
                              },
                            }),
                          )
                        }}
                      />
                    </li>
                    )
                  })}
                </ul>
              </>
            )}
            {annotationMode !== 'identities' && (
              <>
                <h3 className="annotate__dock-title">Layers</h3>
                <ul className="annotate__layer-list" aria-label="Annotation layers">
                  {currentFrame.boxes.map((box) => (
                    <li key={box.id}>
                      <button
                        type="button"
                        className={selectedBoxId === box.id ? 'is-selected' : ''}
                        onClick={() => {
                          setSelectedBoxId(box.id)
                          setSelectedSegmentationId(null)
                        }}
                      >
                        <span className="annotate__layer-kind">BOX</span>
                        <span>{box.className}</span>
                        <span>{project.identities[box.reidId]?.displayName ?? 'Unassigned'}</span>
                      </button>
                    </li>
                  ))}
                  {currentFrame.segmentations.map((segmentation) => (
                    <li key={segmentation.id}>
                      <button
                        type="button"
                        className={selectedSegmentationId === segmentation.id ? 'is-selected' : ''}
                        onClick={() => {
                          setSelectedSegmentationId(segmentation.id)
                          setSelectedBoxId(null)
                          if (annotationMode !== 'captions') setAnnotationMode('segmentation')
                        }}
                      >
                        <span className="annotate__layer-kind">MASK</span>
                        <span>{segmentation.className}</span>
                        <span>
                          {segmentation.reidId
                            ? project.identities[segmentation.reidId]?.displayName ?? 'Unassigned'
                            : 'Unassigned'}
                        </span>
                      </button>
                    </li>
                  ))}
                  {currentFrame.boxes.length === 0 && currentFrame.segmentations.length === 0 && (
                    <li className="panel-hint">No layers on this frame yet.</li>
                  )}
                </ul>
              </>
            )}
            {(annotationMode !== 'segmentation' || selectedBox) && (
              <>
                <h3 className="annotate__dock-title">Selected box</h3>
                {selectedBox ? (
                  <div className="annotate__box-inspector">
                    {objectLabelInput(selectedBox.className, (className) =>
                      updateFrameBoxes(
                        currentFrame.boxes.map((b) => (b.id === selectedBox.id ? { ...b, className } : b)),
                      ),
                    )}
                    <label>
                      Re-ID
                      <select
                        value={selectedBox.reidId}
                        onChange={(e) => {
                          const reidId = e.target.value
                          updateFrameBoxes(
                            currentFrame.boxes.map((b) =>
                              b.id === selectedBox.id ? { ...b, reidId } : b,
                            ),
                          )
                        }}
                      >
                        {identityList.map((ident) => (
                          <option key={ident.id} value={ident.id}>
                            {ident.displayName}
                          </option>
                        ))}
                      </select>
                    </label>
                    {project.identities[selectedBox.reidId]?.caption ? (
                      <p className="panel-hint">
                        Caption: {project.identities[selectedBox.reidId].caption}
                      </p>
                    ) : (
                      <p className="panel-hint">Set caption under this person in Re-ID identities.</p>
                    )}
                    <label className="annotate__caption-field">
                      <span>Object caption</span>
                      <textarea
                        rows={2}
                        value={selectedBox.caption}
                        onChange={(event) =>
                          updateFrameBoxes(
                            currentFrame.boxes.map((box) =>
                              box.id === selectedBox.id
                                ? { ...box, caption: event.target.value }
                                : box,
                            ),
                          )
                        }
                      />
                    </label>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={deleteSelectedBox}>
                      Delete box
                    </button>
                  </div>
                ) : (
                  <p className="panel-hint">Click a box on the image or in Layers.</p>
                )}
              </>
            )}
            {(annotationMode === 'segmentation' || (annotationMode === 'captions' && selectedSegmentation)) && (
              <>
                <h3 className="annotate__dock-title">Selected mask</h3>
                {selectedSegmentation ? (
                  <div className="annotate__box-inspector">
                    {objectLabelInput(selectedSegmentation.className, (className) =>
                      updateFrameSegmentations(
                        currentFrame.segmentations.map((item) =>
                          item.id === selectedSegmentation.id ? { ...item, className } : item,
                        ),
                      ),
                    )}
                    <label>
                      Person (optional)
                      <select
                        value={selectedSegmentation.reidId ?? ''}
                        onChange={(event) =>
                          updateFrameSegmentations(
                            currentFrame.segmentations.map((item) =>
                              item.id === selectedSegmentation.id
                                ? { ...item, reidId: event.target.value || null }
                                : item,
                            ),
                          )
                        }
                      >
                        <option value="">No identity</option>
                        {identityList.map((identity) => (
                          <option key={identity.id} value={identity.id}>
                            {identity.displayName}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="annotate__caption-field">
                      <span>Segment caption</span>
                      <textarea
                        rows={2}
                        value={selectedSegmentation.caption}
                        onChange={(event) =>
                          updateFrameSegmentations(
                            currentFrame.segmentations.map((item) =>
                              item.id === selectedSegmentation.id
                                ? { ...item, caption: event.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                    <label className="annotate__check">
                      <input
                        type="checkbox"
                        checked={selectedSegmentation.visible}
                        onChange={(event) =>
                          updateFrameSegmentations(
                            currentFrame.segmentations.map((item) =>
                              item.id === selectedSegmentation.id
                                ? { ...item, visible: event.target.checked }
                                : item,
                            ),
                          )
                        }
                      />
                      Visible
                    </label>
                    <label className="annotate__check">
                      <input
                        type="checkbox"
                        checked={selectedSegmentation.locked}
                        onChange={(event) =>
                          updateFrameSegmentations(
                            currentFrame.segmentations.map((item) =>
                              item.id === selectedSegmentation.id
                                ? { ...item, locked: event.target.checked }
                                : item,
                            ),
                          )
                        }
                      />
                      Lock brush edits
                    </label>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={deleteSelectedSegmentation}
                    >
                      Delete mask
                    </button>
                  </div>
                ) : (
                  <p className="panel-hint">Paint or draw a polygon to make a mask, or click one in Layers.</p>
                )}
              </>
            )}

            <BoxInspector
              frame={currentFrame}
              identities={identityList}
              selectedBoxId={selectedBoxId}
              onSelect={setSelectedBoxId}
              onChange={(boxId, patch) =>
                updateFrameBoxes(currentFrame.boxes.map((b) => (b.id === boxId ? { ...b, ...patch } : b)))
              }
              onDelete={(boxId) => {
                updateFrameBoxes(currentFrame.boxes.filter((b) => b.id !== boxId))
                if (selectedBoxId === boxId) setSelectedBoxId(null)
              }}
            />
            <AnnotateReviewPanel
              project={project}
              onJump={jumpTo}
              onInterpolate={interpolateIdentity}
              onInterpolateAll={interpolateAllIdentities}
            />

            <p className="annotate__stats">
              {project.frames.length} frames · {countBoxes(project.frames)} boxes ·{' '}
              {project.frames.reduce((count, frame) => count + frame.segmentations.length, 0)} masks ·{' '}
              {identityList.length} identities
            </p>
            <div className="annotate__completion">
              <span>
                {project.frames.filter((frame) => frame.boxes.length > 0).length} / {project.frames.length} frames annotated
              </span>
              <progress
                value={project.frames.filter((frame) => frame.boxes.length > 0).length}
                max={project.frames.length}
              />
            </div>
            <details className="annotate__shortcuts">
              <summary>Keyboard shortcuts</summary>
              <dl>
                <div><dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Previous / next frame</dd></div>
                <div><dt><kbd>Ctrl Z</kbd></dt><dd>Undo edit</dd></div>
                <div><dt><kbd>Ctrl Y</kbd></dt><dd>Redo edit</dd></div>
                <div><dt><kbd>N</kbd></dt><dd>New identity</dd></div>
                <div><dt><kbd>Del</kbd></dt><dd>Delete selected box or mask</dd></div>
                <div><dt><kbd>Esc</kbd></dt><dd>Deselect (next brush stroke starts a new mask)</dd></div>
                <div><dt><kbd>Enter</kbd></dt><dd>Finish polygon (Backspace removes last point)</dd></div>
              </dl>
            </details>
          </aside>
        </div>
      )}

      <section className="dock-panel annotate__panel">
        <h2 className="dock-panel__title">
          <span className="dock-panel__dot dock-panel__dot--cyan" />
          Saved annotation projects
        </h2>
        <p className="panel-hint">
          {localDisk
            ? 'Projects sync to browser storage and local disk (git clone). Download ZIP removes browser copy on production.'
            : 'Projects live in your browser until you download the ZIP (then removed on the deployed site).'}
        </p>
        {savedList.length === 0 ? (
          <p className="panel-hint">No saved projects yet.</p>
        ) : (
          <ul className="annotate__saved-list">
            {savedList.map((item) => (
              <li key={item.id} className="annotate__saved-item">
                <div>
                  <strong>{item.videoName}</strong>
                  <span className="annotate__saved-meta">
                    {item.frameCount} frames · {item.boxCount} boxes ·{' '}
                    {item.segmentationCount ?? 0} masks · {item.identityCount} IDs
                  </span>
                </div>
                <div className="annotate__saved-actions">
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => void loadSaved(item.id)}>
                    Open
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => void downloadSaved(item.id)}
                  >
                    Download &amp; clean
                  </button>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => void deleteSaved(item.id)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
