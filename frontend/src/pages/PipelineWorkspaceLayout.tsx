import '../styles/loadWorkspace'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { Link2, Redo2, Undo2 } from 'lucide-react'
import { base64ToFile, processImage } from '../api/cv'
import type { PreloadedImageState } from '../types/cv'
import { isMlOp } from '../cv/mlOps'
import { bboxToCropFraction } from '../lib/bboxCrop'
import { copyTextToClipboard } from '../lib/clipboard'
import { pipelineToPython } from '../lib/pipelineToPython'
import { recordCodeExport, recordStudioImageUpload } from '../lib/recordCodeExport'
import { clamp01, emitSamParamsJson, parseSamParamsJson } from '../lib/samParams'
import { dataUrlToVrushDownloadFile } from '../lib/samMaskCompose'
import { BeforeAfter } from '../components/BeforeAfter'
import { BatchRunner } from '../components/BatchRunner'
import { DatasetTray } from '../components/DatasetTray'
import { FileDrop } from '../components/FileDrop'
import { FlyToStack, type FlyToStackHandle } from '../components/FlyToStack'
import { HistogramPanel } from '../components/HistogramPanel'
import { OpPalette } from '../components/OpPalette'
import { PipelineStack } from '../components/PipelineStack'
import { RecipePanel } from '../components/RecipePanel'
import { ComparePanel } from '../components/ComparePanel'
import { ExamplesPanel } from '../components/ExamplesPanel'
import { RunHistoryPanel } from '../components/RunHistoryPanel'
import { StageStrip } from '../components/StageStrip'
import { SweepPanel } from '../components/SweepPanel'
import { VideoRunner } from '../components/VideoRunner'
import { useI18n } from '../i18n/context'
import { exampleById, exampleToUiSteps, loadSampleImage, markLessonDone, readLessonProgress, SAMPLE_IMAGES, type LessonCheck, type StudioExample } from '../lib/examples'
import { useUndoableState } from '../lib/history'
import { isEditableTarget } from '../lib/keyboard'
import { addRunHistory, clearRunHistory, listRunHistory, makeThumbnail, removeRunHistory, sha256Hex, type RunHistoryEntry } from '../lib/runHistory'
import { StudioTour } from '../components/StudioTour'
import { buildShareUrl, decodeRecipeParam, SHARE_PARAM } from '../lib/shareLink'
import type { RecipeStep } from '../lib/recipeStorage'
import { computeImageStats } from '../lib/imageStats'
import { rememberLastSession, restoreLastSession } from '../lib/recipeStorage'
import { MotionToast } from '../motion'
import type { DetectionItem, ImageStats, OpInfo, PipelineStepUI, ProcessResponse } from '../types/cv'
import type { AppLayoutOutlet } from '../types/layout'

function newKey() {
  return crypto.randomUUID()
}

/** Suggested download filename: same basename as upload; extension matches API ``mime``. */
function downloadNameForProcessedOutput(file: File | null, mime: string): string {
  const ext = mime === 'image/jpeg' ? '.jpg' : mime === 'image/webp' ? '.webp' : '.png'
  if (file?.name) {
    const stem = file.name.replace(/\.[^/.]+$/, '')
    if (stem.length > 0) return `${stem}${ext}`
  }
  return `output${ext}`
}

type WorkspaceTab = 'ops' | 'pipeline'

function recipeStepsToUi(recipe: RecipeStep[]): PipelineStepUI[] {
  return recipe.map((step) => ({
    key: crypto.randomUUID(),
    op: step.op,
    paramsJson: JSON.stringify(step.params, null, 2),
  }))
}

/**
 * Single persistent shell for /studio and /lab so uploads, pipeline, and results
 * survive switching between Classical and Deep Learning tabs.
 */
