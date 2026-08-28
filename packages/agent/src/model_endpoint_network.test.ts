import assert from "node:assert/strict";
import test from "node:test";
import {
  ensureDirectConnectionForLocalModelEndpoint,
  isLocalModelEndpoint
} from "./model_endpoint_network.js";

test("identifies local and private model endpoints", () => {
  for (const endpoint of [
    "http://localhost:8000/v1",
    "http://model-runtime:8801/v1",
    "http://10.20.30.40/v1",
    "http://127.0.0.1:8000/v1",
    "http://169.254.10.20/v1",
    "http://172.16.0.1/v1",
    "http://172.31.255.254/v1",
    "http://192.168.71.69:8000/v1",
    "http://[::1]:8000/v1",
    "http://[fd00::1]:8000/v1",
    "http://inference.internal/v1",
    "http://inference.local/v1"
  ]) {
    assert.equal(isLocalModelEndpoint(endpoint), true, endpoint);
  }
});

test("keeps public and malformed model endpoints on the configured proxy path", () => {
  for (const endpoint of [
    "https://api.deepseek.com/v1",
    "https://api.openai.com/v1",
    "http://172.15.0.1/v1",
    "http://172.32.0.1/v1",
    "not-a-url"
  ]) {
    assert.equal(isLocalModelEndpoint(endpoint), false, endpoint);
  }
});

test("adds only a local model host to both proxy bypass environment variables", () => {
  const previousNoProxy = process.env.NO_PROXY;
  const previousLowerNoProxy = process.env.no_proxy;
  try {
    process.env.NO_PROXY = "localhost,127.0.0.1";
    process.env.no_proxy = process.env.NO_PROXY;

    assert.equal(ensureDirectConnectionForLocalModelEndpoint("http://192.168.71.69:8000/v1"), true);
    assert.equal(process.env.NO_PROXY, "localhost,127.0.0.1,192.168.71.69");
    assert.equal(process.env.no_proxy, process.env.NO_PROXY);

    assert.equal(ensureDirectConnectionForLocalModelEndpoint("http://192.168.71.69:9000/v1"), true);
    assert.equal(process.env.NO_PROXY, "localhost,127.0.0.1,192.168.71.69");

    assert.equal(ensureDirectConnectionForLocalModelEndpoint("https://api.deepseek.com/v1"), false);
    assert.equal(process.env.NO_PROXY, "localhost,127.0.0.1,192.168.71.69");
  } finally {
    if (previousNoProxy === undefined) delete process.env.NO_PROXY;
    else process.env.NO_PROXY = previousNoProxy;
    if (process.platform !== "win32") {
      if (previousLowerNoProxy === undefined) delete process.env.no_proxy;
      else process.env.no_proxy = previousLowerNoProxy;
    }
  }
});
