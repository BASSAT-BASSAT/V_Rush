import { useEffect, useRef, useState } from 'react'
import { Clapperboard, Download, Square } from 'lucide-react'
import { zipSync } from 'fflate'
import { processImage } from '../api/cv'
import { useI18n } from '../i18n/context'
import { extractVideoFrames } from '../lib/videoFrames'

interface VideoRunnerProps {
  pipeline: Array<{ op: string; params: Record<string, unknown> }>
  accessToken: string | null
  disabled?: boolean
}

interface ProcessedFrame {
  index: number
  bytes: Uint8Array
  mime: string
  url: string
}

const MAX_VIDEO_FRAMES = 90

function b64ToBytes(value: string): Uint8Array {
  const bin = atob(value)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function pickRecorderMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null
  const options = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
  return options.find((m) => MediaRecorder.isTypeSupported(m)) ?? null
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/** Draw frames onto a canvas at ``fps`` and record them — encoding stays in the browser. */
async function encodeVideo(frames: ProcessedFrame[], fps: number, mime: string): Promise<Blob> {
  const first = new Image()
  first.src = frames[0].url
  await first.decode()
  const canvas = document.createElement('canvas')
  canvas.width = first.naturalWidth - (first.naturalWidth % 2)
  canvas.height = first.naturalHeight - (first.naturalHeight % 2)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  const stream = canvas.captureStream(0)
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data)
  const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
  recorder.start()
  const frameMs = 1000 / fps
  for (const frame of frames) {
    const img = new Image()
    img.src = frame.url
    await img.decode()
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    track.requestFrame()
    await new Promise((r) => setTimeout(r, frameMs))
  }
  recorder.stop()
  await stopped
  return new Blob(chunks, { type: mime.split(';')[0] })
}

