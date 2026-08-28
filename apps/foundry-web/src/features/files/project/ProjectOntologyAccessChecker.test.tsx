import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { PlatformProjectOntologyAccessResponse } from "../../../shared/types";

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children }: { children?: ReactNode }) => <button>{children}</button>,
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  HTMLSelect: ({ children }: { children?: ReactNode }) => <select>{children}</select>,
  Icon: ({ icon }: { icon: string }) => <span>{icon}</span>,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

vi.mock("../../../i18n/context", () => ({
  useI18n: () => ({ locale: "en-US", t: (key: string) => key })
}));
vi.mock("../../../shared/api", () => ({ apiGet: vi.fn() }));

import { ProjectOntologyAccessChecker } from "./ProjectOntologyAccessChecker";
import { ontologyResourceOptionLabel } from "./ontologyAccessPresentation";

describe("ProjectOntologyAccessChecker", () => {
  it("renders every ontology capability and the two authorization factors", () => {
    const html = renderToStaticMarkup(
      <ProjectOntologyAccessChecker
        busy={false}
        notice={null}
        projectId="project-one"
        principalId="user-one"
        principals={[result.principal]}
        result={result}
        onCheck={() => undefined}
        onPrincipalChange={() => undefined}
      />
    );

    expect(html).toContain("user-one");
    expect(html).toContain("ontology-editors");
    expect(html.match(/class="project-ontology-access-decision /g)).toHaveLength(4);
    expect(html).toContain("files.projectOntologyAccessReason.allowed_by_dual_grant");
    expect(html).toContain("files.projectOntologyAccessReason.missing_account_permission");
    expect(html).toContain("files.accountPermissionFactor");
    expect(html).toContain("files.projectCapabilityFactor");
  });

  it("explains resource access with localized capability, reason, and contributing factors", () => {
    const resourceResult: PlatformProjectOntologyAccessResponse = {
      ...result,
      resourceAccess: {
        resourceKind: "object_type",
        resourceId: "SensitiveAsset",
        inheritance: "restricted",
        effectiveCapabilities: ["view"],
        decisions: [{
          capability: "view",
          allowed: true,
          projectAllowed: true,
          resourceCapability: true,
          resourceCapabilityPrincipalIds: ["ontology-editors"],
          reason: "allowed_by_resource_grant"
        }, {
          capability: "ontology.edit",
          allowed: false,
          projectAllowed: true,
          resourceCapability: false,
          resourceCapabilityPrincipalIds: [],
          reason: "missing_resource_capability"
        }]
      }
    };
    const html = renderToStaticMarkup(
      <ProjectOntologyAccessChecker
        busy={false}
        notice={null}
        projectId="project-one"
        principalId="user-one"
        principals={[result.principal]}
        result={resourceResult}
        onCheck={() => undefined}
        onPrincipalChange={() => undefined}
      />
    );

    expect(html).toContain("files.ontologyResourceKind.objectType");
    expect(html).toContain("files.ontologyResourceCapability.view");
    expect(html).toContain("files.ontologyResourceAccessReason.allowed_by_resource_grant");
    expect(html).toContain("files.ontologyResourceAccessReason.missing_resource_capability");
    expect(html).toContain("files.projectAccessFactor");
    expect(html).toContain("files.resourceCapabilityFactor");
    expect(html).toContain("files.ontologyResourceCapability.edit");
    expect(html).not.toContain(">allowed_by_resource_grant<");
    expect(html).not.toContain("project: true");
  });

  it("disambiguates duplicate resource names without exposing full opaque ids", () => {
    const resources = [{
      resourceKind: "data_source" as const,
      resourceId: "data-source-project-one-aaaaaaaaaa",
      label: "Mirrored dataset"
    }, {
      resourceKind: "data_source" as const,
      resourceId: "data-source-project-one-bbbbbbbbbb",
      label: "Mirrored dataset"
    }];

    expect(ontologyResourceOptionLabel(resources, resources[0]!, () => "Data Source"))
      .toBe("Data Source · Mirrored dataset · …aaaaaaaaaa");
    expect(ontologyResourceOptionLabel([resources[0]!], resources[0]!, () => "Data Source"))
      .toBe("Data Source · Mirrored dataset");
  });
});

const result: PlatformProjectOntologyAccessResponse = {
  ok: true,
  kind: "platform_project_ontology_access",
  generatedAt: "2026-08-11T00:00:00.000Z",
  projectId: "project-one",
  principal: {
    principalId: "user-one",
    principalType: "user",
    displayName: "User One",
    status: "active",
    groups: ["ontology-editors"],
    permissions: ["ontology.edit"]
  },
  projectRole: "member",
  matchedMemberPrincipalIds: ["ontology-editors"],
  platformAdmin: false,
  effectiveCapabilities: ["ontology.edit"],
  decisions: [
    decision("ontology.edit", true, true, true, "allowed_by_dual_grant"),
    decision("ontology.review", false, false, true, "missing_account_permission"),
    decision("ontology.publish", false, true, false, "missing_project_capability"),
    decision("ontology.object-security.manage", false, false, false, "missing_account_permission")
  ]
};

function decision(
  capability: PlatformProjectOntologyAccessResponse["decisions"][number]["capability"],
  allowed: boolean,
  accountPermission: boolean,
  projectCapability: boolean,
  reason: PlatformProjectOntologyAccessResponse["decisions"][number]["reason"]
): PlatformProjectOntologyAccessResponse["decisions"][number] {
  return {
    capability,
    allowed,
    accountPermission,
    projectCapability,
    projectCapabilityPrincipalIds: projectCapability ? ["ontology-editors"] : [],
    reason
  };
}
