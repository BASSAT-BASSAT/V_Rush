import { useCallback, useRef, useState } from 'react'

type Props = {
  disabled: boolean
  extracting: boolean
  progress: string
  sampleFps: number
  maxFrames: number
  onSampleFpsChange: (fps: number) => void
  onMaxFramesChange: (frames: number) => void
  onFile: (file: File) => void
}

export function AnnotateVideoUpload({
  disabled,
  extracting,
  progress,
  sampleFps,
  maxFrames,
  onSampleFpsChange,
  onMaxFramesChange,
  onFile,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  // Images open at once; a video waits here until its sampling is confirmed.
  const [pendingVideo, setPendingVideo] = useState<File | null>(null)

  const acceptFile = useCallback(
    (file: File | undefined) => {
      if (!file || disabled || extracting) return
      const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(file.name)
      const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi)$/i.test(file.name)
      if (isVideo) setPendingVideo(file)
      else if (isImage) {
        setPendingVideo(null)
        onFile(file)
      }
    },
    [disabled, extracting, onFile],
  )

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragOver(false)
      acceptFile(e.dataTransfer.files[0])
    },
    [acceptFile],
  )

  return (
    <div className="annotate-upload">
      {pendingVideo && !extracting && (
        <div className="annotate-upload__step annotate-upload__step--sampling">
          <strong>Sample frames from {pendingVideo.name}</strong>
          <div className="annotate__row annotate__row--sampling">
            <label className="annotate__field">
              <span className="annotate__label">Frames per second</span>
              <input
                type="number"
                min={0.25}
                max={30}
                step={0.25}
                value={sampleFps}
                onChange={(e) => onSampleFpsChange(Number(e.target.value))}
              />
            </label>
            <label className="annotate__field">
              <span className="annotate__label">Max frames</span>
              <input
                type="number"
                min={1}
                max={500}
                value={maxFrames}
                onChange={(e) => onMaxFramesChange(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="annotate-upload__sampling-actions">
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => {
                onFile(pendingVideo)
                setPendingVideo(null)
              }}
            >
              Extract frames
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setPendingVideo(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="annotate-upload__step">
        <div
          className={`annotate-upload__dropzone${
            dragOver ? ' annotate-upload__dropzone--over' : ''
          }${extracting ? ' annotate-upload__dropzone--busy' : ''}`}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              inputRef.current?.click()
            }
          }}
          onClick={() => {
            inputRef.current?.click()
          }}
          onDragEnter={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={(e) => {
            e.preventDefault()
            if (e.currentTarget === e.target) setDragOver(false)
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
          aria-disabled={disabled || extracting}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/*,video/*,.png,.jpg,.jpeg,.webp,.bmp,.mp4,.mov,.webm,.mkv,.avi"
            className="annotate-upload__input"
            disabled={disabled || extracting}
            onChange={(e) => {
              acceptFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <div className="annotate-upload__icon" aria-hidden>
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 16V4m0 0l-4 4m4-4l4 4M4 17v1a2 2 0 002 2h12a2 2 0 002-2v-1"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          {extracting ? (
            <>
              <p className="annotate-upload__title">Extracting frames…</p>
              <p className="annotate-upload__sub">{progress || 'Please wait'}</p>
              <div className="annotate-upload__progress" aria-hidden>
                <span className="annotate-upload__progress-bar" />
              </div>
            </>
          ) : (
            <>
              <p className="annotate-upload__title">Drop an image or video here</p>
              <p className="annotate-upload__sub">
                PNG, JPEG, WebP open at once · MP4, MOV, WebM ask how many frames to sample
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
