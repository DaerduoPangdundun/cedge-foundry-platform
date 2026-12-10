import { useEffect, useRef, useState } from "react";
import type { PlatformFreeApplicationSourceResponse } from "#shared/applications";
import { apiGet } from "../../../shared/api";

/** Refresh clean editors; never replace an unsaved buffer with an external edit. */
export function useFreeApplicationSourceSync(input: {
  path: string; source: PlatformFreeApplicationSourceResponse | null; dirty: boolean; busy: boolean;
  applySource: (value: PlatformFreeApplicationSourceResponse) => void;
}) {
  const current = useRef(input);
  current.current = input;
  const [outdated, setOutdated] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    let active = true, checking = false;
    const controller = new AbortController();
    setOutdated(false);
    async function refresh() {
      const start = current.current;
      if (!active || checking || !start.source || start.busy || document.visibilityState === "hidden") return;
      checking = true;
      try {
        const revision = await apiGet<{ resourceUpdatedAt: string }>(input.path + "&revisionOnly=true", { retry: false, dedupe: false, signal: controller.signal });
        const state = current.current;
        if (!active || state.path !== input.path || revision.resourceUpdatedAt === state.source?.resourceUpdatedAt) return;
        if (state.dirty || state.busy) { setOutdated(true); return; }
        const fresh = await apiGet<PlatformFreeApplicationSourceResponse>(input.path, { retry: false, dedupe: false, signal: controller.signal });
        const latest = current.current;
        if (!active || latest.path !== input.path) return;
        if (latest.dirty || latest.busy) { setOutdated(true); return; }
        latest.applySource(fresh);
        setOutdated(false);
      } catch {
        // A temporary disconnected editor keeps its loaded source and buffers.
      } finally { checking = false; }
    }
    const onUpdate = (event: MessageEvent | Event) => {
      if (!("data" in event) || event.data?.path === input.path) void refresh();
    };
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel("foundry-free-application-source");
      channel.current.addEventListener("message", onUpdate);
    }
    const timer = window.setInterval(() => void refresh(), 3000);
    window.addEventListener("focus", onUpdate);
    document.addEventListener("visibilitychange", onUpdate);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onUpdate);
      document.removeEventListener("visibilitychange", onUpdate);
      channel.current?.close();
      channel.current = null;
    };
  }, [input.path]);
  useEffect(() => { setOutdated(false); }, [input.source?.resourceUpdatedAt]);
  return { outdated, announceSave: () => channel.current?.postMessage({ path: input.path }) };
}
