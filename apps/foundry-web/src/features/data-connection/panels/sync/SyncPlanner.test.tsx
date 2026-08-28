// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type {
  DataConnectionSourceType,
  DataConnectionSyncScheduleOperationalPolicy,
  DataConnectionSyncScheduleRecord
} from "#shared/data-connection";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { Source, Sync } from "../../domain/dataConnectionModel";
import { SyncPlanner } from "./SyncPlanner";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    children,
    disabled,
    onClick,
    text,
    title,
    type = "button"
  }: {
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    text?: ReactNode;
    title?: string;
    type?: "button" | "submit" | "reset";
  }) => createElement("button", { disabled, onClick, title, type }, text ?? children ?? title),
  Checkbox: ({
    checked,
    disabled,
    onChange
  }: {
    checked?: boolean;
    disabled?: boolean;
    onChange?: () => void;
  }) => createElement("input", { checked, disabled, onChange, type: "checkbox" }),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  HTMLSelect: ({
    children,
    disabled,
    onChange,
    value
  }: {
    children?: ReactNode;
    disabled?: boolean;
    onChange?: (event: { currentTarget: { value: string } }) => void;
    value?: number | string;
  }) => createElement("select", {
    disabled,
    onChange: (event) => onChange?.({ currentTarget: { value: (event.target as HTMLSelectElement).value } }),
    value
  }, children),
  InputGroup: ({
    disabled,
    onChange,
    placeholder,
    type,
    value
  }: {
    disabled?: boolean;
    onChange?: (event: { currentTarget: { value: string } }) => void;
    placeholder?: string;
    type?: string;
    value?: string;
  }) => createElement("input", { disabled, onInput: (event) => onChange?.({ currentTarget: { value: (event.target as HTMLInputElement).value } }), placeholder, type, value }),
  Intent: {
    DANGER: "danger",
    NONE: "none",
    PRIMARY: "primary",
    SUCCESS: "success",
    WARNING: "warning"
  },
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = null;
  container = null;
});

