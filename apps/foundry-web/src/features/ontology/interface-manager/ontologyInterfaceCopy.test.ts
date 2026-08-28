import { describe, expect, it } from "vitest";
import { interfaceCopy, interfaceStatusLabel } from "./ontologyInterfaceCopy";

describe("interface copy", () => {
  it("uses the localized product and resource names in Chinese", () => {
    const copy = interfaceCopy("zh-CN");

    expect(copy.ontologyManager).toBe("本体管理器");
    expect(copy.interfaces).toBe("接口");
    expect(copy.ontology).toBe("本体");
    expect(copy.linkConstraints).toBe("关系类型约束");
    expect(copy.actionConstraints).toBe("动作类型约束");
    expect(copy.implementationDescription).not.toMatch(/Link|Action|Ontology/);
    expect(interfaceStatusLabel("active", copy)).toBe("活跃");
  });

  it("preserves the official English terminology in English", () => {
    const copy = interfaceCopy("en-US");

    expect(copy.ontologyManager).toBe("Ontology Manager");
    expect(copy.interfaces).toBe("Interfaces");
    expect(interfaceStatusLabel("active", copy)).toBe("Active");
  });

  it("preserves an unrecognized governed status instead of inventing a label", () => {
    const copy = interfaceCopy("zh-CN");

    expect(interfaceStatusLabel("pending-review", copy)).toBe("pending-review");
    expect(interfaceStatusLabel(undefined, copy)).toBe("未知");
  });
});
