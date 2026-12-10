import { useEffect, useState } from "react";

export function readOverviewPinnedApplications(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string"))].slice(0, 100) : [];
  } catch { return []; }
}

export function useOverviewApplicationPreferences(key: string) {
  const [pinned, setPinned] = useState(() => readOverviewPinnedApplications(key));
  const [editing, setEditing] = useState(false);
  useEffect(() => { setPinned(readOverviewPinnedApplications(key)); setEditing(false); }, [key]);
  function save(ids: string[]) {
    setPinned(ids);
    try { localStorage.setItem(key, JSON.stringify(ids)); } catch { /* Keep usable in private browsing. */ }
  }
  return {
    pinned, editing, setEditing,
    togglePin: (id: string) => save(pinned.includes(id) ? pinned.filter((item) => item !== id) : [...pinned, id]),
    movePin: (id: string, direction: -1 | 1) => {
      const index = pinned.indexOf(id), target = index + direction;
      if (index < 0 || target < 0 || target >= pinned.length) return;
      const next = [...pinned];
      [next[index], next[target]] = [next[target]!, next[index]!];
      save(next);
    }
  };
}
