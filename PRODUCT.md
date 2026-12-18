# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

V-Rush is built first for computer-vision engineers and researchers who need to inspect, compare, annotate, and reproduce image-processing experiments without rebuilding the same OpenCV and model-inference scaffolding for every task. Students and educators remain a supported secondary audience, but the product leads with research credibility and expert efficiency.

## Product Purpose

V-Rush makes the computer-vision iteration loop visible and reproducible: load an image or video, compose operations, inspect intermediate and final evidence, compare alternatives, then export a portable artifact. Success means a user can move from a visual question to a defensible result without losing the parameters, source media, diagnostics, or code needed to reproduce it.

## Positioning

V-Rush combines classical image processing, model-backed operations, feature matching, dataset intake, and video Re-ID annotation in one browser workbench. Its distinct mechanism is the tight loop **load → compose → inspect → reproduce**, rather than a training platform, an annotation-only suite, or a static algorithm demo.

## Operating Context

- Studio and Lab compose ordered OpenCV, YOLO, and MobileSAM pipelines.
- Matcher compares two images through local descriptors, filtering, and homography checks.
- Datasets brings local folders and Kaggle assets into Studio or Matcher.
- Annotate samples video frames, pre-labels people, manages Re-ID identities, and exports training/retrieval packages.
- Reference, profile, authentication, and export surfaces support the working tools.
- The hosted product runs as a React/Vite SPA backed by FastAPI and optional Supabase services.

## Capabilities and Constraints

- Preserve the current API contracts and working Studio/Lab state continuity.
- Preserve current JSON/Python export, matcher, Kaggle handoff, annotation persistence, and Re-ID ZIP flows while improving them.
- Add frontend-first recipe persistence, batch execution, run manifests, richer reports, and annotation ergonomics.
- Add modest backend capabilities only where they materially improve diagnostics, ownership, security, or reproducibility.
- Three-dimensional rendering is limited to the marketing experience and selected low-frequency product moments. Daily workbench surfaces stay fast, precise, and familiar.
- Both dark and light themes are first-class.

## Brand Commitments

- Product name: V-Rush.
- The product is an independent, open-source computer-vision workbench.
- Voice: direct, technically literate, evidence-led, and confident without invented performance or customer claims.
- The visual replacement is an “optical evidence lab”: real CV imagery, contact-sheet and measurement cues, crisp research surfaces, and spectral colors used for data and state rather than decoration.

## Evidence on Hand

- Working source and hosted application.
- Existing screenshots and generated operation illustrations in `frontend/src/components/landing/`.
- Existing logo image at `frontend/src/assets/hero.png`.
- Public repository documentation in `README.md`.
- No supplied customer logos, testimonials, benchmark claims, or proprietary case studies; future surfaces must not fabricate them.

## Product Principles

1. Show evidence before claims.
2. Keep the experiment’s parameters and provenance attached to its result.
3. Make expert workflows faster without hiding the underlying computer-vision concepts.
4. Prefer local, inspectable, and exportable work over opaque automation.
5. Keep expressive marketing separate from precise operating surfaces.

## Accessibility & Inclusion

Target WCAG 2.2 AA for keyboard access, focus visibility, semantic structure, contrast, status announcements, reduced motion, reflow, and touch targets. Pointer-heavy canvas workflows must retain equivalent controls or a structured inspector path wherever practical.
