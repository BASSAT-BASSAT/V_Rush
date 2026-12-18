---
name: V-Rush
description: Research-grade optical evidence lab for inspectable and reproducible computer vision.
colors:
  evidence-violet: "#5a35a8"
  measurement-cyan: "#087c8f"
  detection-orange: "#a64c08"
  research-ink: "#14211f"
  paper: "#f8faf8"
  night-lab: "#071017"
  success: "#087450"
  danger: "#b42343"
typography:
  display:
    fontFamily: "Manrope, Outfit, system-ui, sans-serif"
    fontSize: "clamp(2.75rem, 7vw, 6rem)"
    fontWeight: 680
    lineHeight: 0.98
    letterSpacing: "-0.065em"
  body:
    fontFamily: "Manrope, Outfit, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.65
    letterSpacing: "0em"
  data:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0.05em"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.evidence-violet}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    padding: "10px 16px"
  panel:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.research-ink}"
    rounded: "{rounded.sm}"
    padding: "16px"
---

# V-Rush Design System

## Direction

V-Rush is an optical evidence lab for computer-vision engineers and researchers. Its visual system
combines documentary source imagery, measurement marks, contact-sheet density, and calm research
surfaces. Spectral violet, cyan, and orange are reserved for state, data channels, and annotations;
they are not decorative gradients.

The marketing experience may use one cinematic 3D moment. Product workspaces prioritize precision,
speed, keyboard access, and information density.

## Foundations

- Typography: Manrope for interface and display text; JetBrains Mono for parameters, measurements,
  manifests, timing, and identifiers.
- Shape: compact 8–16px radii on controls and panels; square data marks, boxes, and status signals.
- Surfaces: neutral raised surfaces separated with explicit one-pixel borders. Avoid glass and blur.
- Color: all UI uses semantic `--vr-*` tokens in `frontend/src/styles/tokens.css`; both themes are
  first-class. Legacy `--kl-*` variables map to the new tokens during migration.
- Motion: brief state transitions only in workspaces. The lazy landing 3D scene uses demand rendering,
  capped DPR, and static mobile/reduced-motion fallback.
- Spacing: the `--vr-space-*` scale is the source of truth for new UI.

## Components and patterns

- Buttons: primary for the next task action, secondary/ghost for inspection and reversible actions.
- Panels: title, status marker, body, then action bar. Nested panels use borders rather than shadows.
- Fields: visible labels, persistent help where a parameter is unfamiliar, and semantic error/status
  messages.
- Workbench: source on the left, visual evidence in the center, operation/recipe stack on the right.
- Data state: use text plus shape/color. Never communicate completion, warning, or failure by color
  alone.
- Empty states: explain why the surface is empty and the exact next action.

## Imagery

Use real, locally stored, license-safe imagery that demonstrates detection, tracking, matching, or
inspection. Record source, creator, license, dimensions, and transformations in
`frontend/src/assets/PROVENANCE.md`. Do not hotlink production assets.

## Accessibility

- Minimum target size is 40px for primary interactive controls.
- Every route has one focused `h1`, a skip link, visible focus, and semantic regions.
- Canvas/WebGL content is decorative and has an equivalent static image and textual explanation.
- Respect `prefers-reduced-motion`; no continuous hidden rendering.
- Light and dark themes must preserve text, border, status, and focus contrast.

## Responsive behavior

- Desktop workspaces use the rail and three-column evidence layout.
- Tablet layouts reduce to stacked or two-column panels without hiding task controls.
- Mobile uses a compact navigation drawer, static hero imagery, single-column forms, and horizontally
  scrollable evidence rails only where the sequence itself matters.
