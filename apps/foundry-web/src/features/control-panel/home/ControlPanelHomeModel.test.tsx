import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { controlPanelSettingGroups } from "./ControlPanelHomeModel";

describe("controlPanelSettingGroups", () => {
  it("includes the read-only simulation planning entry in data settings", () => {
    const onOpenSimulationPlanning = vi.fn();
    const onOpenSessionManagement = vi.fn();
    const onOpenOrganizationPermissions = vi.fn();
    const groups = controlPanelSettingGroups({
      aipEnabled: true,
      defaultModelName: "gpt-test",
      enabledModelCount: 1,
      i18n: createI18n("en-US"),
      modules: [],
      onNavigate: vi.fn(),
      onOpenActionRegistry: vi.fn(),
      onOpenAipSettings: vi.fn(),
      onOpenAuditLog: vi.fn(),
      onOpenAuthentication: vi.fn(),
      onOpenSessionManagement,
      onOpenCodeWorkbook: vi.fn(),
      onOpenContentSecurityPolicy: vi.fn(),
      onOpenContactInformation: vi.fn(),
      onOpenDataConnection: vi.fn(),
      onOpenEmailSettings: vi.fn(),
      onOpenFoundrySuite: vi.fn(),
      onOpenGovernance: vi.fn(),
      onOpenLogicGovernance: vi.fn(),
      onOpenLongTurnMemory: vi.fn(),
      onOpenModelingObjective: vi.fn(),
      onOpenNetworkEgress: vi.fn(),
      onOpenObjectDatabases: vi.fn(),
      onOpenOrganizationPermissions,
      onOpenPlatformExperience: vi.fn(),
      onOpenResourceManagement: vi.fn(),
      onOpenRegisteredModels: vi.fn(),
      onOpenServiceAccounts: vi.fn(),
      onOpenSimulationPlanning,
      onOpenToolboxRegistry: vi.fn(),
      onOpenUserActivityMetrics: vi.fn()
    });

    const dataGroup = groups.find((group) => group.id === "data");
    const simulationTask = dataGroup?.tasks.find((task) => task.id === "simulation-planning");

    expect(simulationTask).toMatchObject({
      description: "Inspect detached simulation draft readiness, runtime surfaces, and planning policy.",
      status: "Runtime",
      title: "Simulation planning"
    });

    simulationTask?.onOpen?.();
    expect(onOpenSimulationPlanning).toHaveBeenCalledTimes(1);

    const enrollmentGroup = groups.find((group) => group.id === "enrollment");
    enrollmentGroup?.tasks.find((task) => task.id === "session-management")?.onOpen?.();
    groups.find((group) => group.id === "governance")
      ?.tasks.find((task) => task.id === "organization-permissions")?.onOpen?.();
    expect(onOpenSessionManagement).toHaveBeenCalledTimes(1);
    expect(onOpenOrganizationPermissions).toHaveBeenCalledTimes(1);
  });
});
