/** Existing model naming boundary, in JavaScript UTF-16 code units. */
export const CAD_MODEL_OBJECT_NAME_MAX_LENGTH = 160;
/** Preserve the existing trim/slice policy, including code-unit boundaries. */
export function cadNormalizeModelObjectName(name: string): string {
  return name.trim().slice(0, CAD_MODEL_OBJECT_NAME_MAX_LENGTH);
}

/** Copy suffixes share the stored UTF-16 budget without splitting a valid pair. */
export function cadSuffixModelObjectName(name: string, index: number): string {
  if (!Number.isSafeInteger(index) || index < 1) throw new RangeError('Invalid object name suffix index.');
  const suffix = `.${String(index).padStart(3, '0')}`;
  const base = cadNormalizeModelObjectName(name);
  let end = Math.min(base.length, CAD_MODEL_OBJECT_NAME_MAX_LENGTH - suffix.length);
  if (end > 0 && end < base.length) {
    const previous = base.charCodeAt(end - 1), next = base.charCodeAt(end);
    if (previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) end--;
  }
  return base.slice(0, end) + suffix;
}


/** Clip the CAD UTF-16 budget without cutting an existing surrogate pair. */
function cadClipObjectName(name: string, length: number): string {
  let end = Math.min(name.length, length);
  if (end > 0 && end < name.length) {
    const previous = name.charCodeAt(end - 1);
    const next = name.charCodeAt(end);
    if (previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) end--;
  }
  return name.slice(0, end);
}

function cadObjectNameParts(name: string): {base: string; number: number} {
  const dot = name.lastIndexOf('.');
  const digits = name.slice(dot + 1);
  if (dot >= 0 && /^[0-9]+$/.test(digits)) {
    const number = Number(digits);
    // Blender's terminal-number parser uses a signed 32-bit integer.
    if (number <= 2147483647) return {base: name.slice(0, dot), number};
  }
  return {base: name, number: 0};
}

/**
 * Allocate an Object-ID-style name without modifying the caller's reservations.
 * Explicit unused spellings survive; collisions share numeric slots (.1 / .001).
 * CAD uses a pair-safe 160 UTF-16 budget and retains the generated numeric suffix.
 */
export function cadUniqueModelObjectName(
  preferred: string,
  usedNames: ReadonlySet<string>,
  fallback = 'Object',
): string {
  const initial = cadClipObjectName(preferred.trim() || fallback.trim() || 'Object', CAD_MODEL_OBJECT_NAME_MAX_LENGTH);
  if (!usedNames.has(initial)) return initial;

  const namespaces = new Map<string, Set<number>>();
  for (const name of usedNames) {
    const {base, number} = cadObjectNameParts(name);
    let numbers = namespaces.get(base);
    if (!numbers) {
      numbers = new Set<number>();
      namespaces.set(base, numbers);
    }
    numbers.add(number);
  }

  const originalBase = cadObjectNameParts(initial).base;
  let base = originalBase;
  let stemIndex = 0;
  for (;;) {
    const numbers = namespaces.get(base);
    let number = 1;
    while (number <= 1023 && numbers?.has(number)) number++;
    if (number > 1023 && numbers) {
      let maximum = 0;
      for (const occupied of numbers) {
        if (occupied <= 999999999) maximum = Math.max(maximum, occupied);
      }
      number = maximum + 1;
    }
    if (number > 999999999) {
      // A saturated numeric namespace gets a fresh deterministic stem.
      const extension = `_${String(++stemIndex).padStart(3, '0')}`;
      base = cadClipObjectName(originalBase, CAD_MODEL_OBJECT_NAME_MAX_LENGTH - extension.length - 4) + extension;
      continue;
    }
    const suffix = `.${String(number).padStart(3, '0')}`;
    const clipped = cadClipObjectName(base, CAD_MODEL_OBJECT_NAME_MAX_LENGTH - suffix.length);
    if (clipped !== base) {
      // Clipping changes the namespace; reserve against its existing suffixes too.
      base = clipped;
      continue;
    }
    return base + suffix;
  }
}
