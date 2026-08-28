export interface WorkshopMapLabelBounds {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

/**
 * Greedily keeps labels in priority order while preventing padded overlap.
 * Callers should put selected objects first so operator context wins collisions.
 */
export function workshopMapNonOverlappingLabelIndexes(
  bounds: readonly WorkshopMapLabelBounds[],
  padding = 4
): ReadonlySet<number> {
  const visible = new Set<number>();
  const accepted: WorkshopMapLabelBounds[] = [];
  bounds.forEach((candidate, index) => {
    if (accepted.some((current) => workshopMapLabelBoundsIntersect(current, candidate, padding))) return;
    accepted.push(candidate);
    visible.add(index);
  });
  return visible;
}

export function reconcileWorkshopMapMarkerLabels(
  container: HTMLElement,
  experimental: boolean
): void {
  const labels = Array.from(
    container.querySelectorAll<HTMLElement>(".workshop-map-marker-label.is-always")
  );
  for (const label of labels) {
    label.classList.remove("is-collision-hidden");
    delete label.dataset.collisionHidden;
  }
  if (!experimental || labels.length < 2) return;

  const ordered = labels
    .map((label, index) => ({
      index,
      label,
      priority: label.closest(".workshop-map-marker")?.classList.contains("is-active") ? 0 : 1
    }))
    .sort((left, right) => left.priority - right.priority || left.index - right.index);
  const visible = workshopMapNonOverlappingLabelIndexes(ordered.map(({ label }) => {
    const bounds = label.getBoundingClientRect();
    return {
      bottom: bounds.bottom,
      left: bounds.left,
      right: bounds.right,
      top: bounds.top
    };
  }));
  ordered.forEach(({ label }, index) => {
    if (visible.has(index)) return;
    label.classList.add("is-collision-hidden");
    label.dataset.collisionHidden = "true";
  });
}

function workshopMapLabelBoundsIntersect(
  left: WorkshopMapLabelBounds,
  right: WorkshopMapLabelBounds,
  padding: number
): boolean {
  return !(
    left.right + padding <= right.left
    || right.right + padding <= left.left
    || left.bottom + padding <= right.top
    || right.bottom + padding <= left.top
  );
}
