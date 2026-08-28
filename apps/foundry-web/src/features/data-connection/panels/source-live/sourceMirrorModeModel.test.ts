import { describe, expect, it } from "vitest";
import { createI18n } from "../../../../i18n";
import { connectorTransactionTypeText, sourceMirrorModeText } from "./sourceMirrorModeModel";

describe("source mirror mode labels", () => {
  const i18n = createI18n("en-US");

  it("distinguishes connector-specific APPEND semantics", () => {
    expect(connectorTransactionTypeText(i18n, "windchill-wrs", "append"))
      .toBe("Incremental upsert (APPEND)");
    expect(connectorTransactionTypeText(i18n, "postgresql", "append"))
      .toBe("CDC (APPEND)");
    expect(connectorTransactionTypeText(i18n, "rest-api", "append"))
      .toBe("Append (APPEND)");
  });

  it("keeps snapshot and recorded mirror modes explicit", () => {
    expect(connectorTransactionTypeText(i18n, "windchill-wrs", "snapshot"))
      .toBe("Snapshot (SNAPSHOT)");
    expect(sourceMirrorModeText(i18n, "incremental"))
      .toBe("Incremental upsert (APPEND)");
    expect(sourceMirrorModeText(i18n, "cdc")).toBe("CDC");
  });
});
