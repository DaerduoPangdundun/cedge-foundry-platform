import { describe, expect, it, vi } from "vitest";
import { FoundryRuntimeRequestCoordinator } from "./foundryRuntimeRequestCoordinator";

type Dependency = "ontology" | "dataConnection";

describe("FoundryRuntimeRequestCoordinator", () => {
  it("deduplicates a dependency inside one request scope", async () => {
    const coordinator = new FoundryRuntimeRequestCoordinator<Dependency>();
    let release: (() => void) | undefined;
    const load = vi.fn(() => new Promise<void>((resolve) => {
      release = resolve;
    }));

    const first = coordinator.run("scope:ontology", "scope", "ontology", load);
    const second = coordinator.run("scope:ontology", "scope", "ontology", load);
    await Promise.resolve();

    expect(second).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
    expect(coordinator.has("scope:ontology")).toBe(true);

    release?.();
    await first;
    expect(coordinator.size).toBe(0);
  });

  it("aborts dependencies that are no longer required by the active section", async () => {
    const coordinator = new FoundryRuntimeRequestCoordinator<Dependency>();
    let ontologySignal: AbortSignal | undefined;
    let dataConnectionSignal: AbortSignal | undefined;
    const pending = (capture: (signal: AbortSignal) => void) => (signal: AbortSignal) => {
      capture(signal);
      return new Promise<void>(() => undefined);
    };

    void coordinator.run("scope:ontology", "scope", "ontology", pending((signal) => {
      ontologySignal = signal;
    }));
    void coordinator.run("scope:data", "scope", "dataConnection", pending((signal) => {
      dataConnectionSignal = signal;
    }));
    await Promise.resolve();

    coordinator.retainOnly("scope", ["dataConnection"]);

    expect(ontologySignal?.aborted).toBe(true);
    expect(dataConnectionSignal?.aborted).toBe(false);
    expect(coordinator.has("scope:ontology")).toBe(false);
    expect(coordinator.has("scope:data")).toBe(true);
  });

  it("aborts all requests from a superseded project or branch scope", async () => {
    const coordinator = new FoundryRuntimeRequestCoordinator<Dependency>();
    let signal: AbortSignal | undefined;
    void coordinator.run("old:ontology", "old", "ontology", async (nextSignal) => {
      signal = nextSignal;
      await new Promise<void>(() => undefined);
    });
    await Promise.resolve();

    coordinator.retainOnly("new", ["ontology"]);

    expect(signal?.aborted).toBe(true);
    expect(coordinator.size).toBe(0);
  });
});
