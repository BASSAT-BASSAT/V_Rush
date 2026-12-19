import type {
  KaggleCreds,
  KaggleFileListResponse,
  KaggleImageResponse,
  KaggleSearchResponse,
  MatchOptions,
  MatchResponse,
  MatcherCapabilities,
  OpInfo,
  ProcessResponse,
} from '../types/cv'

const base = () => (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''

function authHeaders(accessToken?: string | null): HeadersInit {
  if (!accessToken) return {}
  return { Authorization: `Bearer ${accessToken}` }
}

async function readApiError(res: Response, fallback: string): Promise<string> {
  const text = await res.text()
  if (!text) return `${fallback} (${res.status} ${res.statusText})`
  try {
    const j = JSON.parse(text) as { detail?: unknown }
    const d = j.detail
    if (typeof d === 'string') return `${fallback}: ${d}`
    if (d != null) return `${fallback}: ${JSON.stringify(d)}`
  } catch {
    /* not JSON */
  }
  const clip = text.length > 280 ? `${text.slice(0, 280)}…` : text
  return `${fallback} (${res.status}): ${clip}`
}

export async function fetchOps(accessToken?: string | null): Promise<OpInfo[]> {
  const url = `${base()}/api/ops`
  const res = await fetch(url, { headers: authHeaders(accessToken) })
  if (!res.ok) throw new Error(await readApiError(res, 'Failed to load ops'))
  const data = await res.json()
  return data.ops as OpInfo[]
}

export interface ProcessOptions {
  /** Cancel the request (e.g. a newer live-preview run supersedes it). */
  signal?: AbortSignal
  /** Ask the server for a small JPEG of every intermediate step. */
  stepPreviews?: boolean
}

export async function processImage(
  file: File,
  pipeline: unknown[],
  accessToken?: string | null,
  options: ProcessOptions = {},
): Promise<ProcessResponse> {
  const form = new FormData()
  form.append('file', file)
  form.append('pipeline', JSON.stringify(pipeline))
  if (options.stepPreviews) form.append('step_previews', 'true')
  const res = await fetch(`${base()}/api/process`, {
    method: 'POST',
    headers: authHeaders(accessToken),
    body: form,
    signal: options.signal,
  })
  if (!res.ok) {
    // Try to extract FastAPI's ``{ "detail": ... }`` JSON first; fall back to raw text
    // (proxies like Vercel emit plain "Bad Gateway" / "Gateway Timeout" for 5xx).
    let detail: string | null = null
    try {
      const j = (await res.clone().json()) as { detail?: unknown }
      if (typeof j?.detail === 'string') detail = j.detail
      else if (j?.detail != null) detail = JSON.stringify(j.detail)
    } catch {
      const txt = (await res.text().catch(() => '')).trim()
      if (txt) detail = txt.length > 280 ? `${txt.slice(0, 280)}…` : txt
    }

    // Tack on an actionable hint for the common 5xx shapes so users don't
    // stare at a bare "Bad Gateway".
    let hint = ''
    const usesMl = pipeline.some(
      (s) => typeof s === 'object' && s !== null && (
        (s as { op?: string }).op === 'mobile_sam' ||
        (s as { op?: string }).op === 'yolo26_detect'
      ),
    )
    if (res.status === 502 || res.status === 504) {
      hint = usesMl
        ? ' — the ML function may be cold-starting or out of memory. Wait a few seconds and try again, or run on a smaller image.'
        : ' — the backend is temporarily unreachable. Try again in a few seconds.'
    } else if (res.status === 503) {
      hint = ' — a model is not available on this server (e.g. MobileSAM ONNX weights not committed yet).'
    } else if (res.status === 429) {
      const retry = res.headers.get('Retry-After')
      hint = retry ? ` — wait ${retry} s before running again.` : ' — slow down and try again shortly.'
    } else if (res.status === 413) {
      hint = ' — the image is too large for the server (see MAX_IMAGE_BYTES).'
    }

    const base = detail || res.statusText || `HTTP ${res.status}`
    throw new Error(`${base}${hint}`)
  }
  return res.json() as Promise<ProcessResponse>
}

// =========================
// MATCHER ( /api/match )
// =========================

export async function matchImages(
  imageA: File,
  imageB: File,
  options: MatchOptions,
  accessToken?: string | null,
): Promise<MatchResponse> {
  const form = new FormData()
  form.append('image_a', imageA)
  form.append('image_b', imageB)
  form.append('options', JSON.stringify(options))
  const res = await fetch(`${base()}/api/match`, {
    method: 'POST',
    headers: authHeaders(accessToken),
    body: form,
  })
  if (!res.ok) throw new Error(await readApiError(res, 'Failed to match images'))
  return res.json() as Promise<MatchResponse>
}

export async function fetchMatcherCapabilities(
  accessToken?: string | null,
): Promise<MatcherCapabilities> {
  const res = await fetch(`${base()}/api/match/algos`, { headers: authHeaders(accessToken) })
  if (!res.ok) throw new Error(await readApiError(res, 'Failed to load matcher capabilities'))
  return res.json() as Promise<MatcherCapabilities>
}

// =========================
// KAGGLE ( /api/kaggle/* )
// =========================

function kaggleHeaders(creds: KaggleCreds, accessToken?: string | null): HeadersInit {
  const h: Record<string, string> = {
    'X-Kaggle-Username': creds.username,
    'X-Kaggle-Key': creds.key,
  }
  if (accessToken) h.Authorization = `Bearer ${accessToken}`
  return h
}

export async function listKaggleFiles(
  slug: string,
  creds: KaggleCreds,
  accessToken?: string | null,
): Promise<KaggleFileListResponse> {
  const [owner, name] = slug.split('/')
  if (!owner || !name) {
    throw new Error('Dataset slug must look like "owner/dataset-name".')
  }
  const url = `${base()}/api/kaggle/datasets/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/files`
  const res = await fetch(url, { headers: kaggleHeaders(creds, accessToken) })
  if (!res.ok) throw new Error(await readApiError(res, 'Failed to list Kaggle files'))
  return res.json() as Promise<KaggleFileListResponse>
}

export async function getKaggleFile(
  slug: string,
  path: string,
  creds: KaggleCreds,
  accessToken?: string | null,
): Promise<KaggleImageResponse> {
  const [owner, name] = slug.split('/')
  if (!owner || !name) {
    throw new Error('Dataset slug must look like "owner/dataset-name".')
  }
  const url = `${base()}/api/kaggle/datasets/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/file?path=${encodeURIComponent(path)}`
  const res = await fetch(url, { headers: kaggleHeaders(creds, accessToken) })
  if (!res.ok) throw new Error(await readApiError(res, 'Failed to download Kaggle file'))
  return res.json() as Promise<KaggleImageResponse>
}

export async function searchKaggleDatasets(
  query: string,
  creds: KaggleCreds,
  page = 1,
  accessToken?: string | null,
): Promise<KaggleSearchResponse> {
  const url = `${base()}/api/kaggle/search?q=${encodeURIComponent(query)}&page=${page}`
  const res = await fetch(url, { headers: kaggleHeaders(creds, accessToken) })
  if (!res.ok) throw new Error(await readApiError(res, 'Failed to search Kaggle')) 
  return res.json() as Promise<KaggleSearchResponse>
}

/** Convert a base64 image payload into a File for upload to /api/process or /api/match. */
export function base64ToFile(base64: string, filename: string, mime = 'image/png'): File {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new File([bytes], filename, { type: mime })
}

// =========================
// ANNOTATE ( /api/annotate/* )
// =========================

export interface AnnotateDetectResponse {
  width: number
  height: number
  detections: Array<{
    label: string
    confidence: number
    bbox: [number, number, number, number]
  }>
}

export interface AnnotateCapabilities {
  local_disk_enabled: boolean
  local_annotations_dir: string | null
}

export interface AnnotationProjectSummary {
  id: string
  videoName: string
  frameCount: number
  boxCount: number
  segmentationCount?: number
  identityCount: number
  updatedAt: string | null
}

export async function fetchAnnotateCapabilities(
  accessToken?: string | null,
): Promise<AnnotateCapabilities> {
  const res = await fetch(`${base()}/api/annotate/capabilities`, {
    headers: authHeaders(accessToken),
  })
  if (!res.ok) throw new Error(await readApiError(res, 'Failed to load annotate capabilities'))
  return res.json() as Promise<AnnotateCapabilities>
}

export async function detectFrameForAnnotation(
  file: File,
  options: { conf: number; maxDet: number; classes: string[] },
  accessToken?: string | null,
): Promise<AnnotateDetectResponse> {
  const form = new FormData()
  form.append('file', file)
  form.append('conf', String(options.conf))
  form.append('max_det', String(options.maxDet))
  form.append('classes', JSON.stringify(options.classes))
  const res = await fetch(`${base()}/api/annotate/detect`, {
    method: 'POST',
    headers: authHeaders(accessToken),
    body: form,
  })
  if (!res.ok) throw new Error(await readApiError(res, 'Detection failed'))
  return res.json() as Promise<AnnotateDetectResponse>
}

export async function saveLocalAnnotationProject(
  payload: unknown,
  accessToken?: string | null,
): Promise<{ id: string; saved: boolean; path: string | null }> {
  const res = await fetch(`${base()}/api/annotate/local/save`, {
    method: 'POST',
    headers: { ...authHeaders(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error(await readApiError(res, 'Failed to save project locally'))
  return res.json() as Promise<{ id: string; saved: boolean; path: string | null }>
}

export async function listLocalAnnotationProjects(
  accessToken?: string | null,
): Promise<AnnotationProjectSummary[]> {
  const res = await fetch(`${base()}/api/annotate/local/list`, {
    headers: authHeaders(accessToken),
  })
  if (!res.ok) throw new Error(await readApiError(res, 'Failed to list local projects'))
  return res.json() as Promise<AnnotationProjectSummary[]>
}

export async function deleteLocalAnnotationProject(
  projectId: string,
  accessToken?: string | null,
): Promise<void> {
  const res = await fetch(`${base()}/api/annotate/local/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    headers: authHeaders(accessToken),
  })
  if (!res.ok) throw new Error(await readApiError(res, 'Failed to delete local project'))
}
