import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import { dataConnectionText } from "./dataConnectionI18n";

describe("dataConnectionText", () => {
  it("localizes live PostgreSQL discovery evidence with its table count", () => {
    const zh = createI18n("zh-CN");

    expect(dataConnectionText(zh, "Connector runtime is reachable; 417 table(s) are discoverable."))
      .toBe("连接器运行时可访问；可发现 417 张表。");
  });

  it("localizes live Windchill coverage evidence without hiding the endpoint", () => {
    const zh = createI18n("zh-CN");

    expect(dataConnectionText(
      zh,
      "Connected to http://windchill.example/Windchill/servlet/odata; WRS metadata coverage verified for 6 domains."
    )).toBe("已连接 http://windchill.example/Windchill/servlet/odata；已验证 6 个 WRS 域的元数据覆盖。");
  });

  it("localizes configured credential-boundary evidence", () => {
    const zh = createI18n("zh-CN");

    expect(dataConnectionText(zh, "Credential metadata is configured in the platform secret boundary."))
      .toBe("凭据元数据已在平台密钥边界中配置。");
  });

  it("localizes configured PostgreSQL snapshot sync labels", () => {
    const zh = createI18n("zh-CN");

    expect(dataConnectionText(zh, "PostgreSQL Runtime Closure table snapshots"))
      .toBe("PostgreSQL Runtime Closure 表快照");
    expect(dataConnectionText(zh, "Governed PostgreSQL table snapshots"))
      .toBe("受治理的 PostgreSQL 表快照");
  });

  it("localizes the project sync-contract schedule gate", () => {
    const zh = createI18n("zh-CN");

    expect(dataConnectionText(
      zh,
      "Data Connection sync contract is not persisted for this project; configure and save the sync contract before creating or running a schedule."
    )).toBe("创建或运行计划前，请先保存项目同步契约。");
  });

  it("localizes the explicit project-scope schedule gate", () => {
    const zh = createI18n("zh-CN");

    expect(dataConnectionText(
      zh,
      "Data Connection sync schedules require an explicit project scope for configured Sources before creating or running a schedule."
    )).toBe("创建或运行配置来源的同步计划前，必须明确指定项目范围。");
  });
});
