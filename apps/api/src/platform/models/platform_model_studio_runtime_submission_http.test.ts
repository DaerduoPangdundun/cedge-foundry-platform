import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MODEL_STUDIO_RUNTIME_MAX_RESPONSE_BYTES,
  createFetchModelStudioRuntimeClient
} from "./platform_model_studio_runtime_submission.js";

describe("Model Studio runtime transport", () => {
  it("sets deadlines on submission and status requests", async () => {
    const signals: Array<AbortSignal | null | undefined> = [];
    const redirects: Array<RequestRedirect | undefined> = [];
    const requestHeaders: Headers[] = [];
    const client = createFetchModelStudioRuntimeClient(async (input, init) => {
      signals.push(init?.signal);
      redirects.push(init?.redirect);
      requestHeaders.push(new Headers(init?.headers));
      const url = String(input);
      if (url.endsWith("/v1/runtime")) {
        return Response.json({ runtime: { executionMode: "training_worker", trainingExecutionSupported: true, frameworks: ["sklearn"] } });
      }
      return Response.json({
        ok: true,
        job: {
          jobId: url.endsWith("/v1/train") ? "runtime-one" : "runtime-two",
          status: url.endsWith("/v1/train") ? "running" : "succeeded",
          artifactDigest: url.endsWith("/v1/train") ? undefined : "b".repeat(64),
          datasetEvidence: url.endsWith("/v1/train") ? undefined : {
            input: { projectId: "project-one", resourceId: "training-v1", fileId: "training.csv", sha256: "c".repeat(64) },
            evaluation: { projectId: "project-one", resourceId: "evaluation-v1", fileId: "evaluation.csv", sha256: "d".repeat(64) }
          },
          metrics: url.endsWith("/v1/train") ? [] : [{ id: "accuracy", label: "Accuracy", value: 0.9, direction: "higher_is_better" }]
        }
      });
    });
    const payload = {
      jobId: "job-one",
      name: "Training",
      taskType: "classification" as const,
      framework: "sklearn" as const,
      inputDataset: {
        datasetId: "dataset-one",
        sourceId: "dataset-one",
        projectId: "project-one",
        resourceId: "dataset-one",
        resourceType: "upload-files" as const,
        name: "Dataset One",
        path: "/projects/project-one/model-studio/dataset-one",
        schema: [{ id: "value", label: "Value", type: "double" as const, required: true }]
      },
      targetColumn: "label",
      featureColumns: ["value"],
      trainSplit: 0.8,
      validationSplit: 0.2,
      actor: "model-user"
    };

    assert.deepEqual(await client.getRuntime("https://runtime.test"), {
      executionMode: "training_worker",
      trainingExecutionSupported: true,
      liveInferenceSupported: false,
      frameworks: ["sklearn"]
    });
    assert.equal((await client.submitTrainingJob("https://runtime.test", payload)).runtimeJobId, "runtime-one");
    const runtimeStatus = await client.getTrainingJob("https://runtime.test", "runtime-two");
    assert.equal(runtimeStatus.status, "succeeded");
    assert.equal(runtimeStatus.artifactDigest, "b".repeat(64));
    assert.equal(runtimeStatus.datasetEvidence?.evaluation?.resourceId, "evaluation-v1");
    assert.deepEqual(runtimeStatus.metrics, [{ id: "accuracy", label: "Accuracy", value: 0.9, direction: "higher_is_better" }]);
    assert.equal(signals.length, 3);
    assert.equal(signals.every((signal) => signal instanceof AbortSignal), true);
    assert.deepEqual(redirects, ["error", "error", "error"]);
    assert.equal(requestHeaders[0]?.get("idempotency-key"), null);
    assert.equal(requestHeaders[1]?.get("idempotency-key"), "model-studio-training:job-one");
    assert.equal(requestHeaders[2]?.get("idempotency-key"), null);
  });

  it("rejects oversized runtime responses before buffering them", async () => {
    const client = createFetchModelStudioRuntimeClient(async () => new Response("{}", {
      status: 200,
      headers: { "content-length": String(MODEL_STUDIO_RUNTIME_MAX_RESPONSE_BYTES + 1) }
    }));

    await assert.rejects(
      client.getTrainingJob("https://runtime.test", "runtime-one"),
      new RegExp(`exceeded ${MODEL_STUDIO_RUNTIME_MAX_RESPONSE_BYTES} bytes`)
    );
  });

  it("rejects unsafe runtime endpoints before sending credentials", async () => {
    let requests = 0;
    const client = createFetchModelStudioRuntimeClient(async () => {
      requests += 1;
      return Response.json({ runtime: {} });
    });

    await assert.rejects(client.getRuntime("http://runtime.example.test"), /requires HTTPS/i);
    await assert.rejects(client.getRuntime("https://user:secret@runtime.example.test"), /must not embed credentials/i);
    await assert.rejects(client.getRuntime("https://runtime.example.test?token=misconfigured"), /query, or fragment/i);
    assert.equal(requests, 0);

    await client.getRuntime("http://model-runtime:8801");
    assert.equal(requests, 1);
  });
});
