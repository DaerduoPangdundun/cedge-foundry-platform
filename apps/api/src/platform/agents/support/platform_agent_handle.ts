export type PlatformAgentHandleState = "idle" | "running" | "disposed";

export interface PlatformAgentDriverContext<TScope, TResumeState> {
  readonly scope: Readonly<TScope>;
  readonly signal: AbortSignal;
  readonly resumeState?: Readonly<TResumeState>;
}

export interface PlatformAgentDriver<TMessage, TResult, TScope, TResumeState = never> {
  readonly id: string;
  initialize?(context: {
    scope: Readonly<TScope>;
    mode: "create" | "resume";
    resumeState?: Readonly<TResumeState>;
  }): void | Promise<void>;
  send(
    message: Readonly<TMessage>,
    context: PlatformAgentDriverContext<TScope, TResumeState>
  ): TResult | Promise<TResult>;
  dispose?(): void | Promise<void>;
}

export interface PlatformAgentHandle<TMessage, TResult> {
  readonly driverId: string;
  readonly state: PlatformAgentHandleState;
  send(message: TMessage): Promise<TResult>;
  cancel(reason?: unknown): boolean;
  whenIdle(): Promise<void>;
  dispose(): Promise<void>;
}

export interface PlatformAgentHandleOptions<TMessage, TResult, TScope, TResumeState = never> {
  scope: TScope;
  driver: PlatformAgentDriver<TMessage, TResult, TScope, TResumeState>;
  resumeState?: TResumeState;
}

function immutableClone<T>(value: T): Readonly<T> {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new Error("Agent Handle input must be lossless JSON");
  return deepFreeze(JSON.parse(serialized) as T);
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
  return value;
}

async function openPlatformAgentHandle<TMessage, TResult, TScope, TResumeState>(
  options: PlatformAgentHandleOptions<TMessage, TResult, TScope, TResumeState>,
  mode: "create" | "resume"
): Promise<PlatformAgentHandle<TMessage, TResult>> {
  const driverId = options.driver.id.trim();
  if (!driverId) throw new Error("Agent Driver id is required");
  const scope = immutableClone(options.scope);
  const resumeState = options.resumeState === undefined ? undefined : immutableClone(options.resumeState);
  await options.driver.initialize?.({
    scope,
    mode,
    ...(resumeState !== undefined ? { resumeState } : {})
  });

  let state: PlatformAgentHandleState = "idle";
  let activeController: AbortController | undefined;
  let idlePromise: Promise<void> = Promise.resolve();
  let resolveIdle: (() => void) | undefined;
  let disposePromise: Promise<void> | undefined;

  const handle: PlatformAgentHandle<TMessage, TResult> = {
    driverId,
    get state() {
      return state;
    },
    send: async (message) => {
      if (state === "disposed") throw new Error("Agent Handle is disposed");
      if (state === "running") throw new Error("Agent Handle already has an active send");
      state = "running";
      activeController = new AbortController();
      idlePromise = new Promise<void>((resolve) => {
        resolveIdle = resolve;
      });
      try {
        return await options.driver.send(immutableClone(message), {
          scope,
          signal: activeController.signal,
          ...(resumeState !== undefined ? { resumeState } : {})
        });
      } finally {
        activeController = undefined;
        if (handle.state !== "disposed") state = "idle";
        resolveIdle?.();
        resolveIdle = undefined;
      }
    },
    cancel: (reason) => {
      if (!activeController || activeController.signal.aborted) return false;
      activeController.abort(reason ?? new Error("Agent Handle send canceled"));
      return true;
    },
    whenIdle: async () => {
      await idlePromise;
    },
    dispose: async () => {
      if (disposePromise) return disposePromise;
      state = "disposed";
      activeController?.abort(new Error("Agent Handle disposed"));
      disposePromise = (async () => {
        await idlePromise;
        await options.driver.dispose?.();
      })();
      return disposePromise;
    }
  };
  return handle;
}

export function createPlatformAgentHandle<TMessage, TResult, TScope, TResumeState = never>(
  options: Omit<PlatformAgentHandleOptions<TMessage, TResult, TScope, TResumeState>, "resumeState">
): Promise<PlatformAgentHandle<TMessage, TResult>> {
  return openPlatformAgentHandle(options, "create");
}

export function resumePlatformAgentHandle<TMessage, TResult, TScope, TResumeState>(
  options: PlatformAgentHandleOptions<TMessage, TResult, TScope, TResumeState> & { resumeState: TResumeState }
): Promise<PlatformAgentHandle<TMessage, TResult>> {
  return openPlatformAgentHandle(options, "resume");
}
