import { spawn } from "node:child_process";
import {cadDwgProducerEnvironment} from "./bridge_dwg_producer_environment.js";
import { cadExecutionContext, cadExecutionRemainingMs, watchCadChild } from "./bridge_execution.js";

export class CadCommandTerminationError extends Error {
  constructor(message: string, readonly signal: NodeJS.Signals | null, readonly interrupted: boolean, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "CadCommandTerminationError";
  }
}

/** No inference of OOM or file corruption: only observed termination/interruption. */
export function cadCommandMustNotFallback(error: unknown): boolean {
  return error instanceof CadCommandTerminationError && (error.interrupted ||
    error.signal !== null && ["SIGKILL", "SIGTERM", "SIGINT", "SIGHUP", "SIGQUIT"].includes(error.signal));
}

export function runCadCommand(
  command: string,
  args: string[],
  timeoutMs: number,
  maxOutputBytes: number
): Promise<string[]> {
  return new Promise((resolveCommand, reject) => {
    const request = cadExecutionContext.getStore() ?? { operation: "probe" as const, sourceRoot: "", artifactRoot: "" };
    cadExecutionRemainingMs(request);
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env:cadDwgProducerEnvironment() });
    let terminationSignal: NodeJS.Signals | null = null;
    child.once("exit", (_code, signal) => { terminationSignal = signal; });
    const output: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      execution.dispose();
      callback();
    };
    const collect = (chunk: Buffer | string) => {
      if (settled || execution.stopped()) return;
      const buffer = Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > maxOutputBytes) {
        execution.stop(new Error(`CAD conversion output exceeded ${maxOutputBytes} bytes.`));
        return;
      }
      output.push(buffer);
    };
    const execution = watchCadChild(child, request, timeoutMs, (error) => finish(() => reject(
      new CadCommandTerminationError(error.message, terminationSignal, true, error))));
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.once("error", (error) => finish(() => reject(error)));
    child.once("close", (code, signal) => finish(() => {
      const text = Buffer.concat(output).toString("utf8").trim();
      if (signal !== null) {
        reject(new CadCommandTerminationError(`CAD conversion terminated by ${signal}.`, signal, false));
        return;
      }
      if (code !== 0) {
        reject(new Error(text || `CAD conversion exited with code ${code}.`));
        return;
      }
      resolveCommand(text ? text.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean) : []);
    }));
  });
}
