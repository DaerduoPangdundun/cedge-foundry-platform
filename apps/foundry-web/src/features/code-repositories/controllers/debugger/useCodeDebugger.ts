import { useEffect, useMemo, useState } from "react";
import type {
  CodeDebugBreakpoint,
  CodeDebugCommand,
  CodeDebugSession
} from "../../../../shared/types";
import { useVisibilityAwarePolling } from "../../../../shared/useVisibilityAwarePolling";
import type { CodeProjectQueryContext } from "../../domain/codeUtils";
import {
  commandCodeDebugSession,
  evaluateCodeDebugSession,
  loadCodeDebugSession,
  startCodeDebugSession
} from "../../clients/debugger/codeDebugClient";

export function useCodeDebugger({
  defaultPortfolio,
  projectContext,
  repoId
}: {
  defaultPortfolio: string;
  projectContext: CodeProjectQueryContext["projectContext"];
  repoId: string;
}) {
  const storageKey = `foundry-code-debug-breakpoints:${repoId}`;
  const [breakpoints, setBreakpoints] = useState<CodeDebugBreakpoint[]>(() => readBreakpoints(storageKey));
  const [session, setSession] = useState<CodeDebugSession | null>(null);
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [consoleExpression, setConsoleExpression] = useState("");
  const [consoleResults, setConsoleResults] = useState<string[]>([]);
  const [functionEntrypoint, setFunctionEntrypoint] = useState<string | null>(null);
  const [functionName, setFunctionName] = useState("default");
  const [functionInput, setFunctionInput] = useState("{}");
  const [busy, setBusy] = useState(false);
  const [debugEnabled, setDebugEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const context = useMemo(() => ({ defaultPortfolio, projectContext }), [defaultPortfolio, projectContext]);

  useEffect(() => {
    window.localStorage.setItem(storageKey, JSON.stringify(breakpoints));
  }, [breakpoints, storageKey]);

  const sessionId = session?.sessionId;
  const sessionTerminal = !session || ["completed", "failed", "stopped"].includes(session.status);
  useVisibilityAwarePolling({
    enabled: Boolean(sessionId) && !sessionTerminal && !busy,
    intervalMs: 150,
    requestKey: sessionId,
    poll: async (signal) => {
      if (!sessionId) return;
      const next = await loadCodeDebugSession(sessionId, context, signal);
      setSession(next);
      setSelectedFrameId((current) => next.frames.length && !next.frames.some((frame) => frame.frameId === current)
        ? next.frames[0].frameId
        : current);
    },
    onError: (reason) => setError(reason instanceof Error ? reason.message : String(reason))
  });

  function toggleBreakpoint(path: string, line: number) {
    const normalized = path.replaceAll("\\", "/");
    setBreakpoints((current) => {
      const exists = current.some((item) => item.path === normalized && item.line === line);
      return exists
        ? current.filter((item) => item.path !== normalized || item.line !== line)
        : [...current, { path: normalized, line }].sort((left, right) =>
            left.path.localeCompare(right.path) || left.line - right.line
          );
    });
  }

  async function start(testPath: string, testName: string) {
    setBusy(true);
    setError(null);
    setConsoleResults([]);
    try {
      const next = await startCodeDebugSession(repoId, context, {
        testPath,
        testName,
        breakpoints
      });
      setSession(next);
      setSelectedFrameId(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to start Function debugger.");
    } finally {
      setBusy(false);
    }
  }

  function openFunctionLauncher(entrypoint: string) {
    setSession(null);
    setFunctionEntrypoint(entrypoint);
    setError(null);
  }

  async function startFunction() {
    if (!functionEntrypoint) return;
    setBusy(true);
    setError(null);
    setConsoleResults([]);
    try {
      const input = JSON.parse(functionInput) as unknown;
      const next = await startCodeDebugSession(repoId, context, {
        mode: "function",
        entrypoint: functionEntrypoint,
        functionName: functionName.trim() || "default",
        input,
        breakpoints
      });
      setSession(next);
      setSelectedFrameId(null);
      setFunctionEntrypoint(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to start Function live debugger.");
    } finally {
      setBusy(false);
    }
  }

  async function command(commandValue: CodeDebugCommand) {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const next = await commandCodeDebugSession(session.sessionId, context, commandValue);
      setSession(next);
      if (commandValue === "removeBreakpoints") setBreakpoints([]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Debugger command failed.");
    } finally {
      setBusy(false);
    }
  }

  async function evaluate() {
    const expression = consoleExpression.trim();
    if (!session || !expression) return;
    setBusy(true);
    setError(null);
    try {
      const response = await evaluateCodeDebugSession(
        session.sessionId,
        context,
        expression,
        selectedFrameId ?? undefined
      );
      const rendered = response.result.value !== undefined
        ? JSON.stringify(response.result.value)
        : response.result.description ?? response.result.type;
      setConsoleResults((current) => [...current, `> ${expression}`, rendered]);
      setConsoleExpression("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Debugger expression failed.");
    } finally {
      setBusy(false);
    }
  }

  return {
    breakpoints,
    busy,
    command,
    consoleExpression,
    consoleResults,
    debugEnabled,
    error,
    evaluate,
    functionEntrypoint,
    functionInput,
    functionName,
    openFunctionLauncher,
    selectedFrameId,
    session,
    setConsoleExpression,
    setDebugEnabled,
    setFunctionInput,
    setFunctionName,
    setSelectedFrameId,
    start,
    startFunction,
    toggleBreakpoint
  };
}

function readBreakpoints(key: string): CodeDebugBreakpoint[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const value = item as Record<string, unknown>;
      return typeof value.path === "string" && Number.isInteger(value.line) && Number(value.line) > 0
        ? [{ path: value.path, line: Number(value.line) }]
        : [];
    });
  } catch {
    return [];
  }
}
