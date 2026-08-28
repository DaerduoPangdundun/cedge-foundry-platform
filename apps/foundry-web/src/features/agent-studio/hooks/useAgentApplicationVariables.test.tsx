// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";

import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { useAgentApplicationVariables } from "./useAgentApplicationVariables";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useAgentApplicationVariables", () => {
  it("creates multiple variables of the same kind for multi-object applications", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    let state: ReturnType<typeof useAgentApplicationVariables> | undefined;

    function Harness() {
      state = useAgentApplicationVariables({
        currentProjectId: "project-one",
        getCurrentBinding: () => null,
        projectRequiredMessage: "Project required",
        setAgentNotice: () => undefined
      });
      return null;
    }

    act(() => root.render(createElement(I18nProvider, {
      value: createI18n("zh-CN"),
      children: createElement(Harness)
    })));

    act(() => state?.openApplicationVariable("objectSet"));
    const firstVariableId = state?.agentVariables[0]?.variableId;
    act(() => state?.openApplicationVariable("objectSet"));

    expect(state?.agentVariables).toHaveLength(2);
    expect(state?.agentVariables.map((variable) => variable.kind)).toEqual(["objectSet", "objectSet"]);
    expect(state?.agentVariables[1]?.variableId).not.toBe(firstVariableId);
    expect(state?.activeApplicationVariableId).toBe(state?.agentVariables[1]?.variableId);
    expect(state?.objectTypePickerOpen).toBe(true);

    act(() => root.unmount());
    host.remove();
  });
});
