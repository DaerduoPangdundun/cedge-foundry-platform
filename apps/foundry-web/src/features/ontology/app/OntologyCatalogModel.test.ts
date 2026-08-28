import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { LinkType, OntologyCodeRepository } from "../../../shared/types";
import { ontologyCodeRepositoryEntries, ontologyLinkEntries } from "./OntologyCatalogModel";

describe("OntologyCatalogModel localization", () => {
  it("localizes link cardinality instead of exposing storage enum values", () => {
    const link = {
      id: "movement-vessel",
      label: "Movement vessel",
      description: "Movement to vessel",
      from: "Movement",
      to: "Vessel",
      cardinality: "many_to_one",
      dataSources: [],
      resolverTools: [],
      implemented: true
    } as LinkType;

    expect(ontologyLinkEntries([link], createI18n("zh-CN"))[0]?.stats[0]).toBe("多对一");
    expect(ontologyLinkEntries([link], createI18n("en-US"))[0]?.stats[0]).toBe("Many-to-one");
  });

  it("localizes Ontology as Code statistics and detail labels", () => {
    const repository: OntologyCodeRepository = {
      id: "operations-ontology",
      apiName: "operationsOntology",
      label: "Operations ontology",
      description: "Governed ontology definitions.",
      repositoryId: "operations",
      branch: "main",
      source: "code_repository",
      filePaths: ["src/ontology.ts", "src/actions.ts"],
      ontologyImports: {
        objectTypeIds: [],
        linkTypeIds: [],
        interfaceIds: []
      },
      status: "ready"
    };

    const [entry] = ontologyCodeRepositoryEntries([repository], createI18n("zh-CN"));

    expect(entry?.stats).toContain("2 个文件");
    expect(entry?.detailRows?.map((row) => row.label)).toEqual([
      "API 名称",
      "仓库 ID",
      "分支",
      "导入",
      "文件路径"
    ]);
  });
});