describe("SyncPlanner", () => {
  it("renders backend sync schedules and exposes schedule controls", () => {
    const onDrainDueSchedules = vi.fn();
    const onRunSelected = vi.fn();
    const onRemoveSchedule = vi.fn();
    const onScheduleSelected = vi.fn();
    const onScheduleIntervalChange = vi.fn();
    const onSetScheduleStatus = vi.fn();
    const sync = makeSync();
    const schedule = makeSchedule();

    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{
            selected: 1,
            runnable: 1,
            blocked: 0,
            total: 1,
            visible: 1
          }}
          isRunning={false}
          planQuery=""
          selectedSyncIds={new Set([sync.id])}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          syncScheduleBySyncId={new Map([[sync.id, schedule]])}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={onDrainDueSchedules}
          onPlanQueryChange={vi.fn()}
          onRunSelected={onRunSelected}
          onRemoveSchedule={onRemoveSchedule}
          onScheduleSelected={onScheduleSelected}
          onScheduleIntervalChange={onScheduleIntervalChange}
          onSetScheduleStatus={onSetScheduleStatus}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    const text = container?.textContent ?? "";
    expect(text).toContain("Scheduled: 1");
    expect(text).toContain("Due: 1");
    expect(text).toContain("BOM sync");
    expect(text).toContain("Incremental upsert (APPEND)");
    expect(text).toContain("Every hour");
    expect(text).toContain("Force build enabled");
    expect(text).toContain("Due now");

    clickButton("Apply schedule to selected");
    const cadence = container?.querySelector("select");
    expect(cadence?.textContent).toContain("Every 15 minutes");
    act(() => {
      if (cadence) {
        cadence.value = String(6 * 60 * 60 * 1000);
        cadence.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    clickButton("Run due schedules");
    clickButton("Run preflight");
    clickButton("Pause schedule");
    clickButton("Remove schedule");
    expect(onRemoveSchedule).not.toHaveBeenCalled();
    clickButton("Confirm remove schedule");

    expect(onScheduleSelected).toHaveBeenCalledTimes(1);
    expect(onScheduleIntervalChange).toHaveBeenCalledWith(6 * 60 * 60 * 1000);
    expect(onDrainDueSchedules).toHaveBeenCalledTimes(1);
    expect(onRunSelected).toHaveBeenCalledTimes(1);
    expect(onSetScheduleStatus).toHaveBeenCalledWith(schedule, "paused");
    expect(onRemoveSchedule).toHaveBeenCalledWith(schedule);
  });

  it("configures a persisted runtime policy using the backend schedule contract", async () => {
    const onSaveSchedulePolicy = vi.fn().mockResolvedValue(undefined);
    const sync = makeSync();
    const schedule = makeSchedule();
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 1, runnable: 1, blocked: 0, total: 1, visible: 1 }}
          isRunning={false}
          onSaveSchedulePolicy={onSaveSchedulePolicy}
          planQuery=""
          selectedSyncIds={new Set([sync.id])}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          syncScheduleBySyncId={new Map([[sync.id, schedule]])}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={vi.fn()}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleSelected={vi.fn()}
          onSetScheduleStatus={vi.fn()}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    expect(container?.textContent).toContain("Runtime policy: not configured");
    clickButton("Configure runtime policy");
    expect(container?.textContent).toContain("Ingestion semantics");
    clickButton("Save runtime policy");
    await act(async () => {
      await Promise.resolve();
    });

    expect(onSaveSchedulePolicy).toHaveBeenCalledWith(schedule, {
      ingestionSemantics: "incremental_polling",
      eventTime: { mode: "processing_time" },
      freshnessObjective: {
        kind: "internal_slo",
        maxDataAgeSeconds: 7200,
        upstreamSlaVerified: false
      },
      executionBudget: {
        maxConnectorCalls: 1000,
        maxWallClockMs: 900000
      },
      failurePolicy: {
        maxConsecutiveFailures: 3,
        initialBackoffMs: 30000,
        maxBackoffMs: 900000
      }
    } satisfies DataConnectionSyncScheduleOperationalPolicy);
  });

  it("allows a custom schedule interval within the server-supported cadence range", () => {
    const onScheduleIntervalChange = vi.fn();
    const sync = makeSync();
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 1, runnable: 1, blocked: 0, total: 1, visible: 1 }}
          isRunning={false}
          planQuery=""
          selectedSyncIds={new Set([sync.id])}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          syncScheduleBySyncId={new Map()}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={vi.fn()}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleIntervalChange={onScheduleIntervalChange}
          onScheduleSelected={vi.fn()}
          onSetScheduleStatus={vi.fn()}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    const cadence = container?.querySelector("select");
    expect(cadence?.textContent).toContain("Custom interval");
    act(() => {
      if (cadence) {
        cadence.value = "custom";
        cadence.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    const customMinutes = container?.querySelector('input[type="number"]');
    expect(customMinutes).toBeTruthy();
    act(() => {
      if (customMinutes) {
        (customMinutes as HTMLInputElement).value = "90";
        customMinutes.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    expect(onScheduleIntervalChange).toHaveBeenCalledWith(90 * 60 * 1000);
  });

  it("localizes active schedules that are not due", () => {
    const sync = makeSync();
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 0, runnable: 1, blocked: 0, total: 1, visible: 1 }}
          isRunning={false}
          planQuery=""
          selectedSyncIds={new Set()}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          syncScheduleBySyncId={new Map([[sync.id, makeSchedule({
            intervalMs: 15 * 60 * 1000,
            nextRunAt: "2099-01-01T00:00:00.000Z",
            schedule: "Every 15 minutes"
          })]])}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={vi.fn()}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleSelected={vi.fn()}
          onSetScheduleStatus={vi.fn()}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    expect(container?.textContent).toContain("Active");
    expect(container?.textContent).toContain("Every 15 minutes");
  });

  it("shows the persisted sync contract instead of treating cadence as the whole configuration", () => {
    const sync: Sync = {
      ...makeSync(),
      configuration: {
        version: 1,
        transactionType: "append",
        maximumDurationMs: 2 * 60 * 1000,
        allowSchemaChanges: false,
        timestampWithoutTimezone: {
          mode: "timestamp",
          timezone: "UTC"
        }
      }
    };
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 0, runnable: 1, blocked: 0, total: 1, visible: 1 }}
          isRunning={false}
          planQuery=""
          selectedSyncIds={new Set()}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          syncScheduleBySyncId={new Map()}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={vi.fn()}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleSelected={vi.fn()}
          onSetScheduleStatus={vi.fn()}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    const text = container?.textContent ?? "";
    expect(text).toContain("Persisted contract");
    expect(text).toContain("maximum duration 2 min");
    expect(text).toContain("schema changes blocked");
    expect(text).toContain("timestamps without timezone timestamp (UTC)");
  });

  it("marks syncs without a persisted contract as incomplete", () => {
    const sync = makeSync();
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 0, runnable: 1, blocked: 0, total: 1, visible: 1 }}
          isRunning={false}
          planQuery=""
          selectedSyncIds={new Set()}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          syncScheduleBySyncId={new Map()}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={vi.fn()}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleSelected={vi.fn()}
          onSetScheduleStatus={vi.fn()}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    expect(container?.textContent).toContain("No persisted sync contract");
  });

  it("lets an operator save the explicit sync contract", async () => {
    const onSaveSyncConfiguration = vi.fn().mockResolvedValue(undefined);
    const sync = makeSync();
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 0, runnable: 1, blocked: 0, total: 1, visible: 1 }}
          isRunning={false}
          onSaveSyncConfiguration={onSaveSyncConfiguration}
          planQuery=""
          selectedSyncIds={new Set()}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          syncScheduleBySyncId={new Map()}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={vi.fn()}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleSelected={vi.fn()}
          onSetScheduleStatus={vi.fn()}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    clickButton("Configure contract");
    const selects = [...(container?.querySelectorAll<HTMLSelectElement>(".dc-plan-contract-editor select") ?? [])];
    expect(selects).toHaveLength(2);
    act(() => {
      selects[0].value = "update";
      selects[0].dispatchEvent(new Event("change", { bubbles: true }));
      selects[1].value = "timestamp";
      selects[1].dispatchEvent(new Event("change", { bubbles: true }));
    });
    const duration = container?.querySelector<HTMLInputElement>(".dc-plan-contract-editor input") as HTMLInputElement | null;
    expect(duration).toBeTruthy();
    act(() => {
      if (duration) {
        duration.value = "120";
        duration.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    const timezone = container?.querySelector<HTMLInputElement>(".dc-plan-contract-editor input[placeholder=UTC]");
    expect(timezone).toBeTruthy();
    act(() => {
      if (timezone) {
        timezone.value = "UTC";
        timezone.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    clickButton("Save contract");
    await act(async () => {
      await Promise.resolve();
    });

    expect(onSaveSyncConfiguration).toHaveBeenCalledWith(sync, {
      version: 1,
      transactionType: "update",
      maximumDurationMs: 120_000,
      allowSchemaChanges: false,
      timestampWithoutTimezone: {
        mode: "timestamp",
        timezone: "UTC"
      }
    });
  });

  it("limits transaction choices to the connector runtime contract", () => {
    const sync = makeSync();
    const sourceType = {
      id: "windchill",
      capabilityContracts: [{
        kind: "batch_sync",
        availability: "available",
        operations: ["planSync", "runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["dataset"],
        transactionTypes: ["snapshot", "append"]
      }]
    } as unknown as DataConnectionSourceType;
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 0, runnable: 1, blocked: 0, total: 1, visible: 1 }}
          isRunning={false}
          onSaveSyncConfiguration={vi.fn().mockResolvedValue(undefined)}
          planQuery=""
          selectedSyncIds={new Set()}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          sourceTypeMap={new Map([[sourceType.id, sourceType]])}
          syncScheduleBySyncId={new Map()}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={vi.fn()}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleSelected={vi.fn()}
          onSetScheduleStatus={vi.fn()}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    clickButton("Configure contract");
    const transactionSelect = container?.querySelector<HTMLSelectElement>(".dc-plan-contract-editor select");
    expect([...(transactionSelect?.options ?? [])].map((option) => option.value)).toEqual(["snapshot", "append"]);
  });

  it("offers a resume action for paused schedules", () => {
    const sync = makeSync();
    const schedule = makeSchedule({ status: "paused", nextRunAt: "2099-01-01T00:00:00.000Z" });
    const onSetScheduleStatus = vi.fn();
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 1, runnable: 1, blocked: 0, total: 1, visible: 1 }}
          isRunning={false}
          planQuery=""
          selectedSyncIds={new Set([sync.id])}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          syncScheduleBySyncId={new Map([[sync.id, schedule]])}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={vi.fn()}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleSelected={vi.fn()}
          onSetScheduleStatus={onSetScheduleStatus}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    clickButton("Resume schedule");

    expect(onSetScheduleStatus).toHaveBeenCalledWith(schedule, "active");
  });

  it("shows an active failed schedule as waiting for retry", () => {
    const sync = makeSync();
    const schedule = makeSchedule({
      lastStatus: "blocked",
      nextRunAt: "2099-01-01T00:00:00.000Z",
      diagnostics: ["connector temporarily unavailable"]
    });
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 0, runnable: 1, blocked: 0, total: 1, visible: 1 }}
          isRunning={false}
          planQuery=""
          selectedSyncIds={new Set()}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          syncScheduleBySyncId={new Map([[sync.id, schedule]])}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={vi.fn()}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleSelected={vi.fn()}
          onSetScheduleStatus={vi.fn()}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    expect(container?.textContent).toContain("Retry scheduled");
    expect(container?.textContent).toContain("Last result: Blocked");
    expect(container?.textContent).toContain("connector temporarily unavailable");
    expect(container?.textContent).not.toContain("Active");
  });

  it("lets an operator recheck a blocked schedule without claiming a next run", () => {
    const sync = makeSync();
    const schedule = makeSchedule({
      status: "blocked",
      nextRunAt: "2099-01-01T00:00:00.000Z",
      diagnostics: ["source health is blocked"]
    });
    const onSetScheduleStatus = vi.fn();
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 0, runnable: 1, blocked: 0, total: 1, visible: 1 }}
          isRunning={false}
          planQuery=""
          selectedSyncIds={new Set()}
          sourceMap={new Map([[sync.sourceId, makeSource()]])}
          syncScheduleBySyncId={new Map([[sync.id, schedule]])}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[sync]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={vi.fn()}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleSelected={vi.fn()}
          onSetScheduleStatus={onSetScheduleStatus}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    expect(container?.textContent).toContain("source health is blocked");
    expect(container?.textContent).not.toContain("Next ");
    clickButton("Recheck schedule");
    expect(onSetScheduleStatus).toHaveBeenCalledWith(schedule, "active");
  });

  it("requires an explicit second click before scheduling multiple syncs", () => {
    const first = makeSync();
    const second = { ...makeSync(), id: "sync-2", name: "Documents sync" };
    const onScheduleSelected = vi.fn();
    const onDrainDueSchedules = vi.fn();
    const schedules = new Map([
      [first.id, makeSchedule()],
      [second.id, makeSchedule({ scheduleId: "schedule-2", syncId: second.id, syncName: second.name })]
    ]);
    renderPlanner(
      <I18nProvider value={createI18n("en-US")}>
        <SyncPlanner
          counts={{ selected: 2, runnable: 2, blocked: 0, total: 2, visible: 2 }}
          isRunning={false}
          planQuery=""
          selectedSyncIds={new Set([first.id, second.id])}
          sourceMap={new Map([[first.sourceId, makeSource()]])}
          syncScheduleBySyncId={schedules}
          syncScheduleDrainPending={false}
          syncScheduleLoading={false}
          syncSchedulePendingIds={new Set()}
          visibleSyncs={[first, second]}
          onClearSelection={vi.fn()}
          onClose={vi.fn()}
          onDrainDueSchedules={onDrainDueSchedules}
          onPlanQueryChange={vi.fn()}
          onRunSelected={vi.fn()}
          onScheduleSelected={onScheduleSelected}
          onSetScheduleStatus={vi.fn()}
          onSelectAll={vi.fn()}
          onSelectRelated={vi.fn()}
          onToggleSync={vi.fn()}
        />
      </I18nProvider>
    );

    clickButton("Apply schedule to selected");
    expect(onScheduleSelected).not.toHaveBeenCalled();
    expect(container?.textContent).toContain("Confirm schedule for 2 syncs");
    clickButton("Confirm schedule for 2 syncs");
    expect(onScheduleSelected).toHaveBeenCalledTimes(1);
    clickButton("Run due schedules");
    expect(onDrainDueSchedules).not.toHaveBeenCalled();
    expect(container?.textContent).toContain("Confirm running 2 due schedules");
    clickButton("Confirm running 2 due schedules");
    expect(onDrainDueSchedules).toHaveBeenCalledTimes(1);
  });
});

