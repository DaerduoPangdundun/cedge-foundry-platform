// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { CreateObjectTypeProperty } from "../../../shared/types";
import { useCreateObjectTypePropertiesState } from "./useCreateObjectTypePropertiesState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
});

describe("useCreateObjectTypePropertiesState", () => {
  it("keeps primary and title selections attached when a selected property is renamed", () => {
    const hook = renderHook(() => useCreateObjectTypePropertiesState());
    const properties = createProperties();

    act(() => {
      hook.current.resetProperties(properties, "Part Number", "Part Number");
    });
    act(() => {
      hook.current.updateProperty(0, { id: "Part Number Updated" });
    });

    expect(hook.current.properties[0]).toMatchObject({
      id: "Part Number Updated",
      label: "Part Number Updated"
    });
    expect(hook.current.primaryKeyId).toBe("Part Number Updated");
    expect(hook.current.titlePropertyId).toBe("Part Number Updated");
  });

  it("falls back primary key but clears title when the selected property is removed", () => {
    const hook = renderHook(() => useCreateObjectTypePropertiesState());
    const properties = createProperties();

    act(() => {
      hook.current.resetProperties(properties, "Part Number", "Owner");
    });
    act(() => {
      hook.current.removeProperty(1);
    });

    expect(hook.current.properties.map((property) => property.id)).toEqual(["Part Number"]);
    expect(hook.current.primaryKeyId).toBe("Part Number");
    expect(hook.current.titlePropertyId).toBe("");

    act(() => {
      hook.current.resetProperties(properties, "Part Number", "Part Number");
    });
    act(() => {
      hook.current.removeProperty(0);
    });

    expect(hook.current.properties.map((property) => property.id)).toEqual(["Owner"]);
    expect(hook.current.primaryKeyId).toBe("Owner");
    expect(hook.current.titlePropertyId).toBe("");
  });

  it("detects duplicate normalized property ids without normalizing the edited ids", () => {
    const hook = renderHook(() => useCreateObjectTypePropertiesState());

    act(() => {
      hook.current.resetProperties([
        property("Part Number"),
        property("Part_Number")
      ], "Part Number", "Part_Number");
    });

    expect(hook.current.properties.map((item) => item.id)).toEqual(["Part Number", "Part_Number"]);
    expect(hook.current.hasDuplicatePropertyIds).toBe(true);
  });

  it("does not mark manually added properties as datasource-backed", () => {
    const hook = renderHook(() => useCreateObjectTypePropertiesState());

    act(() => {
      hook.current.addProperty();
    });

    expect(hook.current.properties[1]).toMatchObject({
      id: "New property 1",
      required: false
    });
    expect(hook.current.properties[1].sourceField).toBeUndefined();

    act(() => {
      hook.current.addProperty();
    });
    expect(hook.current.properties[2]).toMatchObject({
      id: "New property 2",
      required: false
    });
  });

  it("excludes unsupported key types and clears selections when a property becomes ineligible", () => {
    const hook = renderHook(() => useCreateObjectTypePropertiesState());

    act(() => {
      hook.current.resetProperties([
        property("Identifier"),
        { ...property("Embedding"), type: "vector" },
        { ...property("Payload"), type: "object" },
        { ...property("Tags"), type: "array" }
      ], "Identifier", "Identifier");
    });

    expect(hook.current.primaryKeyOptions.map((item) => item.id)).toEqual(["Identifier"]);
    expect(hook.current.titleKeyOptions.map((item) => item.id)).toEqual(["Identifier"]);

    act(() => {
      hook.current.updateProperty(0, { type: "vector" });
    });

    expect(hook.current.primaryKeyId).toBe("");
    expect(hook.current.titlePropertyId).toBe("");
    expect(hook.current.hasPrimaryKeyProperty).toBe(false);
    expect(hook.current.hasTitleProperty).toBe(false);
  });
});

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

function createProperties(): CreateObjectTypeProperty[] {
  return [
    property("Part Number", true),
    property("Owner")
  ];
}

function property(id: string, required = false): CreateObjectTypeProperty {
  return {
    id,
    label: id,
    required,
    sourceField: id.toLowerCase().replaceAll(" ", "_"),
    type: "string"
  };
}
