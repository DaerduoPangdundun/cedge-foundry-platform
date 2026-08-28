import { Duplex } from "node:stream";
import type {
  DataConnectionNetworkEgressPolicy,
  DataConnectionSourceEgressBinding,
  DataConnectionSourceEgressDestination,
  DataConnectionSourceEgressProtocol
} from "#shared/data-connection";
import { assertDataConnectionNetworkEgress } from "#shared/data-connection";
import {
  platformDataConnectionAgentProxyHub,
  type DataConnectionAgentProxyHub
} from "./agent_proxy_hub.js";

export interface DataConnectionSourceNetworkRoute {
  sourceId: string;
  policy: DataConnectionNetworkEgressPolicy;
  binding: DataConnectionSourceEgressBinding;
  destination: DataConnectionSourceEgressDestination;
}

export function dataConnectionSourceNetworkRoute(input: {
  sourceId: string;
  url: string | undefined;
  policy: DataConnectionNetworkEgressPolicy | null | undefined;
  allowedProtocols: DataConnectionSourceEgressProtocol[];
  attachedAt?: string;
  attachedBy?: string;
}): DataConnectionSourceNetworkRoute | null {
  if (!input.url?.trim() || !input.policy) return null;
  const destination = sourceDestination(input.url, input.allowedProtocols);
  if (!destination) return null;
  const binding: DataConnectionSourceEgressBinding = {
    kind: "data_connection_source_egress_binding",
    sourceId: input.sourceId,
    policyId: input.policy.policyId,
    destination,
    attachedAt: input.attachedAt ?? new Date().toISOString(),
    ...(input.attachedBy ? { attachedBy: input.attachedBy } : {})
  };
  assertDataConnectionNetworkEgress({ policy: input.policy, binding, destination });
  return { sourceId: input.sourceId, policy: input.policy, binding, destination };
}

export function dataConnectionNetworkEgressPolicyFromJson(
  value: string | undefined
): DataConnectionNetworkEgressPolicy | undefined {
  if (!value?.trim()) return undefined;
  try {
    const policy = JSON.parse(value) as DataConnectionNetworkEgressPolicy;
    if (policy.kind !== "data_connection_network_egress_policy"
      || !policy.policyId?.trim()
      || (policy.mode !== "direct_egress" && policy.mode !== "agent_proxy")
      || !["pending", "active", "paused", "revoked"].includes(policy.status)
      || !policy.address?.value?.trim()
      || !["dns", "ip", "cidr"].includes(policy.address.type)
      || !Number.isInteger(policy.ports?.from)
      || !Number.isInteger(policy.ports?.to)
      || !Array.isArray(policy.protocols)
      || !Array.isArray(policy.agentIds)) return undefined;
    return policy;
  } catch {
    return undefined;
  }
}

export function createDataConnectionAgentProxySocket(input: {
  connectorId: string;
  route: DataConnectionSourceNetworkRoute;
  signal?: AbortSignal;
  hub?: DataConnectionAgentProxyHub;
}): Duplex {
  return new LazyAgentProxySocket(
    input.hub ?? platformDataConnectionAgentProxyHub,
    input.connectorId,
    input.route,
    input.signal
  );
}

class LazyAgentProxySocket extends Duplex {
  private upstream?: Duplex;
  private opening?: Promise<Duplex>;
  private timeout?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly hub: DataConnectionAgentProxyHub,
    private readonly connectorId: string,
    private readonly route: DataConnectionSourceNetworkRoute,
    private readonly signal?: AbortSignal
  ) {
    super();
  }

  connect(_port?: number, _host?: string, callback?: () => void): this {
    if (!this.opening) {
      this.opening = this.hub.openTunnel({
        sourceId: this.route.sourceId,
        connectorId: this.connectorId,
        policy: this.route.policy,
        binding: this.route.binding,
        destination: this.route.destination,
        signal: this.signal
      });
      this.opening.then((upstream) => {
        if (this.destroyed) {
          upstream.destroy();
          return;
        }
        this.upstream = upstream;
        upstream.on("data", (chunk) => {
          if (!this.push(chunk)) upstream.pause();
        });
        upstream.once("end", () => this.push(null));
        upstream.once("close", () => this.push(null));
        upstream.once("error", (error) => this.destroy(error));
        this.emit("connect");
        callback?.();
      }, (error) => this.destroy(error));
    }
    return this;
  }

  setNoDelay(_noDelay = true): this { return this; }
  setKeepAlive(_enable = false, _initialDelay = 0): this { return this; }
  ref(): this { return this; }
  unref(): this { return this; }

  setTimeout(timeoutMs: number, callback?: () => void): this {
    if (this.timeout) clearTimeout(this.timeout);
    if (timeoutMs > 0) {
      this.timeout = setTimeout(() => {
        this.emit("timeout");
        callback?.();
      }, timeoutMs);
      this.timeout.unref?.();
    }
    return this;
  }

  override _read(): void {
    this.upstream?.resume();
  }

  override _write(chunk: Buffer | string, encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    const write = (upstream: Duplex) => upstream.write(chunk, encoding, callback);
    if (this.upstream) {
      write(this.upstream);
      return;
    }
    if (!this.opening) this.connect();
    this.opening!.then((upstream) => {
      if (this.destroyed) {
        callback(new Error("Agent proxy socket was closed before the tunnel opened."));
        return;
      }
      write(upstream);
    }, callback);
  }

  override _final(callback: (error?: Error | null) => void): void {
    if (this.timeout) clearTimeout(this.timeout);
    if (this.upstream) this.upstream.end(callback);
    else callback();
  }

  override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    if (this.timeout) clearTimeout(this.timeout);
    this.upstream?.destroy(error ?? undefined);
    callback(error);
  }
}

function sourceDestination(
  value: string,
  allowedProtocols: DataConnectionSourceEgressProtocol[]
): DataConnectionSourceEgressDestination | null {
  try {
    const parsed = new URL(value);
    const protocol = parsed.protocol.replace(/:$/, "") as DataConnectionSourceEgressProtocol;
    if (!allowedProtocols.includes(protocol) || !parsed.hostname) return null;
    const port = parsed.port
      ? Number.parseInt(parsed.port, 10)
      : protocol === "http"
        ? 80
        : protocol === "https"
          ? 443
          : protocol === "redis" || protocol === "rediss"
            ? 6379
            : 5432;
    if (!Number.isInteger(port) || port < 1 || port > 65_535) return null;
    return { protocol, hostname: parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, ""), port };
  } catch {
    return null;
  }
}
