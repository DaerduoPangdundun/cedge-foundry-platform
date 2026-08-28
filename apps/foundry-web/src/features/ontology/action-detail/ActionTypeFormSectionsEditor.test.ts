import { describe, expect, it } from "vitest";
import type { ActionParameter } from "../../../shared/types";
import { unknownActionFormParameterIds } from "./ActionTypeFormSectionsEditor";

describe("ActionTypeFormSectionsEditor", () => {
  it("keeps historical section and condition parameter references visible for repair", () => {
    const parameters = [{ id: "known", label: "Known" }] as ActionParameter[];
    expect(unknownActionFormParameterIds(
      ["known", "removed", "removed", "legacy"],
      parameters
    )).toEqual(["removed", "legacy"]);
  });
});
