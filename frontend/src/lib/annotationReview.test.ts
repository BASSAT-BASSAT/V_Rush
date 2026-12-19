import { describe, expect, it } from 'vitest'
import type { AnnotatedFrame, AnnotationBox, VideoAnnotationProject } from '../types/annotate'
import { assignWithAppearance, colorDescriptor, descriptorSimilarity, DESCRIPTOR_LENGTH, matchScore } from './appearance'
import { interpolateTrack, reviewProject, searchAnnotations } from './annotationReview'
import { recentTrackRefs } from './annotateDetect'

function box(id: string, reidId: string, bbox: [number, number, number, number], extra: Partial<AnnotationBox> = {}): AnnotationBox {
  return { id, className: 'person', reidId, bbox, confidence: 0.9, source: 'yolo26', caption: '', ...extra }
}

function frame(i: number, boxes: AnnotationBox[], extra: Partial<AnnotatedFrame> = {}): AnnotatedFrame {
  return { frameIndex: i, timestampSec: i * 0.5, imageUrl: `blob:${i}`, width: 640, height: 480, boxes, segmentations: [], caption: '', tags: [], ...extra }
}

function project(frames: AnnotatedFrame[]): VideoAnnotationProject {
  return {
    schemaVersion: 2,
    id: 'p',
    videoName: 'clip.mp4',
    width: 640,
    height: 480,
    durationSec: 5,
    sampleFps: 2,
    targetClasses: ['person'],
    imageCaption: 'Street crossing at dusk',
    tags: [],
    identities: {
      person_1: { id: 'person_1', displayName: 'Person 1', className: 'person', color: '#f00', caption: 'man in red jacket' },
      person_2: { id: 'person_2', displayName: 'Person 2', className: 'person', color: '#0f0', caption: 'woman with blue umbrella' },
    },
    frames,
    updatedAt: '',
  }
}

/** Upper half one colour, lower half another. */
function twoTone(top: [number, number, number], bottom: [number, number, number], w = 20, h = 40) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = y < h / 2 ? top : bottom
      const i = (y * w + x) * 4
      data[i] = c[0]
      data[i + 1] = c[1]
      data[i + 2] = c[2]
      data[i + 3] = 255
    }
  }
  return colorDescriptor(data, w, h, [0, 0, w, h])
}

describe('appearance descriptors', () => {
  it('scores identical outfits as similar and different outfits as dissimilar', () => {
    const red = twoTone([220, 30, 30], [30, 30, 160])
    const red2 = twoTone([210, 40, 35], [35, 35, 150])
    const green = twoTone([30, 200, 40], [230, 230, 230])
    expect(red.length).toBe(DESCRIPTOR_LENGTH)
    expect(descriptorSimilarity(red, red2)).toBeGreaterThan(0.9)
    expect(descriptorSimilarity(red, green)).toBeLessThan(0.2)
  })

  it('re-acquires an identity after occlusion by appearance alone', () => {
    const red = twoTone([220, 30, 30], [30, 30, 160])
    const green = twoTone([30, 200, 40], [230, 230, 230])
    const result = assignWithAppearance(
      [
        { bbox: [400, 100, 450, 220], className: 'person', confidence: 0.9, descriptor: red },
        { bbox: [10, 100, 60, 220], className: 'person', confidence: 0.9, descriptor: green },
      ],
      [{ reidId: 'person_1', className: 'person', bbox: [100, 100, 150, 220], framesAgo: 4, descriptor: red }],
      project([]).identities,
      'person',
    )
    expect(result.boxes[0].reidId).toBe('person_1')
    expect(result.boxes[1].reidId).not.toBe('person_1')
    expect(result.reacquired).toBe(1)
  })

  it('falls back to IoU without descriptors and ignores other classes', () => {
    const ref = { reidId: 'a', className: 'person', bbox: [0, 0, 10, 10] as [number, number, number, number], framesAgo: 1, descriptor: null }
    expect(matchScore({ bbox: [0, 0, 10, 10], className: 'person', confidence: 1, descriptor: null }, ref)).toBe(1)
    expect(matchScore({ bbox: [0, 0, 10, 10], className: 'car', confidence: 1, descriptor: null }, ref)).toBe(0)
  })

  it('collects the latest box of each identity within the lookback window', () => {
    const p = project([
      frame(0, [box('a', 'person_1', [0, 0, 10, 10])]),
      frame(1, [box('b', 'person_2', [5, 5, 20, 20])]),
      frame(2, []),
    ])
    const refs = recentTrackRefs(p, 2)
    expect(refs.map((r) => [r.ref.reidId, r.ref.framesAgo])).toEqual([['person_2', 1], ['person_1', 2]])
  })
})

describe('review, interpolation, search', () => {
  const p = project([
    frame(0, [box('a', 'person_1', [0, 0, 100, 200]), box('t', 'person_2', [300, 300, 305, 306], { confidence: 0.2 })]),
    frame(1, []),
    frame(2, []),
    frame(3, [box('b', 'person_1', [30, 0, 130, 200])], { caption: 'red jacket crosses', tags: ['crossing'] }),
  ])

  it('reports empty frames, tiny and low-confidence boxes, and track gaps', () => {
    const r = reviewProject(p)
    expect(r.framesAnnotated).toBe(2)
    expect(r.classCounts).toEqual([{ className: 'person', boxes: 3, masks: 0 }])
    const kinds = r.issues.map((i) => i.kind)
    expect(kinds.filter((k) => k === 'empty-frame')).toHaveLength(2)
    expect(kinds).toContain('tiny-box')
    expect(kinds).toContain('low-confidence')
    expect(r.gappyTracks).toEqual([{ reidId: 'person_1', missing: 2, first: 0, last: 3 }])
  })

  it('interpolates boxes between keyframes without touching existing boxes', () => {
    const { project: next, added } = interpolateTrack(p, 'person_1')
    expect(added).toBe(2)
    expect(next.frames[1].boxes[0].bbox).toEqual([10, 0, 110, 200])
    expect(next.frames[2].boxes[0].bbox).toEqual([20, 0, 120, 200])
    expect(next.frames[1].boxes[0].source).toBe('interpolated')
    expect(interpolateTrack(next, 'person_1').added).toBe(0)
    expect(interpolateTrack(p, 'person_2').added).toBe(0)
  })

  it('finds identities and frames by caption words', () => {
    const hits = searchAnnotations(p, 'red jacket')
    expect(hits[0]).toMatchObject({ kind: 'identity', reidId: 'person_1', frameArrayIndex: 0 })
    expect(hits.some((h) => h.kind === 'frame' && h.frameArrayIndex === 3)).toBe(true)
    expect(searchAnnotations(p, 'umbrella')[0]).toMatchObject({ reidId: 'person_2' })
    expect(searchAnnotations(p, '  ')).toEqual([])
  })
})
