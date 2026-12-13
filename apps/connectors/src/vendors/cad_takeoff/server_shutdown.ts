import type {ServerResponse} from "node:http";

/** An HTTP response may finish before its handler releases its native resources. */
export function createCadRequestDrain() {
  const pending = new Map<ServerResponse, Promise<void>>();
  let closing: Promise<void> | undefined;
  return {
    async run(response: ServerResponse, invoke: () => Promise<void>) {
      if (closing) {
        response.writeHead(503, {Connection: "close", "Retry-After": "1"});
        response.end();
        return;
      }
      const job = Promise.resolve().then(invoke);
      pending.set(response, job);
      try {await job;} finally {pending.delete(response);}
    },
    close(stopListening: () => Promise<void>, release: Array<() => Promise<void> | undefined>) {
      return closing ??= Promise.resolve().then(async () => {
        // Stop new sockets first. Keep each admitted request's sources and native
        // workers alive until both the HTTP exchange and its handler have settled.
        const stopped = stopListening();
        for (const response of pending.keys()) {
          if (!response.headersSent && !response.destroyed) response.setHeader("Connection", "close");
        }
        const [listener] = await Promise.allSettled([stopped, ...pending.values()]);
        const cleanup = await Promise.allSettled(release.map(close => Promise.resolve().then(close)));
        const failure = [listener, ...cleanup].find(result => result.status === "rejected");
        if (failure?.status === "rejected") throw failure.reason;
      });
    }
  };
}

/** Only the executable owns process listeners. A second signal cannot cut a drain short. */
export function installCadShutdownHandlers(startup: Promise<{close(): Promise<void>}>) {
  let shutdown: Promise<void> | undefined;
  const stop = () => {
    shutdown ??= startup.then(service => service.close()).catch(() => {
      console.error("[cad-takeoff] graceful shutdown failed");
      process.exitCode = 1;
    });
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