function renderPlanner(node: ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
}

function clickButton(text: string) {
  const button = Array.from(container?.querySelectorAll("button") ?? []).find((candidate) => candidate.textContent === text);
  expect(button).toBeTruthy();
  act(() => {
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function makeSource(): Source {
  return {
    id: "source-1",
    name: "Windchill source",
    kind: "windchill",
    status: "ready",
    runtime: "live_wrs_client",
    system: "Windchill",
    description: "Source description",
    owner: "platform",
    authMode: "basic",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: ["sync-1"],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    }
  };
}

function makeSync(): Sync {
  return {
    id: "sync-1",
    sourceId: "source-1",
    name: "BOM sync",
    mode: "incremental",
    transactionType: "append",
    status: "ready",
    target: "Ontology dataset",
    description: "Sync description",
    schedule: "On demand",
    tools: [],
    blockers: []
  };
}

function makeSchedule(overrides: Partial<DataConnectionSyncScheduleRecord> = {}): DataConnectionSyncScheduleRecord {
  return {
    scheduleId: "schedule-1",
    projectId: "demo-manufacturing-ops",
    syncId: "sync-1",
    syncName: "BOM sync",
    sourceId: "source-1",
    sourceName: "Windchill source",
    status: "active",
    schedule: "Every 1 hour",
    intervalMs: 3_600_000,
    nextRunAt: "2000-01-01T00:00:00.000Z",
    lastRunAt: "1999-12-31T23:00:00.000Z",
    lastRunId: "run-1",
    lastStatus: "completed",
    dryRun: true,
    createdAt: "1999-12-31T22:00:00.000Z",
    updatedAt: "1999-12-31T22:00:00.000Z",
    diagnostics: [],
    ...overrides
  };
}
