import { spawn } from "node:child_process";

export const DEFAULT_BOUNDED_COMMAND_TIMEOUT_MS = 15 * 60 * 1_000;
export const DEFAULT_BOUNDED_COMMAND_OUTPUT_BYTES = 16 * 1024 * 1024;

function terminateProcessTree(child) {
  if (!Number.isInteger(child.pid) || child.pid <= 0) {
    child.kill();
    return;
  }
  if (process.platform === "win32") {
    const killer = spawn("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
      stdio: "ignore",
      windowsHide: true
    });
    killer.on("error", () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    });
    killer.unref();
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill();
  }
}

/**
 * Run one evidence command without allowing a stalled child or log flood to
 * consume the long-running controller. stdout and stderr share one byte budget.
 */
export async function runBoundedChildCommand(command, args, options = {}) {
  return await new Promise((resolve) => {
    const useWindowsCmd = process.platform === "win32" && command.endsWith(".cmd");
    const resolvedCommand = useWindowsCmd ? process.env.ComSpec ?? "cmd.exe" : command;
    const resolvedArgs = useWindowsCmd ? ["/d", "/s", "/c", command, ...args] : args;
    const child = spawn(resolvedCommand, resolvedArgs, {
      cwd: options.cwd ?? process.cwd(),
      env: options.env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32"
    });
    const timeoutMs = Math.max(
      1,
      Math.floor(options.timeoutMs ?? DEFAULT_BOUNDED_COMMAND_TIMEOUT_MS)
    );
    const maxOutputBytes = Math.max(
      1,
      Math.floor(options.maxOutputBytes ?? DEFAULT_BOUNDED_COMMAND_OUTPUT_BYTES)
    );
    const stdoutChunks = [];
    const stderrChunks = [];
    let capturedOutputBytes = 0;
    let timedOut = false;
    let outputLimitExceeded = false;
    let guardFailed = false;
    let guardError;
    let guardRunning = false;
    let settled = false;
    const terminate = () => {
      if (child.exitCode === null && child.signalCode === null) terminateProcessTree(child);
    };
    const collect = (target, chunk) => {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      const remaining = Math.max(0, maxOutputBytes - capturedOutputBytes);
      if (remaining > 0) {
        const accepted = bytes.subarray(0, remaining);
        target.push(accepted);
        capturedOutputBytes += accepted.length;
      }
      if (bytes.length > remaining && !outputLimitExceeded) {
        outputLimitExceeded = true;
        terminate();
      }
    };
    child.stdout.on("data", (chunk) => collect(stdoutChunks, chunk));
    child.stderr.on("data", (chunk) => collect(stderrChunks, chunk));
    const timer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);
    timer.unref?.();
    const guardIntervalMs = Math.max(10, Math.floor(options.guardIntervalMs ?? 60_000));
    const guardTimer = typeof options.guardFn === "function"
      ? setInterval(async () => {
          if (settled || guardRunning || guardFailed) return;
          guardRunning = true;
          try {
            const result = await options.guardFn();
            if (result === false) throw new Error("bounded child process guard rejected the running command");
          } catch (error) {
            guardFailed = true;
            guardError = error instanceof Error ? error.message : String(error);
            terminate();
          } finally {
            guardRunning = false;
          }
        }, guardIntervalMs)
      : undefined;
    guardTimer?.unref?.();

    const clearControlTimers = () => {
      clearTimeout(timer);
      if (guardTimer) clearInterval(guardTimer);
    };

    child.on("close", (exitCode) => {
      if (settled) return;
      settled = true;
      clearControlTimers();
      const stdout = Buffer.concat(stdoutChunks).toString("utf8");
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      let parsed;
      let parseError;
      if (options.parseOutput) {
        try {
          parsed = options.parseOutput(stdout);
        } catch (error) {
          parseError = error instanceof Error ? error.message : String(error);
        }
      }
      resolve({
        command,
        args,
        exitCode: timedOut || outputLimitExceeded || guardFailed ? 1 : exitCode ?? 1,
        stdout,
        stderr,
        capturedOutputBytes,
        maxOutputBytes,
        timedOut,
        outputLimitExceeded,
        guardFailed,
        guardError,
        parsed,
        parseError
      });
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearControlTimers();
      resolve({
        command,
        args,
        exitCode: 1,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        capturedOutputBytes,
        maxOutputBytes,
        timedOut,
        outputLimitExceeded,
        guardFailed,
        guardError,
        error: error.message
      });
    });
  });
}
