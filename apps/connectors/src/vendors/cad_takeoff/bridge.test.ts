import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCadBridgeProcessDispatch } from "./bridge.js";

const nodePath = process.execPath;

function inlineScript(code: string): string[] {
  // "--" stops node from parsing the trailing bridge flag as its own option.
  return ["-e", code, "--"];
}

describe("cad bridge process dispatch", () => {
  it("parses a successful JSON response and pipes the request on stdin", async () => {
    const dispatch = createCadBridgeProcessDispatch({
      pythonPath: nodePath,
      pythonArgs: inlineScript(
        "let raw='';process.stdin.on('data',(c)=>raw+=c).on('end',()=>{const r=JSON.parse(raw);process.stdout.write(JSON.stringify({ok:true,operation:r.operation,echo:r.file}))})"
      ),
      bridgePath: "--json-rpc",
      timeoutMs: 15_000
    });
    const response = await dispatch({
      operation: "inspect",
      sourceRoot: "s",
      artifactRoot: "a",
      file: "一层.dxf"
    });
    assert.equal(response.ok, true);
    assert.equal(response.operation, "inspect");
    assert.equal((response as unknown as { echo: string }).echo, "一层.dxf");
  });

  it("rejects non-JSON stdout with exit code zero", async () => {
    const dispatch = createCadBridgeProcessDispatch({
      pythonPath: nodePath,
      pythonArgs: inlineScript("process.stdout.write('not json')"),
      bridgePath: "--json-rpc",
      timeoutMs: 15_000
    });
    await assert.rejects(
      dispatch({ operation: "probe", sourceRoot: "s", artifactRoot: "a" }),
      /did not return valid JSON|not json/
    );
  });

  it("surfaces stderr when the bridge exits non-zero", async () => {
    const dispatch = createCadBridgeProcessDispatch({
      pythonPath: nodePath,
      pythonArgs: inlineScript("process.stderr.write('boom: bad drawing');process.exit(3)"),
      bridgePath: "--json-rpc",
      timeoutMs: 15_000
    });
    await assert.rejects(
      dispatch({ operation: "extract", sourceRoot: "s", artifactRoot: "a" }),
      /boom: bad drawing/
    );
  });

  it("kills the bridge when output exceeds the configured byte cap", async () => {
    const dispatch = createCadBridgeProcessDispatch({
      pythonPath: nodePath,
      pythonArgs: inlineScript(
        "process.stdout.write('x'.repeat(64 * 1024));setInterval(()=>{},1000)"
      ),
      bridgePath: "--json-rpc",
      timeoutMs: 15_000,
      maxOutputBytes: 4 * 1024
    });
    await assert.rejects(
      dispatch({ operation: "preview", sourceRoot: "s", artifactRoot: "a" }),
      /output exceeded 4096 bytes/
    );
  });

  it("kills the bridge when the timeout elapses", async () => {
    const dispatch = createCadBridgeProcessDispatch({
      pythonPath: nodePath,
      pythonArgs: inlineScript("setTimeout(()=>process.exit(0),60_000)"),
      bridgePath: "--json-rpc",
      timeoutMs: 1_000
    });
    const started = Date.now();
    await assert.rejects(
      dispatch({ operation: "probe", sourceRoot: "s", artifactRoot: "a" }),
      /timed out after 1000 ms/
    );
    assert.ok(Date.now() - started < 30_000, "timeout kill should complete well before the 60s child sleep");
  });

  it("rejects when the interpreter cannot start", async () => {
    const dispatch = createCadBridgeProcessDispatch({
      pythonPath: "definitely-not-a-real-interpreter",
      bridgePath: "--json-rpc",
      timeoutMs: 15_000
    });
    await assert.rejects(
      dispatch({ operation: "probe", sourceRoot: "s", artifactRoot: "a" })
    );
  });

  it("serializes bridge processes when maxConcurrentProcesses is 1", async () => {
    const dispatch = createCadBridgeProcessDispatch({
      pythonPath: nodePath,
      pythonArgs: inlineScript(
        "setTimeout(()=>process.stdout.write(JSON.stringify({ok:true})),250)"
      ),
      bridgePath: "--json-rpc",
      timeoutMs: 15_000,
      maxConcurrentProcesses: 1
    });
    const startedAt = Date.now();
    const responses = await Promise.all([
      dispatch({ operation: "probe", sourceRoot: "s", artifactRoot: "a" }),
      dispatch({ operation: "probe", sourceRoot: "s", artifactRoot: "a" })
    ]);
    const wallMs = Date.now() - startedAt;
    assert.equal(responses.every((response) => response.ok === true), true);
    // Two sequential runs cost 2×(interpreter startup + 250 ms timer); allow
    // generous headroom for slow process spawns on loaded workstations/CI.
    assert.ok(wallMs >= 700, `serialized invocations must not overlap (wall=${wallMs}ms)`);
  });

  it("lets independent bridges overlap when the concurrency limit allows it", async () => {
    const dispatch = createCadBridgeProcessDispatch({
      pythonPath: nodePath,
      pythonArgs: inlineScript(
        "setTimeout(()=>process.stdout.write(JSON.stringify({ok:true})),250)"
      ),
      bridgePath: "--json-rpc",
      timeoutMs: 15_000,
      maxConcurrentProcesses: 4
    });
    const startedAt = Date.now();
    const responses = await Promise.all([
      dispatch({ operation: "probe", sourceRoot: "s", artifactRoot: "a" }),
      dispatch({ operation: "probe", sourceRoot: "s", artifactRoot: "a" })
    ]);
    const wallMs = Date.now() - startedAt;
    assert.equal(responses.every((response) => response.ok === true), true);
    // Overlapped runs cost one startup plus one timer (~450 ms idle), but
    // interpreter spawns on a busy host can take several hundred extra
    // milliseconds; anything below the serialized floor (~1400 ms) proves the
    // two processes ran concurrently.
    assert.ok(wallMs < 1_100, `concurrent invocations should overlap (wall=${wallMs}ms)`);
  });
});