/** Apply the current pipeline to sampled video frames, then export a clip or a frame ZIP. */
export function VideoRunner({ pipeline, accessToken, disabled }: VideoRunnerProps) {
  const { t } = useI18n()
  const [video, setVideo] = useState<File | null>(null)
  const [fps, setFps] = useState(4)
  const [maxFrames, setMaxFrames] = useState(24)
  const [phase, setPhase] = useState<'idle' | 'sampling' | 'processing' | 'encoding' | 'done'>('idle')
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [frames, setFrames] = useState<ProcessedFrame[]>([])
  const [error, setError] = useState<string | null>(null)
  const cancelRef = useRef(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const recorderMime = pickRecorderMime()

  useEffect(() => () => frames.forEach((f) => URL.revokeObjectURL(f.url)), [frames])

  const busy = phase === 'sampling' || phase === 'processing' || phase === 'encoding'

  const run = async () => {
    if (!video || pipeline.length === 0) return
    cancelRef.current = false
    setError(null)
    setFrames([])
    setPhase('sampling')
    try {
      const sampled = await extractVideoFrames(video, {
        sampleFps: fps,
        maxFrames,
        onProgress: (done, total) => setProgress({ done, total }),
      })
      setPhase('processing')
      setProgress({ done: 0, total: sampled.frames.length })
      const out: ProcessedFrame[] = new Array(sampled.frames.length)
      let cursor = 0
      let finished = 0
      const work = async () => {
        while (!cancelRef.current) {
          const i = cursor++
          if (i >= sampled.frames.length) return
          const f = sampled.frames[i]
          const file = new File([f.blob], `frame_${String(i).padStart(5, '0')}.jpg`, { type: 'image/jpeg' })
          const res = await processImage(file, pipeline, accessToken)
          const bytes = b64ToBytes(res.image_base64)
          out[i] = { index: i, bytes, mime: res.mime, url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: res.mime })) }
          finished++
          setProgress({ done: finished, total: sampled.frames.length })
        }
      }
      try {
        await Promise.all([work(), work()])
      } finally {
        sampled.frames.forEach((f) => URL.revokeObjectURL(f.objectUrl))
      }
      const ready = out.filter(Boolean)
      setFrames(ready)
      setPhase(cancelRef.current ? 'idle' : 'done')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Video processing failed')
      setPhase('idle')
    }
  }

  const downloadClip = async () => {
    if (!recorderMime || frames.length === 0) return
    setPhase('encoding')
    try {
      const blob = await encodeVideo(frames, fps, recorderMime)
      const ext = recorderMime.startsWith('video/mp4') ? 'mp4' : 'webm'
      save(blob, `${(video?.name ?? 'clip').replace(/\.[^/.]+$/, '')}-vrush.${ext}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Encoding failed')
    } finally {
      setPhase('done')
    }
  }

  const downloadZip = () => {
    const files: Record<string, Uint8Array> = {}
    for (const f of frames) {
      const ext = f.mime === 'image/jpeg' ? 'jpg' : f.mime === 'image/webp' ? 'webp' : 'png'
      files[`frames/frame_${String(f.index).padStart(5, '0')}.${ext}`] = f.bytes
    }
    files['pipeline.json'] = new TextEncoder().encode(JSON.stringify({ sample_fps: fps, pipeline }, null, 2))
    save(new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), 'vrush-video-frames.zip')
  }

  return (
    <details className="tool-panel">
      <summary className="tool-panel__summary">
        <Clapperboard size={16} aria-hidden /> {t('Run on video')}
      </summary>
      <div className="tool-panel__body">
        <p className="panel-hint panel-hint--tight">
          {t('Frames are sampled in your browser; each one runs through the pipeline. Up to {n} frames.', { n: MAX_VIDEO_FRAMES })}
        </p>
        <div className="toolbar">
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => inputRef.current?.click()}>
            {video ? t('Change video') : t('Choose video')}
          </button>
          {video && <span className="chip" title={video.name}>{video.name}</span>}
          <input
            ref={inputRef}
            hidden
            type="file"
            accept="video/*"
            onChange={(e) => {
              setVideo(e.target.files?.[0] ?? null)
              setFrames([])
              setPhase('idle')
              e.currentTarget.value = ''
            }}
          />
        </div>
        <div className="form-grid">
          <label>
            <span>{t('Sample fps')}</span>
            <input type="number" min={0.5} max={15} step={0.5} value={fps} disabled={busy} onChange={(e) => setFps(Math.max(0.5, Math.min(15, Number(e.target.value))))} />
          </label>
          <label>
            <span>{t('Max frames')}</span>
            <input type="number" min={1} max={MAX_VIDEO_FRAMES} value={maxFrames} disabled={busy} onChange={(e) => setMaxFrames(Math.max(1, Math.min(MAX_VIDEO_FRAMES, Number(e.target.value))))} />
          </label>
        </div>
        <div className="toolbar">
          <button type="button" className="btn btn--primary btn--sm" disabled={disabled || busy || !video || pipeline.length === 0} onClick={() => void run()}>
            {t('Process video')}
          </button>
          {busy && phase !== 'encoding' && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => (cancelRef.current = true)}>
              <Square size={14} aria-hidden /> {t('Stop')}
            </button>
          )}
        </div>
        {busy && (
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total || 1} aria-valuenow={progress.done} aria-label={t(phase === 'sampling' ? 'Sampling frames' : phase === 'encoding' ? 'Encoding' : 'Processing frames')}>
            <span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
            <em>
              {t(phase === 'sampling' ? 'Sampling frames' : phase === 'encoding' ? 'Encoding' : 'Processing frames')} {phase !== 'encoding' && `${progress.done}/${progress.total}`}
            </em>
          </div>
        )}
        {error && <p className="panel-hint panel-hint--error" role="alert">{error}</p>}
        {frames.length > 0 && (
          <>
            <ul className="video-frames">
              {frames.slice(0, 12).map((f) => (
                <li key={f.index}><img src={f.url} alt={`${t('Frame')} ${f.index + 1}`} /></li>
              ))}
            </ul>
            <div className="toolbar">
              {recorderMime && (
                <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void downloadClip()}>
                  <Download size={14} aria-hidden /> {recorderMime.startsWith('video/mp4') ? t('Download MP4') : t('Download WebM')}
                </button>
              )}
              <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={downloadZip}>
                <Download size={14} aria-hidden /> {t('Frames ZIP')}
              </button>
            </div>
          </>
        )}
      </div>
    </details>
  )
}
