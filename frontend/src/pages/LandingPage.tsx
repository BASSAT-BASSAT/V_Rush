import { lazy, Suspense, useEffect } from 'react'
import {
  ArrowRight,
  Bot,
  Boxes,
  Braces,
  Database,
  ScanSearch,
  Tags,
  Workflow,
} from 'lucide-react'
import { Link, useOutletContext } from 'react-router-dom'
import { SceneBoundary } from '../components/landing/SceneBoundary'
import sourceImage from '../assets/vision-intersection.webp'
import crosswalkImage from '../assets/vision-crosswalk.webp'
import industrialImage from '../assets/vision-industrial.webp'
import type { AppLayoutOutlet } from '../types/layout'
import { sceneAllowed, useDeferredScene } from '../lib/deferredScene'
import '../styles/landing.css'

const OpticalStackScene = lazy(() => import('../components/landing/OpticalStackScene'))

function StaticOpticalStack() {
  return (
    <div className="optical-scene optical-scene--static" aria-hidden>
      <span className="optical-scene__sheet optical-scene__sheet--one" />
      <span className="optical-scene__sheet optical-scene__sheet--two" />
      <div className="optical-scene__frame">
        <img
          src={sourceImage}
          alt=""
          width="1800"
          height="1201"
          fetchPriority="high"
          decoding="async"
        />
        <span className="optical-scene__box optical-scene__box--one" />
        <span className="optical-scene__box optical-scene__box--two" />
        <span className="optical-scene__box optical-scene__box--three" />
      </div>
    </div>
  )
}

