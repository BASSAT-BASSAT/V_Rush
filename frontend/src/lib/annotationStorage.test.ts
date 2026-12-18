import { describe, expect, it } from 'vitest'
import {
  buildExportFiles,
  buildReidCropIndex,
  countBoxes,
  migrateAnnotationProject,
} from './annotationStorage'
import type { VideoAnnotationProject } from '../types/annotate'

const project: VideoAnnotationProject = {
  schemaVersion: 2,
  id: 'project-1',
  videoName: 'crossing.mp4',
  width: 1280,
  height: 720,
  durationSec: 2,
  sampleFps: 1,
  targetClasses: ['person'],
  imageCaption: '',
  tags: [],
  updatedAt: '2026-01-01T00:00:00.000Z',
  identities: {
    person_1: {
      id: 'person_1',
      displayName: 'Person 1',
      className: 'person',
      color: '#62d7e9',
      caption: 'blue jacket',
    },
  },
  frames: [
    {
      frameIndex: 0,
      timestampSec: 0,
      imageUrl: 'blob:frame-0',
      width: 1280,
      height: 720,
      boxes: [
        {
          id: 'box-1',
          className: 'person',
          reidId: 'person_1',
          bbox: [10, 20, 100, 200],
          confidence: null,
          source: 'manual',
          caption: '',
        },
      ],
      segmentations: [],
      caption: '',
      tags: [],
    },
  ],
}

describe('annotation export helpers', () => {
  it('migrates a legacy Re-ID project to annotation schema v2 without losing boxes', () => {
    const legacy = {
      ...project,
      schemaVersion: undefined,
      imageCaption: undefined,
      tags: undefined,
      frames: project.frames.map((frame) => {
        const { segmentations: _s, caption: _c, tags: _t, ...legacyFrame } = frame
        void _s
        void _c
        void _t
        return legacyFrame
      }),
    }
    const migrated = migrateAnnotationProject(legacy as unknown as VideoAnnotationProject)
    expect(migrated.schemaVersion).toBe(2)
    expect(migrated.frames[0].boxes).toEqual(project.frames[0].boxes)
    expect(migrated.frames[0].segmentations).toEqual([])
  })

  it('builds a stable identity-to-frame crop index', () => {
    expect(countBoxes(project.frames)).toBe(1)
    expect(buildReidCropIndex(project)).toEqual({
      person_1: {
        reidId: 'person_1',
        displayName: 'Person 1',
        caption: 'blue jacket',
        className: 'person',
        color: '#62d7e9',
        instances: [
          {
            frameIndex: 0,
            timestampSec: 0,
            frameFile: 'frames/frame_000000.jpg',
            bbox: [10, 20, 100, 200],
            boxId: 'box-1',
          },
        ],
      },
    })
  })

  it('exports v2 JSON, COCO, YOLO segmentation, and caption sidecars', async () => {
    const exportProject: VideoAnnotationProject = {
      ...project,
      imageCaption: 'A crossing',
      frames: [{
        ...project.frames[0],
        imageUrl: 'data:image/jpeg;base64,/9j/2Q==',
        caption: 'Person crossing',
        segmentations: [{
          id: 'seg-1',
          className: 'person',
          reidId: 'person_1',
          polygons: [[[10, 20], [100, 20], [100, 200]]],
          maskDataUrl: null,
          source: 'polygon',
          caption: 'foreground person',
          color: '#62d7e9',
          visible: true,
          locked: false,
        }],
      }],
    }
    const files = await buildExportFiles(exportProject)
    expect(Object.keys(files)).toEqual(expect.arrayContaining([
      'annotations.json',
      'coco.json',
      'captions.json',
      'segments/frame_000000.txt',
    ]))
    expect(new TextDecoder().decode(files['annotations.json'])).toContain('vrush-annotation-v2')
  })
})