export function PipelineWorkspaceLayout() {
  const { ops, opsError, accessToken } = useOutletContext<AppLayoutOutlet>()
  const location = useLocation()
  const navigate = useNavigate()
  const { t } = useI18n()
  const mode: 'classical' | 'ml' = location.pathname.startsWith('/lab') ? 'ml' : 'classical'

  const [file, setFile] = useState<File | null>(null)
  const [beforeUrl, setBeforeUrl] = useState<string | null>(null)
  // Undoable pipeline: edits that share a tag (typing in one params box) coalesce into one undo step.
  const pipelineHistory = useUndoableState<PipelineStepUI[]>([])
  const steps = pipelineHistory.value
  const setSteps = pipelineHistory.set
  const { undo: undoSteps, redo: redoSteps, canUndo, canRedo } = pipelineHistory
  const [loadingRun, setLoadingRun] = useState(false)
  const [procError, setProcError] = useState<string | null>(null)
  const [result, setResult] = useState<ProcessResponse | null>(null)
  const [afterSrc, setAfterSrc] = useState<string | null>(null)
  /** Composed MobileSAM preview after mask brush / cut — same pixels as the After pane; null when not refining. */
  const [refinedAfterDataUrl, setRefinedAfterDataUrl] = useState<string | null>(null)
  const [copyNotice, setCopyNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('ops')
  const [flashKey, setFlashKey] = useState<string | null>(null)
  const [runningIdx, setRunningIdx] = useState<number | null>(null)
  const flyRef = useRef<FlyToStackHandle | null>(null)
  const sessionRestored = useRef(false)
  const [clientBeforeStats, setClientBeforeStats] = useState<ImageStats | null>(null)
  /** Pipeline (as sent) of the result on screen — drives stale detection, compare, and history. */
  const [resultPipeline, setResultPipeline] = useState<RecipeStep[] | null>(null)
  /** A single stage re-run at full resolution, shown in the After pane instead of the final output. */
  const [stageView, setStageView] = useState<{ index: number; src: string } | null>(null)
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null)
  const [elapsedMs, setElapsedMs] = useState(0)
  /** Brief success flourish after a manual run: glow + "Done in …" badge. */
  const [celebrate, setCelebrate] = useState<{ key: number; ms: number; cached: boolean } | null>(null)
  const [history, setHistory] = useState<RunHistoryEntry[]>(() => listRunHistory())
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null)
  const [lessonCheck, setLessonCheck] = useState<LessonCheck | null>(null)
  const [lessonProgress, setLessonProgress] = useState<Record<string, string>>(() => readLessonProgress())
  const abortRef = useRef<AbortController | null>(null)
  const [stepPreviews, setStepPreviews] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('vrush-step-previews') !== '0'
    } catch {
      return true
    }
  })
  const [live, setLive] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('vrush-live-preview') === '1'
    } catch {
      return false
    }
  })
  const [histogramOpen, setHistogramOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('vrush-hist-open') !== '0'
    } catch {
      return true
    }
  })
  const [mathOpen, setMathOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('vrush-math-open') === '1'
    } catch {
      return false
    }
  })

  /** Ops shown in the palette for the current route (classical vs ML). */
  const visibleOps = useMemo(
    () => (mode === 'ml' ? ops.filter((o) => isMlOp(o.id)) : ops.filter((o) => !isMlOp(o.id))),
    [ops, mode],
  )

  const opsById = useMemo(() => new Map(ops.map((o) => [o.id, o])), [ops])

  useEffect(() => {
    if (sessionRestored.current || ops.length === 0) return
    sessionRestored.current = true
    const known = new Set(ops.map((op) => op.id))
    // A share link (?r=…) wins over the last local session.
    const params = new URLSearchParams(location.search)
    const token = params.get(SHARE_PARAM)
    if (token) {
      try {
        const shared = decodeRecipeParam(token, known)
        setSteps(recipeStepsToUi(shared.steps), { record: false })
        setWorkspaceTab('pipeline')
        setCopyNotice({ kind: 'ok', text: t('Opened shared pipeline “{name}” ({n} steps). Load an image and run it.', { name: shared.name, n: shared.steps.length }) })
      } catch (error) {
        setCopyNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Invalid share link.' })
      }
      params.delete(SHARE_PARAM)
      const search = params.toString()
      navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true, state: location.state })
      return
    }
    const restored = restoreLastSession(known)
    if (restored.length > 0) {
      setSteps(restored, { record: false })
      setWorkspaceTab('pipeline')
      setCopyNotice({ kind: 'ok', text: t('Restored {n} steps from your last session.', { n: restored.length }) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when ops first arrive
  }, [ops])

  useEffect(() => {
    if (!sessionRestored.current) return
    const timer = window.setTimeout(() => {
      try {
        rememberLastSession(steps)
      } catch {
        // Storage can be blocked; the active workspace still remains usable.
      }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [steps])

  const hasYoloStep = useMemo(() => steps.some((s) => s.op === 'yolo26_detect'), [steps])

  const samStepHandle = useMemo(() => {
    const idx = steps.findIndex((s) => s.op === 'mobile_sam')
    if (idx < 0) return null
    return {
      stepIndex: idx + 1,
      paramsJson: steps[idx].paramsJson,
      key: steps[idx].key,
    }
  }, [steps])

  const samOutputMode = useMemo(() => {
    if (!samStepHandle) return null
    return parseSamParamsJson(samStepHandle.paramsJson).output
  }, [samStepHandle])

  /** Bumped when a SAM prompt changes in the preview; an effect below re-runs the pipeline. */
  const [samRunRequest, setSamRunRequest] = useState(0)
  const samRunDone = useRef(0)

  const onChangeSamParams = useCallback(
    (json: string, runNow?: boolean) => {
      if (!samStepHandle) return
      setSteps(
        (prev) => prev.map((s) => (s.key === samStepHandle.key ? { ...s, paramsJson: json } : s)),
        { tag: `params:${samStepHandle.key}` },
      )
      if (runNow) setSamRunRequest((n) => n + 1)
    },
    [samStepHandle, setSteps],
  )

  const assignStudioFile = useCallback(
    (next: File | null) => {
      setFile(next)
      if (next) void recordStudioImageUpload(accessToken)
    },
    [accessToken],
  )

  useEffect(() => {
    const state = location.state as PreloadedImageState | null
    if (!state || !state.base64 || !state.filename) return
    const f = base64ToFile(state.base64, state.filename, state.mime || 'image/png')
    assignStudioFile(f)
    window.history.replaceState({}, '')
  }, [location.state, assignStudioFile])

  useEffect(() => {
    setResult(null)
    setAfterSrc(null)
    setProcError(null)
    setResultPipeline(null)
    setStageView(null)
    setLessonCheck(null)

    if (!file) {
      setBeforeUrl(null)
      setClientBeforeStats(null)
      return
    }
    const u = URL.createObjectURL(file)
    setBeforeUrl(u)
    let cancelled = false
    computeImageStats(file)
      .then((stats) => {
        if (!cancelled) setClientBeforeStats(stats)
      })
      .catch(() => {
        if (!cancelled) setClientBeforeStats(null)
      })
    return () => {
      cancelled = true
      URL.revokeObjectURL(u)
    }
  }, [file])

  useEffect(() => {
    if (!result?.image_base64) {
      setAfterSrc(null)
      setRefinedAfterDataUrl(null)
      return
    }
    const mime = result.mime || 'image/png'
    setAfterSrc(`data:${mime};base64,${result.image_base64}`)
  }, [result])

  useEffect(() => {
    if (!copyNotice || copyNotice.kind !== 'ok') return
    const t = window.setTimeout(() => setCopyNotice(null), 6000)
    return () => window.clearTimeout(t)
  }, [copyNotice])

  useEffect(() => {
    if (!celebrate) return
    const id = window.setTimeout(() => setCelebrate(null), 2600)
    return () => window.clearTimeout(id)
  }, [celebrate])

  useEffect(() => {
    if (!flashKey) return
    const t = window.setTimeout(() => setFlashKey(null), 1600)
    return () => window.clearTimeout(t)
  }, [flashKey])

  const addOp = useCallback(
    (op: OpInfo, sourceRect?: DOMRect, label?: string) => {
      const key = newKey()
      const commit = () => {
        setSteps((prev) => [
          ...prev,
          {
            key,
            op: op.id,
            paramsJson: JSON.stringify(op.default_params, null, 2),
          },
        ])
        setWorkspaceTab('pipeline')
        setFlashKey(key)
      }
      if (sourceRect && flyRef.current) {
        flyRef.current.fly({
          sourceRect,
          label: label ?? op.label ?? op.id,
          onArrive: commit,
        })
      } else {
        commit()
      }
    },
    [setSteps],
  )

  // ``?add=<opId>`` (from the Ctrl+K command palette) appends one step, even when Studio is already open.
  const handledAddRef = useRef<string | null>(null)
  useEffect(() => {
    if (ops.length === 0) return
    const params = new URLSearchParams(location.search)
    const opId = params.get('add')
    if (!opId) return
    // Effects can re-run before the URL cleanup below lands (e.g. React StrictMode): add once per URL.
    if (handledAddRef.current === location.key + location.search) return
    handledAddRef.current = location.key + location.search
    const op = opsById.get(opId)
    if (op) addOp(op)
    else setCopyNotice({ kind: 'error', text: t('Unknown operation “{id}”.', { id: opId }) })
    params.delete('add')
    const search = params.toString()
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true, state: location.state })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to the URL (and ops arriving) only
  }, [location.search, ops.length])


  const parseSteps = useCallback(() => {
    return steps.map((s) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(s.paramsJson || '{}')
      } catch {
        throw new Error(`Invalid JSON for ${s.op}`)
      }
      const params =
        typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {}
      return { op: s.op, params }
    })
  }, [steps])

  const parsedPipeline = useMemo(() => {
    try {
      return parseSteps()
    } catch {
      return []
    }
  }, [parseSteps])

  const recordRun = useCallback(async (source: File, pipeline: RecipeStep[], res: ProcessResponse) => {
    const [sha256, thumbnail] = await Promise.all([
      sha256Hex(source).catch(() => ''),
      makeThumbnail(`data:${res.mime};base64,${res.image_base64}`),
    ])
    setHistory(
      addRunHistory({
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        input: { name: source.name, size: source.size, type: source.type, sha256 },
        steps: pipeline,
        output: { width: res.width, height: res.height, mime: res.mime, lastKind: res.last_output_kind },
        totalMs: (res.step_diagnostics ?? []).reduce((sum, d) => sum + d.elapsed_ms, 0),
        warnings: res.warnings,
        detections: res.detections?.length ?? 0,
        cached: Boolean(res.cached),
        thumbnail,
      }),
    )
  }, [])

  /** ``live`` runs are superseded by newer edits (aborted) and are not added to run history. */
  const run = useCallback(
    async (source: 'manual' | 'live' = 'manual') => {
      if (!file) return
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setLoadingRun(true)
      setProcError(null)
      if (source === 'manual') setCopyNotice(null)
      setRunStartedAt(performance.now())
      const startedAt = performance.now()
      try {
        const pipeline = parseSteps()
        const res = await processImage(file, pipeline, accessToken, { signal: controller.signal, stepPreviews })
        if (controller.signal.aborted) return
        setResult(res)
        setResultPipeline(pipeline)
        setStageView(null)
        if (source === 'manual') {
          void recordRun(file, pipeline, res)
          setCelebrate({ key: Date.now(), ms: performance.now() - startedAt, cached: Boolean(res.cached) })
        }
      } catch (e) {
        if (controller.signal.aborted) return
        setResult(null)
        setResultPipeline(null)
        setProcError(e instanceof Error ? e.message : 'Process failed')
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null
          setLoadingRun(false)
          setRunStartedAt(null)
        }
      }
    },
    [file, parseSteps, accessToken, stepPreviews, recordRun],
  )
  const runRef = useRef(run)
  useEffect(() => {
    runRef.current = run
  }, [run])

  useEffect(() => () => abortRef.current?.abort(), [])

  // Elapsed-time readout while a run is in flight (cold starts can take a while).
  useEffect(() => {
    if (runStartedAt === null) return
    setElapsedMs(0)
    const id = window.setInterval(() => setElapsedMs(performance.now() - runStartedAt), 100)
    return () => window.clearInterval(id)
  }, [runStartedAt])

  const pipelineSignature = useMemo(() => JSON.stringify(parsedPipeline), [parsedPipeline])
  const resultSignature = useMemo(() => (resultPipeline ? JSON.stringify(resultPipeline) : null), [resultPipeline])
  const resultIsStale = resultSignature !== null && resultSignature !== pipelineSignature

  // Live preview: re-run shortly after the pipeline settles. Invalid JSON makes parsedPipeline
  // empty, so half-typed parameters never fire a request.
  // Remember what live mode already tried, so a failing pipeline is not retried in a loop.
  const liveAttemptRef = useRef<{ file: File; signature: string } | null>(null)
  useEffect(() => {
    if (!live || !file || parsedPipeline.length === 0 || pipelineSignature === resultSignature) return
    const last = liveAttemptRef.current
    if (last && last.file === file && last.signature === pipelineSignature) return
    const usesMl = parsedPipeline.some((s) => isMlOp(s.op))
    const timer = window.setTimeout(() => {
      liveAttemptRef.current = { file, signature: pipelineSignature }
      void runRef.current('live')
    }, usesMl ? 1500 : 600)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the pipeline signature on purpose
  }, [live, file, pipelineSignature, resultSignature])

  // Lessons: check every fresh result against the active lesson's goal.
  useEffect(() => {
    if (!activeLessonId || !result || !resultPipeline) return
    const lesson = exampleById(activeLessonId)?.lesson
    if (!lesson) return
    const check = lesson.check(result, resultPipeline)
    setLessonCheck(check)
    if (check.pass) setLessonProgress(markLessonDone(activeLessonId))
  }, [activeLessonId, result, resultPipeline])

  const inspectStage = useCallback(
    async (index: number | null) => {
      if (index === null) {
        setStageView(null)
        return
      }
      if (!file || !resultPipeline) return
      setLoadingRun(true)
      setRunStartedAt(performance.now())
      try {
        const res = await processImage(file, resultPipeline.slice(0, index + 1), accessToken)
        setStageView({ index, src: `data:${res.mime};base64,${res.image_base64}` })
      } catch (e) {
        setProcError(e instanceof Error ? e.message : 'Could not render that stage')
      } finally {
        setLoadingRun(false)
        setRunStartedAt(null)
      }
    },
    [file, resultPipeline, accessToken],
  )

  const toggleLive = useCallback(() => {
    setLive((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem('vrush-live-preview', next ? '1' : '0')
      } catch {
        // ignore storage errors
      }
      return next
    })
  }, [])

  const toggleStepPreviews = useCallback(() => {
    setStepPreviews((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem('vrush-step-previews', next ? '1' : '0')
      } catch {
        // ignore storage errors
      }
      return next
    })
  }, [])

  const restoreRecipe = useCallback(
    (recipe: RecipeStep[]) => {
      setSteps(recipeStepsToUi(recipe.filter((s) => opsById.has(s.op))))
      setWorkspaceTab('pipeline')
      setCopyNotice({ kind: 'ok', text: t('Pipeline restored. Press Run to reproduce it.') })
    },
    [opsById, setSteps, t],
  )

  const copyShareLink = useCallback(async () => {
    try {
      const url = buildShareUrl(
        { name: 'Shared pipeline', steps: parseSteps() },
        window.location.origin,
        mode === 'ml' ? '/lab' : '/studio',
      )
      await copyTextToClipboard(url)
      setCopyNotice({ kind: 'ok', text: t('Share link copied. Anyone signed in can open this pipeline.') })
    } catch (e) {
      setCopyNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not copy link.' })
    }
  }, [parseSteps, mode, t])

  const loadExample = useCallback(
    async (example: StudioExample, asLesson: boolean) => {
      try {
        const sample = SAMPLE_IMAGES[example.image]
        // Bundled samples are not uploads, so bypass the upload counter.
        if (file?.name !== sample.name) setFile(await loadSampleImage(example.image))
        setSteps(exampleToUiSteps(asLesson && example.lesson ? example.lesson.starter : example.steps, opsById))
        setWorkspaceTab('pipeline')
        setLessonCheck(null)
        if (asLesson) setActiveLessonId(example.id)
        else if (!example.lesson) setActiveLessonId(null)
        setCopyNotice({ kind: 'ok', text: t('Loaded “{title}”. Press Run.', { title: example.title }) })
      } catch (e) {
        setCopyNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not load example.' })
      }
    },
    [file, opsById, setSteps, t],
  )

  // Studio shortcuts. Ctrl+Enter works inside parameter boxes; undo/redo leave text fields alone.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key === 'Enter') {
        e.preventDefault()
        void runRef.current('manual')
        return
      }
      if (e.altKey && !mod && e.code === 'KeyL') {
        e.preventDefault()
        toggleLive()
        return
      }
      if (e.altKey && !mod && e.code === 'KeyS') {
        e.preventDefault()
        void copyShareLink()
        return
      }
      if (!mod || isEditableTarget(e.target)) return
      const key = e.key.toLowerCase()
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undoSteps()
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault()
        redoSteps()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleLive, copyShareLink, undoSteps, redoSteps])

  // Click-to-segment: re-run shortly after the last prompt change; waits for an in-flight run.
  useEffect(() => {
    if (loadingRun || samRunRequest === samRunDone.current) return
    const t = window.setTimeout(() => {
      samRunDone.current = samRunRequest
      // Prompt clicks are exploratory: keep them out of run history.
      void run('live')
    }, 250)
    return () => window.clearTimeout(t)
  }, [samRunRequest, loadingRun, run])

  const onMove = useCallback((key: string, dir: -1 | 1) => {
    setSteps((prev) => {
      const i = prev.findIndex((s) => s.key === key)
      if (i < 0) return prev
      const j = i + dir
      if (j < 0 || j >= prev.length) return prev
      const next = [...prev]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  }, [setSteps])

  useEffect(() => {
    if (!loadingRun || steps.length === 0) {
      setRunningIdx(null)
      return
    }
    setRunningIdx(0)
    const tick = window.setInterval(() => {
      setRunningIdx((i) => {
        if (i === null) return 0
        return (i + 1) % steps.length
      })
    }, 360)
    return () => window.clearInterval(tick)
  }, [loadingRun, steps.length])

  const copyPipelineJson = useCallback(async () => {
    setCopyNotice(null)
    try {
      await copyTextToClipboard(JSON.stringify(parseSteps(), null, 2))
      void recordCodeExport(accessToken)
      setCopyNotice({ kind: 'ok', text: 'Pipeline JSON copied to clipboard.' })
    } catch {
      setCopyNotice({ kind: 'error', text: 'Could not copy JSON. Try Download .py or use a secure URL (https).' })
    }
  }, [parseSteps, accessToken])

  const copyPythonExport = useCallback(async () => {
    setCopyNotice(null)
    try {
      const code = pipelineToPython(parseSteps())
      await copyTextToClipboard(code)
      void recordCodeExport(accessToken)
      setCopyNotice({ kind: 'ok', text: 'Python script copied to clipboard. Paste into a .py file.' })
    } catch (e) {
      setCopyNotice({
        kind: 'error',
        text: e instanceof Error ? e.message : 'Could not copy. Use Download .py below.',
      })
    }
  }, [parseSteps, accessToken])

  const downloadPythonFile = useCallback(() => {
    setCopyNotice(null)
    try {
      const code = pipelineToPython(parseSteps())
      const blob = new Blob([code], { type: 'text/x-python;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'v-rush-pipeline.py'
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      void recordCodeExport(accessToken)
      setCopyNotice({ kind: 'ok', text: 'Saved v-rush-pipeline.py' })
    } catch (e) {
      setCopyNotice({
        kind: 'error',
        text: e instanceof Error ? e.message : 'Download failed.',
      })
    }
  }, [parseSteps, accessToken])

  const downloadRunManifest = useCallback(async () => {
    if (!file || !result) return
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
      const inputSha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
      const manifest = {
        schema: 'vrush-run-v1',
        created_at: new Date().toISOString(),
        input: {
          name: file.name,
          size: file.size,
          type: file.type,
          sha256: inputSha256,
        },
        recipe: parseSteps(),
        output: {
          width: result.width,
          height: result.height,
          mime: result.mime,
          last_output_kind: result.last_output_kind,
        },
        warnings: result.warnings,
        statistics: {
          before: result.before_stats ?? null,
          after: result.after_stats ?? null,
        },
        capabilities: {
          yolo26: steps.some((step) => step.op === 'yolo26_detect'),
          mobile_sam: steps.some((step) => step.op === 'mobile_sam'),
        },
        generated_python: {
          available: true,
          limitations: 'Model-backed steps require their Python packages and model weights separately.',
        },
      }
      const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${file.name.replace(/\.[^/.]+$/, '') || 'run'}.vrush-manifest.json`
      link.rel = 'noopener'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      setCopyNotice({ kind: 'ok', text: 'Downloaded a reproducible run manifest with the input SHA-256.' })
    } catch (error) {
      setCopyNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Manifest export failed.' })
    }
  }, [file, parseSteps, result, steps])

  const addCropFromDetection = useCallback(
    (d: DetectionItem) => {
      const crop = opsById.get('crop_fraction')
      if (!crop || !result) return
      const fr = bboxToCropFraction(d.bbox, result.width, result.height)
      setSteps((prev) => [
        ...prev,
        {
          key: newKey(),
          op: 'crop_fraction',
          paramsJson: JSON.stringify({ ...crop.default_params, ...fr }, null, 2),
        },
      ])
      setWorkspaceTab('pipeline')
    },
    [opsById, result, setSteps],
  )

  /** Prompt MobileSAM with a detection box (adds the SAM step if the stack has none) and re-run. */
  const segmentDetection = useCallback(
    (d: DetectionItem) => {
      if (!result || result.width < 1 || result.height < 1) return
      const box = {
        prompt_type: 'box' as const,
        box_x1_frac: clamp01(d.bbox[0] / result.width),
        box_y1_frac: clamp01(d.bbox[1] / result.height),
        box_x2_frac: clamp01(d.bbox[2] / result.width),
        box_y2_frac: clamp01(d.bbox[3] / result.height),
      }
      setSteps((prev) => {
        const i = prev.findIndex((s) => s.op === 'mobile_sam')
        if (i >= 0) {
          const json = emitSamParamsJson({ ...parseSamParamsJson(prev[i].paramsJson), ...box })
          return prev.map((s, j) => (j === i ? { ...s, paramsJson: json } : s))
        }
        const sam = opsById.get('mobile_sam')
        const base = parseSamParamsJson(JSON.stringify(sam?.default_params ?? {}))
        return [...prev, { key: newKey(), op: 'mobile_sam', paramsJson: emitSamParamsJson({ ...base, ...box }) }]
      })
      setSamRunRequest((n) => n + 1)
    },
    [result, opsById, setSteps],
  )

  const onApplyRefinedImage = useCallback(
    (f: File) => {
      assignStudioFile(f)
      setCopyNotice({ kind: 'ok', text: 'Refined image is now the source. Run the pipeline again if needed.' })
    },
    [assignStudioFile],
  )

  const onRefinedAfterDataUrlChange = useCallback((url: string | null) => {
    setRefinedAfterDataUrl(url)
  }, [])

  const downloadPipelineOutputImage = useCallback(async () => {
    try {
      if (refinedAfterDataUrl) {
        const f = await dataUrlToVrushDownloadFile(refinedAfterDataUrl, file)
        const url = URL.createObjectURL(f)
        const a = document.createElement('a')
        a.href = url
        a.download = f.name
        a.rel = 'noopener'
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
        return
      }
      if (!result || !afterSrc) return
      const a = document.createElement('a')
      a.href = afterSrc
      a.download = downloadNameForProcessedOutput(file, result.mime)
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    } catch (e) {
      setCopyNotice({
        kind: 'error',
        text: e instanceof Error ? e.message : 'Download failed.',
      })
    }
  }, [result, refinedAfterDataUrl, afterSrc, file])

  const detections = result?.detections ?? []
  const compareCurrent = useMemo(
    () => (result && afterSrc && resultPipeline ? { steps: resultPipeline, imageSrc: afterSrc, result } : null),
    [result, afterSrc, resultPipeline],
  )

  return (
    <>
      <nav className="studio-mode" aria-label={t('Studio mode')}>
        <NavLink
          to="/studio"
          end
          className={({ isActive }) => `studio-mode__tab${isActive ? ' studio-mode__tab--on' : ''}`}
        >
          <span className="studio-mode__title">{t('Local · Classical CV')}</span>
          <span className="studio-mode__sub">{t('OpenCV: filtering, edges, morphology, K-Means, Watershed, GrabCut…')}</span>
        </NavLink>
        <NavLink
          to="/lab"
          end
          className={({ isActive }) => `studio-mode__tab${isActive ? ' studio-mode__tab--on' : ''}`}
        >
          <span className="studio-mode__title">{t('Deep · Learning Lab')}</span>
          <span className="studio-mode__sub">YOLOv26 detection · MobileSAM segmentation · ONNX Runtime</span>
        </NavLink>
      </nav>

      <FlyToStack ref={flyRef} />

      <MotionToast show={Boolean(opsError)} kind="error">
        {opsError}
      </MotionToast>

      <div className="app__grid">
        <aside className="app__col app__col--side app__col--source">
          <section className="dock-panel" data-tour="source">
            <h2 className="dock-panel__title">
              <span className="dock-panel__dot dock-panel__dot--cyan" />
              {t('Source')}
              {file && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm dock-panel__title-action"
                  onClick={() => assignStudioFile(null)}
                  disabled={loadingRun}
                  title="Clear the current source image"
                >
                  {t('Clear source')}
                </button>
              )}
            </h2>
            <p className="panel-hint panel-hint--tight">
              Upload a single image or a whole folder — then click any tile below to load it.{' '}
              <strong>Manual Brush</strong> in the preview cuts out an area by hand.
            </p>
            <ExamplesPanel
              mode={mode}
              busy={loadingRun}
              activeLessonId={activeLessonId}
              lessonCheck={lessonCheck}
              progress={lessonProgress}
              onLoad={(example, asLesson) => void loadExample(example, asLesson)}
              onExitLesson={() => {
                setActiveLessonId(null)
                setLessonCheck(null)
              }}
            />
            <FileDrop onFile={assignStudioFile} disabled={loadingRun} />
            <DatasetTray
              mode="studio"
              onPick={assignStudioFile}
              activeFile={file}
              disabled={loadingRun}
            />
            <BatchRunner
              pipeline={parsedPipeline}
              accessToken={accessToken}
              disabled={loadingRun || parsedPipeline.length === 0}
            />
            <VideoRunner
              pipeline={parsedPipeline}
              accessToken={accessToken}
              disabled={loadingRun || parsedPipeline.length === 0}
            />
          </section>
        </aside>

        <main className="app__col app__col--main">
          <section
            className={`dock-panel dock-panel--main${loadingRun ? ' dock-panel--scanning' : ''}${celebrate ? ' dock-panel--done' : ''}`}
          >
            {celebrate && (
              <div className="run-done" key={celebrate.key} role="status">
                <span className="run-done__check" aria-hidden>
                  ✓
                </span>
                {t('Done in {s} s', { s: (celebrate.ms / 1000).toFixed(2) })}
                {celebrate.cached && <span className="run-done__cached">{t('cached')}</span>}
              </div>
            )}
            <div className="pipeline-page__head">
              <h2 className="dock-panel__title">
                <span className="dock-panel__dot dock-panel__dot--violet" />
                {t('Preview')}
              </h2>
              <div className="pipeline-page__meta">
                <span className="chip">{t('{n} steps', { n: steps.length })}</span>
                {stageView && <span className="chip chip--accent">{t('Showing step {n}', { n: stageView.index + 1 })}</span>}
                {result?.cached && !loadingRun && <span className="chip" title={t('Served from the server result cache')}>{t('cached')}</span>}
                {loadingRun && (
                  <span className="chip chip--accent pipeline-page__running" role="status">
                    <span className="pipeline-page__running-dot" aria-hidden />
                    {t('Running pipeline…')} {(elapsedMs / 1000).toFixed(1)} s
                    {elapsedMs > 8000 && ` · ${t('server may be cold-starting')}`}
                  </span>
                )}
              </div>
            </div>
            <BeforeAfter
              beforeUrl={beforeUrl}
              afterSrc={stageView?.src ?? afterSrc}
              lastKind={result?.last_output_kind ?? null}
              samStep={
                samStepHandle
                  ? {
                      stepIndex: samStepHandle.stepIndex,
                      paramsJson: samStepHandle.paramsJson,
                      onChangeParamsJson: onChangeSamParams,
                    }
                  : null
              }
              samMaskPngBase64={result?.sam_mask_png_base64 ?? null}
              samSubjectPngBase64={result?.sam_subject_png_base64 ?? null}
              samOutputMode={samOutputMode}
              resultWidth={result?.width ?? null}
              resultHeight={result?.height ?? null}
              sourceFile={file}
              onApplyRefinedImage={onApplyRefinedImage}
              onRefinedAfterDataUrlChange={onRefinedAfterDataUrlChange}
            />

            <MotionToast show={Boolean(procError)} kind="error">
              <span>{procError}</span>{' '}
              {file && (
                <button type="button" className="btn btn--ghost btn--sm" disabled={loadingRun} onClick={() => void run('manual')}>
                  {t('Retry')}
                </button>
              )}
            </MotionToast>
            <MotionToast
              show={Boolean(result && result.warnings.length > 0)}
              kind="warn"
            >
              <strong>Warnings</strong>
              <ul>
                {result?.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </MotionToast>
            <MotionToast
              show={Boolean(copyNotice)}
              kind={copyNotice?.kind === 'ok' ? 'ok' : 'error'}
              role="status"
            >
              {copyNotice?.text}
            </MotionToast>

            <div className="toolbar toolbar--primary">
              <button
                type="button"
                data-tour="run"
                className={`btn btn--primary${loadingRun ? ' btn--loading' : ''}`}
                disabled={!file || loadingRun}
                onClick={() => void run()}
              >
                {loadingRun ? t('Running…') : t('Run pipeline')}
              </button>
              <button type="button" className="btn" disabled={steps.length === 0} onClick={() => setSteps([])}>
                {t('Clear')}
              </button>
              <button type="button" className="btn btn--ghost btn--icon" disabled={!canUndo} onClick={undoSteps} title={t('Undo (Ctrl+Z)')}>
                <Undo2 size={16} aria-hidden />
                <span className="visually-hidden">{t('Undo')}</span>
              </button>
              <button type="button" className="btn btn--ghost btn--icon" disabled={!canRedo} onClick={redoSteps} title={t('Redo (Ctrl+Shift+Z)')}>
                <Redo2 size={16} aria-hidden />
                <span className="visually-hidden">{t('Redo')}</span>
              </button>
              <label className="switch" title={t('Re-run automatically after edits (Alt+L)')}>
                <input type="checkbox" checked={live} onChange={toggleLive} />
                <span>{t('Live')}</span>
              </label>
              <label className="switch" title={t('Return a thumbnail of every step')}>
                <input type="checkbox" checked={stepPreviews} onChange={toggleStepPreviews} />
                <span>{t('Step previews')}</span>
              </label>
              {(result || refinedAfterDataUrl) && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={!afterSrc && !refinedAfterDataUrl}
                  onClick={() => void downloadPipelineOutputImage()}
                >
                  {t('Download image')}
                </button>
              )}
              <details className="export-menu">
                <summary className="export-menu__summary btn btn--ghost">{t('Export pipeline')}</summary>
                <div className="export-menu__panel">
                  <button
                    type="button"
                    className="export-menu__item"
                    disabled={steps.length === 0}
                    onClick={() => void copyShareLink()}
                  >
                    <Link2 size={14} aria-hidden /> {t('Copy share link')}
                  </button>
                  <button
                    type="button"
                    className="export-menu__item"
                    disabled={steps.length === 0}
                    onClick={() => void copyPipelineJson()}
                  >
                    {t('Copy JSON')}
                  </button>
                  <button
                    type="button"
                    className="export-menu__item"
                    disabled={steps.length === 0}
                    onClick={() => void copyPythonExport()}
                    title="OpenCV + NumPy; YOLO steps need ultralytics manually."
                  >
                    {t('Copy Python')}
                  </button>
                  <button type="button" className="export-menu__item" disabled={steps.length === 0} onClick={downloadPythonFile}>
                    {t('Download .py')}
                  </button>
                  <button
                    type="button"
                    className="export-menu__item"
                    disabled={!result || !file}
                    onClick={() => void downloadRunManifest()}
                  >
                    {t('Download run manifest')}
                  </button>
                </div>
              </details>
            </div>

            {result?.step_diagnostics && result.step_diagnostics.length > 0 && (
              <details className="step-diagnostics">
                <summary>
                  {t('Step diagnostics')}
                  <span>
                    {result.step_diagnostics.reduce((total, step) => total + step.elapsed_ms, 0).toFixed(1)} ms total
                  </span>
                </summary>
                <ol>
                  {result.step_diagnostics.map((diagnostic) => (
                    <li key={`${diagnostic.index}-${diagnostic.op}`}>
                      <span className="step-diagnostics__index">{diagnostic.index + 1}</span>
                      <strong>{opsById.get(diagnostic.op)?.label ?? diagnostic.op}</strong>
                      <code>{diagnostic.input_shape.slice(0, 2).join('×')} → {diagnostic.output_shape.slice(0, 2).join('×')}</code>
                      <span>{diagnostic.elapsed_ms.toFixed(2)} ms</span>
                    </li>
                  ))}
                </ol>
              </details>
            )}

            {result?.step_diagnostics && (
              <StageStrip
                beforeUrl={beforeUrl}
                diagnostics={result.step_diagnostics}
                opsById={opsById}
                stale={resultIsStale}
                inspecting={stageView?.index ?? null}
                busy={loadingRun}
                onInspect={(index) => void inspectStage(index)}
              />
            )}

            <div className="tool-panels" data-tour="tools">
              <ComparePanel
                current={compareCurrent}
                onRestore={restoreRecipe}
              />
              <SweepPanel
                file={file}
                steps={steps}
                opsById={opsById}
                accessToken={accessToken}
                disabled={loadingRun}
                onApply={(key, json) => {
                  setSteps((prev) => prev.map((s) => (s.key === key ? { ...s, paramsJson: json } : s)))
                  setCopyNotice({ kind: 'ok', text: t('Value applied. Run to see it full size.') })
                }}
              />
              <RunHistoryPanel
                entries={history}
                onRestore={restoreRecipe}
                onRemove={(id) => setHistory(removeRunHistory(id))}
                onClear={() => {
                  clearRunHistory()
                  setHistory([])
                }}
              />
            </div>

            {detections.length > 0 && (
              <div className="detections-panel">
                <h3 className="detections-panel__title">{t('Detections (last run)')}</h3>
                <p className="detections-panel__hint">
                  Boxes are in pixel coordinates for the image returned above (after your pipeline).{' '}
                  <Link to="/reference">Reference</Link> lists COCO class names.
                </p>
                <ul className="detections-panel__list">
                  {detections.map((d, i) => (
                    <li key={`${d.label}-${i}-${d.bbox.join(',')}`} className="detections-panel__row">
                      <span className="detections-panel__label">
                        {d.label}{' '}
                        <span className="detections-panel__conf">{(d.confidence * 100).toFixed(1)}%</span>
                      </span>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => addCropFromDetection(d)}
                        title="Append a crop_fraction step using this box"
                      >
                        Use bbox for crop
                      </button>
                      {mode === 'ml' && opsById.has('mobile_sam') && d.label !== 'sam-mask' && (
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          disabled={loadingRun}
                          onClick={() => segmentDetection(d)}
                          title="Use this box as the MobileSAM prompt and run"
                        >
                          Segment
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <details
              className="hist-panel-wrap"
              open={histogramOpen}
              onToggle={(e) => {
                const isOpen = (e.currentTarget as HTMLDetailsElement).open
                setHistogramOpen(isOpen)
                try {
                  window.localStorage.setItem('vrush-hist-open', isOpen ? '1' : '0')
                } catch {
                  // ignore storage errors
                }
              }}
            >
              <summary className="hist-panel-wrap__summary">{t('Histogram & pixel stats (optional)')}</summary>
              <HistogramPanel
                before={result?.before_stats ?? clientBeforeStats}
                after={result?.after_stats ?? null}
                afterEmptyHint={
                  file
                    ? 'Run the pipeline to compare the processed distribution here.'
                    : 'Upload an image, add steps, and run the pipeline to see the after-histogram.'
                }
              />
            </details>
          </section>
        </main>

        <aside className="app__col app__col--side app__col--pipeline">
          <section className="dock-panel dock-panel--workspace" data-tour="ops">
            <div className="workspace-tabs" aria-label="Pipeline workspace">
              <button
                type="button"
                className={`workspace-tabs__btn${workspaceTab === 'ops' ? ' workspace-tabs__btn--on' : ''}`}
                aria-pressed={workspaceTab === 'ops'}
                onClick={() => setWorkspaceTab('ops')}
              >
                {t('Add ops')}
              </button>
              <button
                type="button"
                className={`workspace-tabs__btn${workspaceTab === 'pipeline' ? ' workspace-tabs__btn--on' : ''}${
                  flashKey && workspaceTab !== 'pipeline' ? ' workspace-tabs__btn--pulse' : ''
                }`}
                aria-pressed={workspaceTab === 'pipeline'}
                onClick={() => setWorkspaceTab('pipeline')}
              >
                {t('Pipeline')}
                <span
                  className={`workspace-tabs__count${steps.length > 0 ? ' workspace-tabs__count--on' : ''}`}
                  aria-label={`${steps.length} step${steps.length === 1 ? '' : 's'}`}
                >
                  {steps.length}
                </span>
              </button>
            </div>
            {workspaceTab === 'ops' && ops.length > 0 && (
              <OpPalette ops={visibleOps} onAdd={addOp} disabled={loadingRun || !file} embedded />
            )}
            {workspaceTab === 'ops' && ops.length === 0 && <p className="panel-hint">{t('Loading operations…')}</p>}
            {workspaceTab === 'pipeline' && (
              <>
                {mode === 'ml' && (
                  <p className="panel-hint panel-hint--tight">
                    <strong>Deep mode:</strong> YOLOv26 and MobileSAM run on the image <em>after</em> any preprocessing
                    you stack above them. Switch to{' '}
                    <Link to="/studio">Local</Link> for filtering, edges, morphology, and K-Means / Watershed / GrabCut.
                    {' '}
                    With MobileSAM, click the object in <strong>Before</strong> and the mask updates on its own;
                    draw a loop on <strong>After</strong> to refine it.
                  </p>
                )}
                {hasYoloStep && (
                  <p className="panel-hint panel-hint--tight">
                    <strong>YOLO</strong> runs on the image <em>after</em> the steps above it. Put preprocessing first to detect on
                    the processed image.
                  </p>
                )}
                <div className="toolbar">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => {
                      setMathOpen((prev) => {
                        const next = !prev
                        try {
                          window.localStorage.setItem('vrush-math-open', next ? '1' : '0')
                        } catch {
                          // ignore storage errors
                        }
                        return next
                      })
                    }}
                  >
                    {mathOpen ? t('Hide math') : t('Show math')}
                  </button>
                </div>
                <RecipePanel
                  steps={steps}
                  ops={ops}
                  disabled={loadingRun}
                  onLoad={(next) => {
                    setSteps(next)
                    setFlashKey(next.at(-1)?.key ?? null)
                  }}
                  onNotice={(kind, text) => setCopyNotice({ kind, text })}
                />
                <PipelineStack
                  steps={steps}
                  opsById={opsById}
                  showMath={mathOpen}
                  flashKey={flashKey}
                  runningIdx={runningIdx}
                  onChangeParams={(key, json) =>
                    setSteps((prev) => prev.map((s) => (s.key === key ? { ...s, paramsJson: json } : s)), { tag: `params:${key}` })
                  }
                  onRemove={(key) => setSteps((prev) => prev.filter((s) => s.key !== key))}
                  onMove={onMove}
                  onReorder={(next) => setSteps(next, { tag: 'reorder' })}
                />
                <button
                  type="button"
                  className="workspace-tabs__add-more"
                  onClick={() => setWorkspaceTab('ops')}
                >
                  {t('+ Add another op')}
                </button>
              </>
            )}
          </section>
        </aside>
      </div>
      {mode === 'classical' && <StudioTour />}
      {/* Nested /studio | /lab match only — keeps parent mounted for shared state */}
      <Outlet />
    </>
  )
}
