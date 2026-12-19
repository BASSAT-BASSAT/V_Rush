<div align="center">

<img src="frontend/src/assets/hero.png" alt="V-Rush logo" width="160">

# V-Rush

### An interactive workbench for reproducible computer-vision pipelines

Build, inspect, compare, and export image-processing experiments from the browser.
V-Rush brings classical OpenCV operations, ONNX inference, feature matching,
**image and video annotation**, MCP agent access, and visual diagnostics into one
research-oriented workspace.

<p>
  <a href="https://v-rush.vercel.app/">Live demo</a> ·
  <a href="https://github.com/BASSAT-BASSAT/V_Rush">Repository</a> ·
  <a href="https://doi.org/10.5281/zenodo.23137374">Concept DOI</a> ·
  <a href="https://doi.org/10.5281/zenodo.23137477">v0.2.2 DOI</a> ·
  <a href="https://orcid.org/0009-0006-3917-1319">ORCID</a>
</p>

[![DOI](https://zenodo.org/badge/1211194989.svg)](https://doi.org/10.5281/zenodo.23137374)
[![License: All rights reserved](https://img.shields.io/badge/License-All%20rights%20reserved-lightgrey.svg)](LICENSE)
[![Frontend: React](https://img.shields.io/badge/frontend-React%20%2B%20TypeScript-61dafb.svg)](frontend/)
[![Backend: FastAPI](https://img.shields.io/badge/backend-FastAPI-009688.svg)](backend/)

**Authors:** Mohamed ElBassat · Rokayya Aly

</div>

## Use V-Rush online

The official hosted V-Rush application is available at:

**[https://v-rush.vercel.app/](https://v-rush.vercel.app/)**

Open the website to try the computer-vision workbench without installing the
repository locally. The hosted deployment may require authentication for protected
features, and available model operations depend on the production configuration.

## What is V-Rush?

V-Rush is a browser-based computer-vision laboratory for the part of the workflow
that usually gets buried under boilerplate:

1. Load an image or video clip.
2. Compose an ordered sequence of operations.
3. Run the pipeline and inspect the result.
4. Compare the original and transformed images.
5. Examine histograms, statistics, detections, and warnings.
6. Export the experiment as Python, JSON, or a multi-format **annotation ZIP**.

It is designed for learning, rapid prototyping, research demonstrations, and
reproducible experimentation. The interface makes each transformation visible while
the FastAPI backend provides validated, server-side execution.

## Explore the application

### Studio — compose image pipelines

The Studio is a drag-and-drop workbench for stacking operations. It supports
classical image processing as well as optional model-backed operations.

<table>
  <tr>
    <td width="50%">
      <strong>Classical operations</strong><br>
      Intensity and color transforms, denoising, linear filters, edges, morphology,
      geometry, Fourier analysis, Gabor filters, texture descriptors, and segmentation.
    </td>
    <td width="50%">
      <strong>Model-backed operations</strong><br>
      YOLO26 object detection through ONNX Runtime and optional MobileSAM prompt-based
      segmentation, with clear runtime warnings when optional weights are unavailable.
    </td>
  </tr>
  <tr>
    <td>
      <strong>Visual diagnostics</strong><br>
      Before/after previews, grayscale and RGB histograms, image dimensions, mean,
      standard deviation, extrema, and pipeline warnings.
    </td>
    <td>
      <strong>Reproducible output</strong><br>
      Export a runnable Python pipeline using OpenCV, NumPy, and ONNX Runtime, or save
      the pipeline as a portable JSON recipe.
    </td>
  </tr>
</table>

### Studio tools — inspect, compare, reproduce

| Tool | What it does |
| --- | --- |
| **Intermediate results** | Thumbnail of every step from the same run; click one to re-run up to that step at full resolution. |
| **A/B compare** | Pin a run as A, change the pipeline, run B — side-by-side outputs, a difference heatmap, mean abs. difference, PSNR, and timing. |
| **Parameter sweep** | Run one numeric parameter across up to 9 values and pick the best from a grid. |
| **Live preview** | Re-runs automatically after edits (`Alt+L`); stale requests are cancelled. |
| **Undo / redo** | `Ctrl+Z` / `Ctrl+Shift+Z` for every pipeline edit; typing in one parameter box is a single undo step. |
| **Share links** | `Alt+S` copies `/studio?r=…` — the compressed, validated recipe travels in the URL. |
| **Run history** | Each run is kept locally with its recipe, input SHA-256, timing, and a thumbnail; export as one report. |
| **Run on video** | Samples frames in the browser, runs the pipeline on each, and exports MP4/WebM or a frame ZIP. |
| **Examples & lessons** | Ready-made recipes on bundled photos, plus four guided lessons checked automatically against the real result. |
| **Explain this step** | The op's documentation, its convolution kernel for the current parameters, and a link to the OpenCV docs. |

Press `?` anywhere in the workspace for the keyboard shortcuts. The interface is available in
English and Arabic (right-to-left); untranslated deep pages fall back to English.

### Recipe gallery

`/gallery` lists recipes published by signed-in users: search by name, description, or tag;
open one in Studio, fork it into your local library, or star it. It needs the
`20261218120000_public_recipe_gallery.sql` migration (`npx supabase db push`). Star counts are
maintained by a trigger and cannot be written by clients.

### Matcher — compare two images

Drop in two images and compare them with local feature methods:

- SIFT
- ORB
- AKAZE
- BRISK
- BF or FLANN matching
- Lowe's ratio test
- RANSAC homography filtering

The matcher helps visualize which correspondences are geometrically consistent rather
than treating every descriptor match as reliable.

### Annotate — image and video labeling

Open **[`/annotate`](https://v-rush.vercel.app/annotate)** to label still images or
sampled video frames for training, retrieval, and captioning workflows.

**Review and tracking tools:** appearance-aware Re-ID (clothing-colour descriptors plus box
overlap, re-finds people hidden for up to 8 frames), keyframe interpolation for track gaps, a
review panel (class balance, empty frames, tiny or low-confidence boxes, broken tracks), keyword
search over captions and identities, and a keyboard-accessible box table with numeric coordinates.

<table>
  <tr>
    <td width="50%">
      <strong>In the browser</strong><br>
      Upload an image or video, pre-label boxes with YOLO26, draw polygon or brush
      masks, refine with MobileSAM, and organize box, segmentation, caption, and
      identity layers.
    </td>
    <td width="50%">
      <strong>Export package</strong><br>
      Download schema-rich V-Rush JSON, COCO boxes and polygons, YOLO box and
      segmentation labels, class metadata, captions, identities, masks, and source frames.
    </td>
  </tr>
  <tr>
    <td>
      <strong>Tracking helpers</strong><br>
      Optional Re-ID propagation across frames (IoU), safe re-run of YOLO without
      duplicate “Person 2” rows, and sidebar cleanup when boxes are removed.
    </td>
    <td>
      <strong>Storage</strong><br>
      Projects live in IndexedDB while you work. On the hosted site, export then
      purge from the browser. Local clones can mirror to <code>backend/annotations/</code>
      when <code>ENABLE_LOCAL_ANNOTATIONS=1</code>.
    </td>
  </tr>
</table>

**ZIP layout (`vrush-annotation-v2`):**

```text
annotations.json    # lossless v2 boxes, masks, captions, tags, identities
coco.json           # COCO boxes and polygon segmentations
captions.json       # project, frame, object, and segment captions
identities.json     # optional cross-frame identity tracks
reid_index.json     # identity instances for crop / retrieval pipelines
frames/             # sampled JPEGs
labels/             # YOLO-normalized boxes
segments/           # YOLO-normalized polygons
masks/              # binary/raster segmentation masks
voc/                # Pascal VOC XML per frame
cvat_annotations.xml  # CVAT for images 1.1 (boxes + polygons, track_id attribute)
classes.txt
data.yaml
```

Caption-to-person video retrieval is a natural next step: crop from `reid_index.json`,
embed crops + identity captions, and query in a shared image–text space.

### Datasets and accounts

The optional application layer provides Supabase email authentication, profile data,
usage logging, and Kaggle dataset integration. These services are not required for
the core CV-only demo.

### Agent access with MCP

V-Rush exposes the same validated vision and annotation operations to agents through
hosted Streamable HTTP and local stdio transports. In Profile → **Agent access**, create
a revocable token and grant only the needed scopes:

- `tools:read`
- `vision:run`
- `annotations:write`
- `exports:read`

Hosted clients connect to `https://v-rush.vercel.app/api/mcp` and send
`Authorization: Bearer vrush_pat_…`. A representative Cursor/Claude-compatible entry is:

```json
{
  "mcpServers": {
    "v-rush": {
      "url": "https://v-rush.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer ${VRUSH_AGENT_TOKEN}" }
    }
  }
}
```

For local stdio, run the backend environment with:

```json
{
  "mcpServers": {
    "v-rush-local": {
      "command": "python",
      "args": ["-m", "app.mcp.stdio"],
      "cwd": "/absolute/path/to/V_Rush/backend",
      "env": {
        "VRUSH_AGENT_TOKEN": "${VRUSH_AGENT_TOKEN}",
        "VRUSH_MCP_ALLOWED_ROOTS": "/absolute/path/to/allowed/images"
      }
    }
  }
}
```

Agents upload capped JPEG/PNG/WebP bytes and receive private `vrush://assets/{id}`
handles with a 24-hour TTL. Hosted tools never accept arbitrary HTTP URLs. Local file
ingestion is available only under explicit `VRUSH_MCP_ALLOWED_ROOTS`. Rotate a token by
creating a replacement in Profile, updating the client, then revoking the old token.

Representative annotation flow for agents:

1. `upload_asset` → private `vrush://assets/{id}` handle (or `ingest_local_asset` on stdio)
2. `detect_boxes` / `segment_image` against that handle
3. `create_annotation_project` / `update_annotation_project` with schemaVersion `2`
4. `export_annotation_project` for a V-Rush JSON export package

Resource reads on `vrush://assets/{id}` return metadata only; vision tools load the pixels.

## Architecture

```mermaid
flowchart LR
    U[Browser user] --> FE[React + TypeScript + Vite]
    FE --> API[FastAPI API]
    FE --> IDB[IndexedDB projects]
    FE --> ZIP[Annotation ZIP export]
    A[MCP agents] --> MCP["/api/mcp + stdio"]
    MCP --> API
    API --> V[Pipeline validation]
    V --> CV[OpenCV operations]
    V --> ONNX[ONNX Runtime models]
    API --> ANN[Annotate detect API]
    API --> STATS[Image statistics and diagnostics]
    FE --> EXP[Python / JSON export]
    FE -. optional .-> AUTH[Supabase Auth + Postgres]
    FE -. optional .-> KAG[Kaggle datasets]
```

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Web application | React, TypeScript, Vite, Motion | Workspace UI, pipeline editing, previews, charts, exports |
| API | FastAPI, Pydantic | Authentication boundary, input validation, image processing API |
| CV engine | OpenCV, NumPy | Classical operations, matching, statistics, encoding |
| Inference | ONNX Runtime | YOLO26 detection and optional MobileSAM segmentation |
| Persistence | Supabase Auth and Postgres | Optional accounts, profiles, and usage logging |

### Deployment budget and guardrails

The Python function must stay under Vercel's 250 MB limit (OpenCV, ONNX Runtime, NumPy and the
three ONNX models already use most of it), so v0.3 adds **no Python dependencies**. Heavy new work
runs in the browser — Web Workers for histograms and difference maps, canvas-based video
encoding, colour-descriptor Re-ID. The backend gains only standard-library features:

- **Step previews** — `step_previews=true` on `/api/process` returns a ~5 kB JPEG per step.
- **Result cache** — identical image + pipeline requests are answered from memory (`X-VRush-Cache: hit`).
- **Rate limits** — per user per minute, tighter for YOLO/MobileSAM; `429` with `Retry-After`.
- **Structured logs** — one JSON line per request with an `X-Request-ID`, plus browser errors via
  `POST /api/telemetry/client-error`, all visible in the Vercel log stream.

Cache and limits live in each warm function instance (no Redis), and are configured with the
`VRUSH_RATE_*` / `VRUSH_CACHE_*` variables in `backend/.env.example`. CI fails a build whose Linux
Python bundle plus models exceeds 250 MB.

## Repository map

```text
V_Rush/
├── frontend/                 React + TypeScript application
│   └── src/
│       ├── components/       Studio, landing, controls, and visualizations
│       ├── cv/               Frontend operation metadata and export logic
│       ├── pages/             Studio, Matcher, Annotate, Datasets, Profile, Reference
│       └── lib/               Pipelines, annotation storage, Re-ID helpers, video frames
├── backend/                  FastAPI service and CV engine
│   ├── app/api/              Process, match, annotate, and dataset routes
│   ├── app/cv_ops/           Operation registry and implementations
│   ├── app/processing/       Image I/O, encoding, and statistics
│   └── tests/                Backend test suite
├── supabase/migrations/       Database schema and row-level security migrations
├── docs/                      Production and deployment documentation
├── CITATION.cff              Machine-readable citation metadata
├── .zenodo.json               Zenodo metadata
└── LICENSE                    All rights reserved (source-available)
```

## Quick start

### Requirements

- Python 3.11+
- Node.js 20+
- npm
- `make` (or run the equivalent commands from the `Makefile`)

### Install

From the repository root:

```bash
make install
```

### Start the development services

Terminal 1 — API:

```bash
make run
```

Terminal 2 — frontend:

```bash
make run-frontend
```

Open <http://localhost:5173> (Studio) or <http://localhost:5173/annotate> (video labeling).

**Windows without `make`:**

```powershell
# Terminal 1 — API
cd backend
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — UI
cd frontend
npm run dev
```

Health check: <http://127.0.0.1:8000/health> · Annotate capabilities:
<http://127.0.0.1:8000/api/annotate/capabilities>

### Fast local demo without Supabase

For a private/local CV-only demo:

1. Leave the frontend Supabase variables empty.
2. Run the backend with `KERNELLAB_AUTH_DISABLED=1`.
3. Keep the deployment private; this mode disables API authentication.

For authenticated local development, copy the example environment files and configure
Supabase:

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Never commit the resulting `.env` files. They are ignored by Git.

## Configuration and deployment

V-Rush can be deployed as:

- A single Vercel project using the repository-root `vercel.json`
- A Vercel frontend with the API on Render, Railway, or Fly.io
- A single Docker container using [`Dockerfile`](Dockerfile)
- A separate backend container using [`Dockerfile.backend`](Dockerfile.backend)

Important production settings include:

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Frontend API origin; leave empty for same-origin deployment |
| `VITE_SUPABASE_URL` | Public Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Public Supabase anonymous key |
| `SUPABASE_JWT_SECRET` | Backend token verification secret; server-side only |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only access for hashed agent tokens and private MCP assets |
| `AGENT_TOKEN_PEPPER` | Optional dedicated HMAC pepper for stored token hashes |
| `AGENT_DAILY_QUOTA` | Atomic daily request limit per agent user (default `1000`) |
| `PUBLIC_API_URL` | Public API origin used in MCP protected-resource metadata |
| `MCP_ALLOWED_HOSTS` | Comma-separated Host allowlist for DNS-rebinding protection |
| `MCP_ALLOWED_ORIGINS` | Comma-separated Origin allowlist for hosted MCP |
| `VRUSH_AGENT_TOKEN` | Personal agent token used by local stdio |
| `VRUSH_MCP_ALLOWED_ROOTS` | Path-separated allowlist for local stdio file ingestion |
| `CORS_ORIGINS` | Comma-separated frontend origins allowed by the API |
| `KERNELLAB_AUTH_DISABLED` | Local/demo-only switch to disable API auth |
| `ENABLE_LOCAL_ANNOTATIONS` | When `1`, allow saving annotation projects under `backend/annotations/` |
| `MAX_IMAGE_BYTES` | Maximum uploaded image size |
| `MAX_IMAGE_DIMENSION` | Maximum image width or height |

See [`docs/PRODUCTION-CHECKLIST.md`](docs/PRODUCTION-CHECKLIST.md) for Supabase
migrations, authentication URLs, CORS, Vercel, and external API deployment.

## Models and licensing

The repository includes `backend/yolo26n.onnx` for the YOLO26 operation. MobileSAM
encoder and decoder files are optional because of their size; follow
[`backend/scripts/export_mobile_sam.py`](backend/scripts/export_mobile_sam.py) before
enabling MobileSAM in a deployment.

V-Rush source code and documentation are proprietary (see [LICENSE](LICENSE)). Third-party
libraries, model weights, datasets, and generated assets may have separate licenses.
Review upstream terms before redistribution or commercial use. V-Rush does not claim
ownership of third-party model weights.

## Testing and quality checks

Run the backend tests:

```bash
make test
```

Run the backend linter:

```bash
make lint
```

Build and lint the frontend:

```bash
cd frontend
npm run build
npm run lint
npm test
```

GitHub Actions (`.github/workflows/ci.yml`) runs all of the above on every push and pull request,
plus a Vercel bundle-size check for the Python function.

## Acknowledgments

Thanks to Seifeldin Elkerdany for early testing.

## Citation

If you use V-Rush, cite the archived release you used. The current release is
`v0.2.2`:

```bibtex
@software{elbassat2026vrush,
  author  = {ElBassat, Mohamed and Aly, Rokayya and Elkerdany, Seifeldin},
  title   = {V-Rush: An Interactive Computer-Vision Workbench},
  year    = {2026},
  version = {0.2.2},
  url     = {https://github.com/BASSAT-BASSAT/V_Rush},
  doi     = {10.5281/zenodo.23137477}
}
```

- **Exact release DOI:** [10.5281/zenodo.23137477](https://doi.org/10.5281/zenodo.23137477)
- **Project concept DOI:** [10.5281/zenodo.23137374](https://doi.org/10.5281/zenodo.23137374)
- **ORCID:** [0009-0006-3917-1319](https://orcid.org/0009-0006-3917-1319)
- **Google Scholar:** [Mohamed ElBassat](https://scholar.google.com/citations?user=cHdwvRsAAAAJ&hl=en)

The version DOI identifies the exact archived release. The concept DOI groups the
V-Rush release history. See [`CITATION.cff`](CITATION.cff) for machine-readable
metadata.

## Project status and limitations

V-Rush is an active research and prototyping project. Supported operations, interfaces,
deployment behavior, and model availability may change between releases. Results from
model-backed operations depend on the included model, runtime, input image, and
parameters; they should not be treated as a benchmark or a production guarantee
without independent evaluation.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first:
it explains how to submit a change and the contributor agreement that applies to
every pull request.

## License

Copyright © 2026 Mohamed ElBassat and Rokayya Aly. All rights reserved.

The source is public so it can be read and reviewed, but it is not open source. You
may view it and fork it on GitHub to prepare a contribution; any other use (copying,
reuse in other projects, redistribution, hosting or commercial use) needs written
permission. See [LICENSE](LICENSE) and contact mohamed77bassat@gmail.com.

Versions published before this change under the MIT License remain MIT for those
versions only.
