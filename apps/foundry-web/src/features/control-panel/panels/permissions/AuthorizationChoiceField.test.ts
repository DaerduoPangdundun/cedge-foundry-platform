import { describe, expect, it } from "vitest";
import {
  authorizationChoiceDefaultText,
  authorizationChoiceGroups,
  authorizationChoiceOptionCanToggle,
  authorizationChoiceSummary,
  authorizationChoiceText,
  authorizationChoiceValues,
  authorizationChoiceVisibleOptions
} from "./AuthorizationChoiceField";

describe("AuthorizationChoiceField values", () => {
  it("normalizes comma and newline separated legacy values without duplicates", () => {
    expect(authorizationChoiceValues("operator, retired-role\noperator,  project-manager ")).toEqual([
      "operator",
      "retired-role",
      "project-manager"
    ]);
  });

  it("serializes selected Blueprint choices for existing request adapters", () => {
    expect(authorizationChoiceText(["operator", "retired-role", "operator", ""])).toBe("operator, retired-role");
  });

  it("prevents new legacy-role grants while allowing existing assignments to be removed", () => {
    const legacyRole = { id: "retired-role", label: "Retired role", assignable: false };

    expect(authorizationChoiceOptionCanToggle(legacyRole, false)).toBe(false);
    expect(authorizationChoiceOptionCanToggle(legacyRole, true)).toBe(true);
    expect(authorizationChoiceVisibleOptions([legacyRole], [])).toEqual([]);
    expect(authorizationChoiceVisibleOptions([legacyRole], ["retired-role"])).toEqual([legacyRole]);
  });

  it("groups direct permissions by backend category", () => {
    expect(authorizationChoiceGroups([
      { id: "auth.users.manage", label: "Users", category: "Platform security" },
      { id: "logic.run", label: "Run logic", category: "AIP Logic" },
      { id: "auth.audit.read", label: "Audit", category: "Platform security" }
    ])).toEqual([
      {
        category: "Platform security",
        options: [
          { id: "auth.users.manage", label: "Users", category: "Platform security" },
          { id: "auth.audit.read", label: "Audit", category: "Platform security" }
        ]
      },
      {
        category: "AIP Logic",
        options: [{ id: "logic.run", label: "Run logic", category: "AIP Logic" }]
      }
    ]);
  });

  it("derives defaults and summaries from authorization-model metadata", () => {
    const roles = [
      { id: "retired-role", label: "Retired role", assignable: false, defaultSelected: true },
      { id: "operator", label: "Platform operator", defaultSelected: true }
    ];

    expect(authorizationChoiceDefaultText(roles)).toBe("operator");
    expect(authorizationChoiceSummary(["operator", "unknown"], roles)).toBe("Platform operator, unknown");
  });
});
