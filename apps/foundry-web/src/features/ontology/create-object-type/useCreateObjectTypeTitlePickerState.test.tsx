// @vitest-environment happy-dom

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { CreateObjectTypeProperty } from "../../../shared/types";
import { useCreateObjectTypeTitlePickerState } from "./useCreateObjectTypeTitlePickerState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const propertyOptions: CreateObjectTypeProperty[] = [
  property("Part Number"),
  property("Owner"),
  property("Updated At", "datetime")
];
const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
});

describe("useCreateObjectTypeTitlePickerState", () => {
  it("resets search on open, filters options, and closes after selecting a title property", () => {
    const hook = renderHook(() => useTitlePickerHarness());

    act(() => {
      hook.current.updateTitlePropertyQuery("owner");
    });
    expect(hook.current.titlePropertyOptions.map((item) => item.id)).toEqual(["Owner"]);
    expect(hook.current.previewTitleProperty?.id).toBe("Part Number");

    act(() => {
      hook.current.openTitlePicker();
    });
    expect(hook.current.titlePickerOpen).toBe(true);
    expect(hook.current.titlePropertyQuery).toBe("");
    expect(hook.current.titlePropertyOptions.map((item) => item.id)).toEqual(["Part Number", "Owner", "Updated At"]);
    expect(hook.current.previewTitleProperty?.id).toBe("Part Number");

    act(() => {
      hook.current.updateTitlePropertyQuery("updated");
    });
    expect(hook.current.titlePropertyOptions.map((item) => item.id)).toEqual(["Updated At"]);

    act(() => {
      hook.current.selectTitleProperty("Updated At");
    });
    expect(hook.current.titlePropertyId).toBe("Updated At");
    expect(hook.current.titlePickerOpen).toBe(false);
    expect(hook.current.previewTitleProperty?.id).toBe("Updated At");
  });

  it("closes the picker on outside pointer and escape key events", () => {
    const hook = renderHook(() => useTitlePickerHarness());

    act(() => {
      hook.current.openTitlePicker();
    });
    expect(hook.current.titlePickerOpen).toBe(true);

    act(() => {
      document.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(hook.current.titlePickerOpen).toBe(false);

    act(() => {
      hook.current.openTitlePicker();
    });
    expect(hook.current.titlePickerOpen).toBe(true);

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(hook.current.titlePickerOpen).toBe(false);
  });
});

function useTitlePickerHarness() {
  const [titlePropertyId, setTitlePropertyId] = useState("Part Number");
  const selectedTitleProperty = propertyOptions.find((property) => property.id === titlePropertyId);
  const picker = useCreateObjectTypeTitlePickerState({
    onTitlePropertyIdChange: setTitlePropertyId,
    propertyOptions,
    selectedTitleProperty,
    titlePropertyId
  });

  return {
    ...picker,
    titlePropertyId
  };
}

function renderHook<T>(useHook: () => T): HookResult<T> {
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  let current: T | undefined;

  function TestComponent() {
    current = useHook();
    return null;
  }

  act(() => {
    root.render(<TestComponent />);
  });

  const hook = {
    get current() {
      if (current === undefined) throw new Error("Hook result was read before render.");
      return current;
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  };
  mountedHooks.push(hook);
  return hook;
}

function property(id: string, type = "string"): CreateObjectTypeProperty {
  return {
    id,
    label: id,
    required: false,
    sourceField: id.toLowerCase().replaceAll(" ", "_"),
    type
  };
}
