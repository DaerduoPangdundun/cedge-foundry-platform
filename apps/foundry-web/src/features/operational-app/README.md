# Operational application frontend core

This module is the surface-neutral boundary left after retiring the standalone
Gotham application shell.

It owns:

- project-scoped published application resolution;
- fail-closed Workshop resource binding;
- neutral service aliases for situation, decisions, activity, simulation,
  proposal governance, outcome, and retained history;
- reusable workflow components that a host may compose.

It does not own:

- a top-level product or application route;
- Map panels, drawers, tabs, or responsive layout;
- a standalone command center or replay screen;
- Simulation worker-fleet or Object Index administration.

The next step is intentionally a design decision: agree how Map discovers and
hosts an applicable operational application before importing this module into
the Map feature.
