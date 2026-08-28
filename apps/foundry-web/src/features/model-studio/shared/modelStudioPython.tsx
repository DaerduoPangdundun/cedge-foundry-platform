import type { ReactNode } from "react";
import type { ModelStudioModelVersionRecord } from "#shared";
import { modelInputRid } from "./modelStudioFormat";

export function pythonTransformSnippet(version: ModelStudioModelVersionRecord): string {
  const inputColumns = version.inputSchema.map((field) => `        "${field.id}",`).join("\n");
  return `from transforms.api import (
    Input,
    Output,
    transform,
    LightweightInput,
    LightweightOutput,
)
from palantir_models.models import ModelAdapter
from palantir_models.transforms import ModelInput

# Configuration for sidecar resources
NUM_CPUS = 1
MEMORY_GB = 8
NUM_GPUS = None

@transform.using(
    output_df_dataset_output=Output(
        "<output_folder_path>/output_df"
    ),
    input_df_dataset_input=Input(
        "<input_folder_path>/input_df"
    ),
    model_input=ModelInput(
        "${modelInputRid(version)}",
        # Run the model as a container sidecar containing the exact Python dependencies
        # for this model, including the logic in your adapter class.
        use_sidecar=True,
        sidecar_resources={"cpus": NUM_CPUS, "memory_gb": MEMORY_GB, "gpus": NUM_GPUS},
        # Optionally pin to a model version. If unset, the model used in this build
        # will be the latest available on the build's branch.
        # version="<model_version_id>",
    ),
)
def my_transform(
    input_df_dataset_input: LightweightInput,
    output_df_dataset_output: LightweightOutput,
    model_input: ModelAdapter,
):
    input_df = input_df_dataset_input.pandas([
${inputColumns}
    ])
    predictions = model_input.transform(input_df)
    output_df_dataset_output.write_pandas(predictions)`;
}

export function renderPythonLine(line: string): ReactNode[] {
  if (!line.trim()) return ["\u00a0"];
  const tokens = line.split(/(\s+|[(),:=])/g).filter((token) => token.length);
  return tokens.map((token, index) => (
    <span className={pythonTokenClass(token)} key={`${index}-${token}`}>
      {token}
    </span>
  ));
}

function pythonTokenClass(text: string): string {
  if (/^(from|import|def|return|None)$/.test(text)) return "kw";
  if (/^(Input|Output|ModelInput|LightweightInput|LightweightOutput|ModelAdapter)$/.test(text)) return "type";
  if (text.startsWith("\"") || text.startsWith("'")) return "string";
  if (/^#/.test(text)) return "comment";
  return "";
}