export function LandingPage() {
  const showScene = useDeferredScene()
  const ctx = useOutletContext<AppLayoutOutlet | undefined>()
  const opCount = ctx?.ops.length || 78

  useEffect(() => {
    if (!sceneAllowed()) return
    void import('../components/landing/OpticalStackScene')
  }, [])

  return (
    <main className="landing">
      <section className="revamp-hero" aria-labelledby="landing-title">
        <div className="revamp-hero__copy">
          <h1 id="landing-title">
            Computer vision experiments you can{' '}
            <span className="text-gradient">see, inspect, and reproduce.</span>
          </h1>
          <p>
            Build classical and model-backed image pipelines, compare local features, and annotate
            images or video with boxes, masks, and identities—without losing the parameters or
            evidence behind the result.
          </p>
          <div className="revamp-hero__actions">
            <Link to="/studio" className="btn btn--primary">
              Open Studio
              <ArrowRight size={17} aria-hidden />
            </Link>
            <Link to="/reference" className="btn btn--secondary">
              Inspect operations
            </Link>
          </div>
          <dl className="revamp-hero__facts" aria-label="Workbench capabilities">
            <div>
              <dt>{opCount}</dt>
              <dd>pipeline operations</dd>
            </div>
            <div>
              <dt>4</dt>
              <dd>local feature matchers</dd>
            </div>
            <div>
              <dt>1</dt>
              <dd>portable experiment trail</dd>
            </div>
          </dl>
        </div>

        <div className="revamp-hero__visual">
          {showScene ? (
            <SceneBoundary fallback={<StaticOpticalStack />}>
              <Suspense fallback={<StaticOpticalStack />}>
                <OpticalStackScene />
              </Suspense>
            </SceneBoundary>
          ) : (
            <StaticOpticalStack />
          )}
          <div className="revamp-hero__readout" aria-hidden>
            <span>INPUT 1800 × 1201</span>
            <span>YOLO26 · 3 PEOPLE</span>
            <span>MANIFEST READY</span>
          </div>
        </div>
      </section>

      <section className="evidence-rail" aria-label="V-Rush workflow">
        <div><Database size={18} aria-hidden /><span>Load local or Kaggle media</span></div>
        <ArrowRight size={16} aria-hidden />
        <div><Workflow size={18} aria-hidden /><span>Compose an ordered pipeline</span></div>
        <ArrowRight size={16} aria-hidden />
        <div><ScanSearch size={18} aria-hidden /><span>Inspect pixels and geometry</span></div>
        <ArrowRight size={16} aria-hidden />
        <div><Braces size={18} aria-hidden /><span>Export code and evidence</span></div>
      </section>

      <section className="landing-instruments" aria-labelledby="instruments-title">
        <div className="landing-instruments__intro">
          <h2 id="instruments-title">One workbench. Three ways into the evidence.</h2>
          <p>
            V-Rush keeps every tool close to the same source media and the same research trail, so
            inspection does not end when you switch tasks.
          </p>
        </div>
        <div className="landing-instruments__layout">
          <figure className="landing-instruments__figure">
            <img
              src={crosswalkImage}
              alt="Pedestrians, vehicles, and a scooter at an urban crossing"
              width="1800"
              height="1201"
              loading="lazy"
            />
            <span className="landing-instruments__bbox landing-instruments__bbox--a">
              <span>person · 0.87</span>
            </span>
            <span className="landing-instruments__bbox landing-instruments__bbox--b">
              <span>rider · 0.70</span>
            </span>
            <span className="landing-instruments__bbox landing-instruments__bbox--c">
              <span>person · 0.80</span>
            </span>
            <span className="landing-instruments__bbox landing-instruments__bbox--d">
              <span>person · 0.84</span>
            </span>
            <figcaption>Urban crossing source · Jimmy Liao / Pexels</figcaption>
          </figure>
          <div className="landing-instruments__list">
            <Link to="/studio" className="instrument-row">
              <span className="instrument-row__icon"><Workflow aria-hidden /></span>
              <span>
                <strong>Studio and Deep Lab</strong>
                <small>Stack OpenCV operations, YOLO26, and MobileSAM with live diagnostics.</small>
              </span>
              <ArrowRight aria-hidden />
            </Link>
            <Link to="/match" className="instrument-row">
              <span className="instrument-row__icon"><ScanSearch aria-hidden /></span>
              <span>
                <strong>Feature Matcher</strong>
                <small>Compare SIFT, ORB, AKAZE, and BRISK with RANSAC-backed evidence.</small>
              </span>
              <ArrowRight aria-hidden />
            </Link>
            <Link to="/annotate" className="instrument-row">
              <span className="instrument-row__icon"><Tags aria-hidden /></span>
              <span>
                <strong>Image &amp; Video Annotation</strong>
                <small>Create boxes, identity tracks, and captions; move to Deep Lab for segmentation masks.</small>
              </span>
              <ArrowRight aria-hidden />
            </Link>
          </div>
        </div>
      </section>

      <section className="research-artifact" aria-labelledby="artifact-title">
        <div className="research-artifact__copy">
          <h2 id="artifact-title">The result is more than an image.</h2>
          <p>
            Keep the recipe, source name, warnings, image statistics, and generated code together.
            V-Rush turns a visual experiment into an artifact another researcher can inspect.
          </p>
          <Link to="/studio" className="research-artifact__link">
            Build a reproducible run <ArrowRight size={16} aria-hidden />
          </Link>
        </div>
        <div className="research-artifact__evidence">
          <figure className="research-artifact__image">
            <img
              src={industrialImage}
              alt="Detailed industrial conveyor system suitable for visual inspection"
              width="1800"
              height="1200"
              loading="lazy"
            />
            <figcaption>Industrial inspection source · Mark Stebnicki / Pexels</figcaption>
          </figure>
          <div className="manifest-preview" aria-label="Example experiment manifest">
            <div className="manifest-preview__head">
              <Boxes size={17} aria-hidden />
              <span>run-manifest.json</span>
              <span className="manifest-preview__state">ready</span>
            </div>
            <pre tabIndex={0}><code>{`{
  "schema": "vrush-run-v1",
  "input": "inspection-frame.jpg",
  "pipeline": ["normalize", "edge_map"],
  "warnings": [],
  "reproducible": true
}`}</code></pre>
          </div>
        </div>
      </section>

      <section className="research-artifact research-artifact--agents" aria-labelledby="agents-title">
        <div className="research-artifact__copy">
          <p className="landing-agents__kicker"><Bot size={16} aria-hidden /> Model Context Protocol</p>
          <h2 id="agents-title">Your AI agent can use <span className="nowrap">V-Rush</span> too.</h2>
          <p>
            Connect Claude, Cursor, or any MCP client with one scoped token. The agent gets the same
            tools you do, and every call is logged and rate-limited.
          </p>
          <ul className="landing-agents__tools">
            <li><strong>Enhance</strong> run any of 78 OpenCV operations as a pipeline</li>
            <li><strong>Detect</strong> YOLO26 boxes with classes and confidence</li>
            <li><strong>Segment</strong> MobileSAM masks from points or boxes</li>
            <li><strong>Match</strong> SIFT, ORB, AKAZE, or BRISK with RANSAC</li>
            <li><strong>Annotate</strong> build, update, and export annotation projects</li>
          </ul>
          <Link to="/profile" className="research-artifact__link">
            Create an agent token <ArrowRight size={16} aria-hidden />
          </Link>
        </div>
        <div className="research-artifact__evidence">
          <div className="manifest-preview" aria-label="Example MCP client configuration">
            <div className="manifest-preview__head">
              <Braces size={17} aria-hidden />
              <span>mcp.json</span>
            </div>
            <pre tabIndex={0}><code>{`{
  "mcpServers": {
    "v-rush": {
      "url": "https://v-rush.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer vrush_pat_…" }
    }
  }
}`}</code></pre>
          </div>
          <div className="manifest-preview" aria-label="Example agent session">
            <div className="manifest-preview__head">
              <Bot size={17} aria-hidden />
              <span>agent session</span>
              <span className="manifest-preview__state">4 tool calls</span>
            </div>
            <pre tabIndex={0}><code>{`> "Sharpen this dock photo and label every person"
upload_asset        dock.jpg            → asset_7f2c
run_pipeline        clahe, unsharp_mask → asset_91ad
detect_boxes        classes: [person]   → 6 boxes
create_annotation_project               → ready to export`}</code></pre>
          </div>
        </div>
      </section>

      <section className="landing-close">
        <h2>Start with one frame. Leave with the whole trail.</h2>
        <p>Run locally in the browser, inspect every decision, and export what matters.</p>
        <div className="landing-close__actions">
          <Link to="/studio" className="btn btn--primary">Open Studio</Link>
          <Link to="/annotate" className="btn btn--secondary">Annotate video</Link>
        </div>
      </section>
    </main>
  )
}
