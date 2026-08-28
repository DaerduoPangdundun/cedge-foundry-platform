import http from "node:http";
import process from "node:process";

const port = Number(process.argv.find((value) => value.startsWith("--port="))?.split("=")[1] ?? "8898");
const timeoutMs = Number(process.argv.find((value) => value.startsWith("--timeout-ms="))?.split("=")[1] ?? "30000");
const server = http.createServer((request, response) => {
  if (request.method !== "POST" || request.url !== "/fleet") {
    response.writeHead(404).end();
    return;
  }
  let body = "";
  request.setEncoding("utf8");
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    const forbidden = ["workerId", "leaseId", "runId", "jobId", "observationId"].filter((token) => body.includes(token));
    const lines = body.trim().split("\n").filter(Boolean);
    const names = lines.map((line) => line.split(/[ {]/, 1)[0]);
    const nameCounts = Object.fromEntries(Array.from(new Set(names)).sort().map((name) => [name, names.filter((candidate) => candidate === name).length]));
    const valid = forbidden.length === 0 && lines.length === 51 && lines.at(-1) === "# EOF";
    response.writeHead(valid ? 202 : 422).end();
    process.stdout.write(`${JSON.stringify({
      ok: valid,
      kind: "mock_simulation_worker_fleet_metrics_sink",
      lineCount: lines.length,
      forbidden,
      nameCounts
    })}\n`);
    server.close();
  });
});

server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`${JSON.stringify({ ready: true, port })}\n`);
});
setTimeout(() => {
  process.stderr.write("mock fleet metrics sink timed out\n");
  server.close();
  process.exitCode = 1;
}, timeoutMs).unref();
