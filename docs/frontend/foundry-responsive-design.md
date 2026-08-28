# Foundry Web Responsive and Zoom Contract

This document defines the responsive layout contract for `apps/foundry-web`.
It is the source of truth for new Foundry surfaces and for regression tests.

## Goals

- Support phone, tablet, laptop, desktop, and high-DPI scaled desktop CSS viewports.
- Keep page-level horizontal overflow at zero; wide tables, graphs, and palettes must scroll inside their own containers.
- Preserve the main navigation path at every size: product rail, top nav, page-level tabs, and primary content.
- Treat graph/canvas zoom as a local interaction, not as a replacement for responsive layout.
- Avoid viewport-width font scaling. Use stable component dimensions, wrapping, truncation, and local scrolling.

## Shell Tokens

The top-level shell dimensions live in `apps/foundry-web/src/styles/foundation.css`:

- `--top-nav-height`: global top navigation height.
- `--product-rail-expanded-width`: expanded product rail width.
- `--product-rail-collapsed-width`: collapsed product rail width.
- `--workspace-rail-width`: workspace manager navigation width.
- `--inspector-min-width` / `--inspector-max-width`: inspector column bounds.

Top-level grid CSS must use these variables instead of repeating literal values.
Feature pages can define their own internal widths, but they should not redefine shell dimensions.

## Breakpoints

Global shell breakpoints are maintained in `apps/foundry-web/src/styles/responsive.css`.

| Breakpoint | Contract |
| --- | --- |
| `1560px` | Begin compacting top nav labels and status text. |
| `1400px` | Hide low-priority status labels; keep search and primary actions available. |
| `1320px` | Use compact shell rail widths; hide workspace inspector for app grids. |
| `1220px` | Further compact top nav metadata. |
| `1080px` | Hide secondary save/new labels where icon affordances remain clear. |
| `980px` | Collapse multi-column app shells to a single content column. |
| `680px` | Phone layout: compact top nav, icon-heavy rails, single-column content, local horizontal scroll for dense lists. |

Feature-level breakpoints may exist for specialized surfaces such as Pipeline Builder,
Workflow Lineage, Data Connection, AIP Logic, Agent Studio, Code, Marketplace, Workshop,
and Analysis. They should align with the global breakpoints unless a feature has a
clear domain-specific reason.

## Zoom Policy

There are two separate zoom concerns:

- **Viewport/browser/system scaling**: tested as effective CSS viewports such as `1280x800`
  or `1536x864`. Layout must reflow without page-level horizontal overflow.
- **Canvas zoom**: graph-like surfaces can expose local zoom controls. Pipeline Builder,
  Workflow Lineage, and Data Connection use pan/zoom controls with fit-to-view behavior.

Do not solve normal responsive failures with `transform: scale(...)` on whole pages.
Scaling is acceptable inside graph/canvas worlds where coordinate space is the product model.

## Regression Matrix

Automated smoke coverage should include these CSS viewports:

| Viewport | Purpose |
| --- | --- |
| `390x844` | Baseline phone. |
| `900x900` | Tablet / narrow desktop. |
| `1280x800` | Compact laptop. |
| `1536x864` | Effective 4K or high-DPI desktop after OS/browser scaling. |
| `1920x1080` | Wide desktop. |

Representative surfaces:

- Overview
- Files
- AIP Logic
- Agent Studio
- Marketplace
- Data Connection
- Pipeline Builder
- Workflow Lineage
- Analysis
- Code

Each matrix case must assert:

- The route renders its primary surface.
- `.app-shell` does not exceed the CSS viewport width.
- `documentElement.scrollWidth - window.innerWidth <= 1`.

Canvas zoom smoke coverage should assert that the visible zoom readout changes
when a zoom control is used on graph-heavy surfaces. Pipeline Builder, Workflow
Lineage, and Data Connection are the current required surfaces.

Commands:

- `npm run foundry:smoke`: fast functional smoke for core flows.
- `npm run foundry:responsive`: responsive matrix and graph zoom checks.
- `npm run foundry:test`: all Foundry Playwright tests.
- `npm run foundry:responsive:check`: static CSS contract check for shell tokens and global breakpoints.

## Review Checklist

For every new or substantially changed Foundry surface:

- Add `min-width: 0` to grid/flex children that contain text, tables, or nested toolbars.
- Put wide tables and graph worlds in local scroll/pan containers.
- Prefer wrapping, truncation, or icon-only affordances before shrinking fonts.
- Keep fixed or floating controls inside viewport bounds at phone and scaled desktop widths.
- Verify at least `390x844`, `1280x800`, and `1536x864` before merging.
