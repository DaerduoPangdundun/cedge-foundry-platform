// @vitest-environment happy-dom

import { act, type ChangeEvent, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlatformAgentPublishedFunctionSummary } from "#shared/agents";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { AgentEvaluationPanel } from "./AgentEvaluationPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children, disabled, loading, onClick }: {
    children?: ReactNode;
    disabled?: boolean;
    loading?: boolean;
    onClick?: () => void;
  }) => <button disabled={disabled || loading} onClick={onClick}>{children}</button>,
  Callout: ({ children, title }: { children?: ReactNode; title?: ReactNode }) => <div role="status"><strong>{title}</strong>{children}</div>,
  Checkbox: ({ checked, label, onChange }: {
    checked?: boolean;
    label?: ReactNode;
    onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  }) => <label><input type="checkbox" checked={checked} onChange={onChange} />{label}</label>,
  Dialog: ({ children, isOpen, title }: { children?: ReactNode; isOpen?: boolean; title?: ReactNode }) =>
    isOpen ? <div role="dialog"><h2>{title}</h2>{children}</div> : null,
  DialogBody: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ actions }: { actions?: ReactNode }) => <div>{actions}</div>,
  FormGroup: ({ children, label }: { children?: ReactNode; label?: ReactNode }) => <label>{label}{children}</label>,
  Icon: () => null,
  HTMLSelect: ({ onChange, options, value }: {
    onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
    options?: Array<string | { label: string; value: string | number }>;
    value?: string | number;
  }) => <select value={value} onChange={onChange}>{options?.map((option) => (
    typeof option === "string"
      ? <option key={option} value={option}>{option}</option>
      : <option key={option.value} value={option.value}>{option.label}</option>
  ))}</select>,
  Spinner: () => <span>loading</span>,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  NumericInput: ({ onValueChange, value }: { onValueChange?: (value: number) => void; value?: number }) =>
    <input type="number" value={value} onChange={(event) => onValueChange?.(Number(event.currentTarget.value))} />,
  Switch: ({ checked, label, onChange }: {
    checked?: boolean;
    label?: ReactNode;
    onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  }) => <label><input type="checkbox" checked={checked} onChange={onChange} />{label}</label>,
  TextArea: (props: TextareaHTMLAttributes<HTMLTextAreaElement> & { fill?: boolean }) => {
    const { fill: _fill, ...textareaProps } = props;
    return <textarea {...textareaProps} />;
  },
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.unstubAllGlobals();
});

describe("AgentEvaluationPanel", () => {
  it("requires Function publication without loading a fabricated suite", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const container = renderPanel(undefined);

    expect(container.textContent).toContain("Publish this chatbot as a Function");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("loads and runs the real project-scoped chatbot evaluation suite", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        return jsonResponse({
          ok: true,
          evalRun: {
            evalRunId: "eval-run-one",
            suiteId: "agent-eval:agent-function:agent-one:portReadiness",
            functionId: "agent-function:agent-one:portReadiness",
            projectId: "project-one",
            status: "passing",
            startedAt: "2026-08-01T00:00:00.000Z",
            completedAt: "2026-08-01T00:00:01.000Z",
            mode: "read_only",
            dryRun: true,
            cases: [{
              caseId: "case-one",
              caseRunId: "case-one:iteration-1",
              iteration: 1,
              title: "Governed response",
              status: "passed",
              functionRunId: "run-one",
              metrics: { completes_read_only: true },
              metricValues: { completes_read_only: false },
              durationMs: 125,
              problems: []
            }],
            summary: {
              total: 1,
              passed: 1,
              failed: 0,
              blocked: 0,
              metrics: { completes_read_only: { passed: 1, total: 1 } }
            },
            problems: []
          },
          functionRuns: [{
            runId: "run-one",
            functionId: "agent-function:agent-one:portReadiness",
            status: "completed",
            mode: "read_only",
            startedAt: "2026-08-01T00:00:00.000Z",
            completedAt: "2026-08-01T00:00:00.125Z",
            input: { userInput: "Is the vessel ready?" },
            outputs: { markdownResponse: "The vessel is ready." },
            blocks: [],
            trace: [{
              id: "trace-one",
              kind: "run",
              label: "Chatbot Function",
              status: "completed",
              startedAt: "2026-08-01T00:00:00.000Z",
              completedAt: "2026-08-01T00:00:00.125Z"
            }],
            problems: [],
            proposalRequired: false,
            audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 1 }
          }]
        });
      }
      return jsonResponse({
        ok: true,
        generatedAt: "2026-08-01T00:00:00.000Z",
        version: "test",
        functions: [evaluationFunctionDefinition()],
        evalSuites: [{
          id: "agent-eval:agent-function:agent-one:portReadiness",
          functionId: "agent-function:agent-one:portReadiness",
          title: "Port readiness chatbot smoke eval",
          status: "active",
          cases: 1,
          metrics: ["completes_read_only"],
          evaluatorObjectives: { completes_read_only: { kind: "boolean", expected: false } },
          caseDefinitions: [{
            id: "case-one",
            title: "Governed response",
            input: { userInput: "Is the vessel ready?" },
            expectedStatus: "completed",
            requiredOutputKeys: ["markdownResponse"]
          }]
        }],
        gaps: [],
        nextActions: []
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const container = renderPanel(publishedFunction());

    await waitFor(() => expect(container.textContent).toContain("Port readiness chatbot smoke eval"));
    const runButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Run dry evaluation");
    await act(async () => runButton?.click());
    await waitFor(() => expect(container.textContent).toContain("1 of 1 test cases passed."));
    expect(container.textContent).toContain("Is the vessel ready?");
    expect(container.textContent).toContain("1 / 1 passed");
    expect(container.textContent).toContain("actual false, expected false - Passed");

    const debuggerButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Debugger");
    act(() => debuggerButton?.click());
    expect(container.textContent).toContain("The vessel is ready.");
    expect(container.textContent).toContain("Chatbot Function");

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/api/v1/logic/functions?projectId=project-one");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("/api/v1/logic/eval-runs?projectId=project-one");
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      suiteId: "agent-eval:agent-function:agent-one:portReadiness",
      functionId: "agent-function:agent-one:portReadiness",
      iterations: 3,
      dryRun: true
    });

    const experimentToggle = Array.from(container.querySelectorAll('input[type="checkbox"]'))
      .find((input) => input.parentElement?.textContent?.includes("Run as a parameter experiment"));
    act(() => (experimentToggle as HTMLInputElement | undefined)?.click());
    const nameInput = container.querySelector('input[placeholder="Experiment name"]') as HTMLInputElement | null;
    await act(async () => {
      if (!nameInput) return;
      setNativeInputValue(nameInput, "Prompt variants");
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const parameterToggle = Array.from(container.querySelectorAll('input[type="checkbox"]'))
      .find((input) => input.parentElement?.textContent?.includes("User input"));
    act(() => (parameterToggle as HTMLInputElement | undefined)?.click());
    const valuesInput = container.querySelector('input[aria-label="Candidate values for userInput"]') as HTMLInputElement | null;
    await act(async () => {
      if (!valuesInput) return;
      setNativeInputValue(valuesInput, '["brief hospitals","detailed hospitals"]');
      valuesInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("2 parameter combinations");
    const experimentButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Run experiment");
    await act(async () => experimentButton?.click());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      suiteId: "agent-eval:agent-function:agent-one:portReadiness",
      functionId: "agent-function:agent-one:portReadiness",
      iterations: 3,
      experiment: {
        name: "Prompt variants",
        parameters: { userInput: ["brief hospitals", "detailed hospitals"] }
      },
      dryRun: true
    });
  });

  it("creates a governed Evaluation Suite in the current project", async () => {
    const createdSuite = {
      id: "logic-eval-suite-created",
      functionId: "agent-function:agent-one:portReadiness",
      title: "Port readiness chatbot evaluation",
      status: "active",
      cases: 1,
      metrics: ["completes_read_only"],
      caseDefinitions: []
    };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        return jsonResponse({ ok: true, generatedAt: "2026-08-01T00:00:00.000Z", suite: createdSuite });
      }
      return jsonResponse({
        ok: true,
        generatedAt: "2026-08-01T00:00:00.000Z",
        version: "test",
        functions: [],
        evalSuites: [],
        gaps: [],
        nextActions: []
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const container = renderPanel(publishedFunction());
    await waitFor(() => expect(container.textContent).toContain("Evaluation suite unavailable"));

    const createButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Create Evaluation Suite");
    expect(createButton?.disabled).toBe(false);
    act(() => createButton?.click());
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Suite name");
    const confirmButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Create suite");
    await act(async () => confirmButton?.click());
    await waitFor(() => expect(container.textContent).toContain("Port readiness chatbot evaluation"));

    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("/api/v1/logic/eval-suites?projectId=project-one");
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      title: "Port readiness chatbot evaluation",
      functionId: "agent-function:agent-one:portReadiness",
      projectId: "project-one"
    });
  });

  it("updates a governed suite with its project-resource concurrency token", async () => {
    const suite = {
      id: "logic-eval-suite-one",
      functionId: "agent-function:agent-one:portReadiness",
      title: "Port readiness release evaluation",
      status: "active",
      cases: 1,
      metrics: [],
      resultDataset: {
        projectId: "project-one",
        resourceId: "eval-results-one",
        schemaVersion: "1"
      },
      objectSetCaseSources: [{
        id: "customers",
        kind: "object_set",
        objectTypeId: "Customer",
        limit: 7,
        inputMappings: {
          userInput: { kind: "property", propertyId: "prompt" },
          accountName: {
            kind: "linked_property",
            linkTypeId: "customer-account",
            direction: "outgoing",
            linkedObjectTypeId: "Account",
            propertyId: "name"
          }
        },
        expectedMappings: {
          markdownResponse: { kind: "property", propertyId: "expectedResponse" },
          allowedAccounts: {
            kind: "linked_object_set",
            linkTypeId: "customer-account",
            direction: "outgoing",
            linkedObjectTypeId: "Account",
            limit: 10
          }
        }
      }],
      caseDefinitions: [{
        id: "case-one",
        title: "Governed response",
        input: { userInput: "Is the vessel ready?" },
        expected: { markdownResponse: "The vessel is ready." },
        mode: "read_only",
        expectedStatus: "completed",
        requiredOutputKeys: ["markdownResponse"]
      }],
      projectId: "project-one",
      resourceId: "logic-eval-suite-one",
      updatedAt: "2026-08-01T00:00:00.000Z"
    };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PUT") {
        return jsonResponse({
          ok: true,
          generatedAt: "2026-08-01T00:01:00.000Z",
          suite: { ...suite, updatedAt: "2026-08-01T00:01:00.000Z" }
        });
      }
      if (String(_input).includes("/api/v1/logic/evaluators?")) {
        return jsonResponse({
          ok: true,
          generatedAt: "2026-08-01T00:00:00.000Z",
          functionId: suite.functionId,
          evaluators: [{
            id: "exact_match",
            label: "Exact match",
            description: "Compares actual and expected values.",
            metricType: "boolean",
            builtIn: true,
            configuration: "actual_expected"
          }, {
            id: "exact_string_match",
            label: "Exact string match",
            description: "Compares string values.",
            metricType: "boolean",
            builtIn: true,
            configuration: "actual_expected"
          }, {
            id: "exact_string_array_match",
            label: "Exact string array match",
            description: "Compares string array values.",
            metricType: "boolean",
            builtIn: true,
            configuration: "actual_expected"
          }, {
            id: "regex_match",
            label: "Regex match",
            description: "Checks a string against a safe regular expression.",
            metricType: "boolean",
            builtIn: true,
            configuration: "actual_expected"
          }, {
            id: "levenshtein_distance",
            label: "Levenshtein distance",
            description: "Computes string edit distance.",
            metricType: "number",
            builtIn: true,
            configuration: "actual_expected"
          }, {
            id: "integer_range",
            label: "Integer range",
            description: "Checks an integer range.",
            metricType: "boolean",
            builtIn: true,
            configuration: "actual_expected"
          }, {
            id: "floating_point_range",
            label: "Floating-point range",
            description: "Checks a numeric range.",
            metricType: "boolean",
            builtIn: true,
            configuration: "actual_expected"
          }, {
            id: "temporal_range",
            label: "Temporal range",
            description: "Checks a Date or Timestamp against a same-type range.",
            metricType: "boolean",
            builtIn: true,
            configuration: "actual_expected"
          }, {
            id: "object_set_contains",
            label: "Object set contains",
            description: "Checks Ontology object membership by identity.",
            metricType: "boolean",
            builtIn: true,
            configuration: "actual_expected"
          }, {
            id: "object_set_size_range",
            label: "Object set size range",
            description: "Checks the number of Ontology objects against a range.",
            metricType: "boolean",
            builtIn: true,
            configuration: "actual_expected"
          }, {
            id: "completes_read_only",
            label: "Completes in read-only mode",
            description: "Passes when the Function completes in read-only mode.",
            metricType: "boolean",
            builtIn: true
          }]
        });
      }
      if (String(_input).includes("/api/v1/ontology/catalog?")) {
        return jsonResponse({
          ok: true,
          generatedAt: "2026-08-01T00:00:00.000Z",
          version: "test",
          objectTypes: [
            {
              id: "Customer",
              label: "Customer",
              description: "Customer test rows",
              category: "entity",
              primaryKey: "id",
              displayField: "name",
              dataSources: [],
              properties: [{ id: "prompt", label: "Prompt", type: "string" }],
              tools: []
            },
            {
              id: "Account",
              label: "Account",
              description: "Linked accounts",
              category: "entity",
              primaryKey: "id",
              displayField: "name",
              dataSources: [],
              properties: [{ id: "name", label: "Name", type: "string" }],
              tools: []
            }
          ],
          links: [{
            id: "customer-account",
            label: "Customer account",
            from: "Customer",
            to: "Account",
            cardinality: "one_to_many",
            description: "Customer accounts",
            dataSources: [],
            resolverTools: [],
            implemented: true
          }]
        });
      }
      if (String(_input).includes("/api/v1/projects/project-one/resources?")) {
        return jsonResponse({
          ok: true,
          kind: "platform_project_resources",
          generatedAt: "2026-08-01T00:00:00.000Z",
          total: 1,
          items: [{
            projectId: "project-one",
            resourceId: "eval-results-one",
            name: "Release evaluation results",
            kind: "file",
            resourceType: "dataset",
            status: "active",
            icon: "database",
            createdAt: "2026-08-01T00:00:00.000Z",
            createdBy: "tester",
            updatedAt: "2026-08-01T00:00:00.000Z",
            updatedBy: "tester",
            tags: []
          }],
          page: { limit: 100, nextCursor: null }
        });
      }
      return jsonResponse({
        ok: true,
        generatedAt: "2026-08-01T00:00:00.000Z",
        version: "test",
        functions: [{
          id: suite.functionId,
          title: "Port readiness chatbot",
          description: "test",
          version: "1.0.0",
          status: "stable",
          inputs: [
            { id: "userInput", label: "User input", type: "string", required: true },
            { id: "accountName", label: "Account name", type: "string", required: false }
          ],
          outputs: [
            { id: "markdownResponse", label: "Response", type: "string", required: true },
            { id: "confidence", label: "Confidence", type: "number", required: true },
            { id: "priority", label: "Priority", type: "integer", required: true },
            { id: "dueDate", label: "Due date", type: "date", required: true },
            { id: "labels", label: "Labels", type: "array", elementType: "string", required: true },
            { id: "selectedAccount", label: "Selected account", type: "object", objectTypeId: "Account", required: false },
            { id: "candidateAccounts", label: "Candidate accounts", type: "object_set", objectTypeId: "Account", required: false }
          ],
          blocks: [],
          toolBindings: [],
          actionBindings: [],
          ontologyBinding: {
            objectTypeIds: ["Customer", "Account"],
            linkTypeIds: ["customer-account"],
            readPolicy: "current_user"
          },
          execution: {
            scope: "project_scoped",
            defaultMode: "read_only",
            allowedModes: ["read_only"],
            reviewPolicy: "none",
            auditLevel: "full"
          },
          projectBinding: {
            projectId: "project-one",
            resourceId: "logic-resource-one",
            resourceType: "runtime-logic"
          },
          evalSuiteIds: [suite.id],
          tags: [],
          updatedAt: "2026-08-01T00:00:00.000Z"
        }, {
          id: "logic.release-evaluator",
          title: "Release evaluator",
          description: "Checks the tested input.",
          version: "1.0.0",
          status: "stable",
          inputs: [{ id: "userInput", label: "User input", type: "string", required: true }],
          outputs: [{ id: "passed", label: "Passed", type: "boolean", required: true }],
          blocks: [],
          toolBindings: [],
          actionBindings: [],
          ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
          execution: {
            scope: "project_scoped",
            defaultMode: "read_only",
            allowedModes: ["read_only"],
            reviewPolicy: "none",
            auditLevel: "full"
          },
          projectBinding: {
            projectId: "project-one",
            resourceId: "evaluator-resource-one",
            resourceType: "runtime-logic"
          },
          evalSuiteIds: [],
          tags: [],
          updatedAt: "2026-08-01T00:00:00.000Z"
        }],
        evalSuites: [suite],
        gaps: [],
        nextActions: []
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const container = renderPanel(publishedFunction());
    await waitFor(() => expect(container.textContent).toContain("Port readiness release evaluation"));
    expect(container.textContent).toContain("Expected columns: markdownResponse");

    const editButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Edit suite");
    act(() => editButton?.click());
    await waitFor(() => expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Completes in read-only mode"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("for manual review");
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Ontology ObjectSet case source");
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Expected-value mappings");
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("markdownResponse");
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Release evaluation results");
    const evaluatorSection = Array.from(container.querySelectorAll("section")).find((section) => (
      section.querySelector("header strong")?.textContent === "Evaluators"
    ));
    const evaluatorSelect = evaluatorSection?.querySelector("select");
    await act(async () => {
      if (!evaluatorSelect) return;
      evaluatorSelect.value = "exact_match";
      evaluatorSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addBuiltInButton = Array.from(evaluatorSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    act(() => addBuiltInButton?.click());
    await waitFor(() => expect(evaluatorSection?.textContent).toContain("exact_match_markdownResponse"));
    const exactStringEvaluatorSelect = evaluatorSection?.querySelector("select");
    await act(async () => {
      if (!exactStringEvaluatorSelect) return;
      exactStringEvaluatorSelect.value = "exact_string_match";
      exactStringEvaluatorSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addExactStringEvaluatorButton = Array.from(evaluatorSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    act(() => addExactStringEvaluatorButton?.click());
    await waitFor(() => expect(evaluatorSection?.textContent).toContain("exact_string_match_markdownResponse"));
    expect(evaluatorSection?.textContent).toContain("Ignore case");
    const regexEvaluatorSelect = evaluatorSection?.querySelector("select");
    await act(async () => {
      if (!regexEvaluatorSelect) return;
      regexEvaluatorSelect.value = "regex_match";
      regexEvaluatorSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addRegexEvaluatorButton = Array.from(evaluatorSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    act(() => addRegexEvaluatorButton?.click());
    await waitFor(() => expect(evaluatorSection?.textContent).toContain("regex_match_markdownResponse"));
    const distanceEvaluatorSelect = evaluatorSection?.querySelector("select");
    await act(async () => {
      if (!distanceEvaluatorSelect) return;
      distanceEvaluatorSelect.value = "levenshtein_distance";
      distanceEvaluatorSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addDistanceEvaluatorButton = Array.from(evaluatorSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    act(() => addDistanceEvaluatorButton?.click());
    await waitFor(() => expect(evaluatorSection?.textContent).toContain("levenshtein_distance_markdownResponse"));
    const integerRangeEvaluatorSelect = evaluatorSection?.querySelector("select");
    await act(async () => {
      if (!integerRangeEvaluatorSelect) return;
      integerRangeEvaluatorSelect.value = "integer_range";
      integerRangeEvaluatorSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addIntegerRangeEvaluatorButton = Array.from(evaluatorSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    act(() => addIntegerRangeEvaluatorButton?.click());
    await waitFor(() => expect(evaluatorSection?.textContent).toContain("integer_range_priority"));
    const floatingRangeEvaluatorSelect = evaluatorSection?.querySelector("select");
    await act(async () => {
      if (!floatingRangeEvaluatorSelect) return;
      floatingRangeEvaluatorSelect.value = "floating_point_range";
      floatingRangeEvaluatorSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addFloatingRangeEvaluatorButton = Array.from(evaluatorSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    act(() => addFloatingRangeEvaluatorButton?.click());
    await waitFor(() => expect(evaluatorSection?.textContent).toContain("floating_point_range_confidence"));
    const temporalRangeEvaluatorSelect = evaluatorSection?.querySelector("select");
    await act(async () => {
      if (!temporalRangeEvaluatorSelect) return;
      temporalRangeEvaluatorSelect.value = "temporal_range";
      temporalRangeEvaluatorSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addTemporalRangeEvaluatorButton = Array.from(evaluatorSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    act(() => addTemporalRangeEvaluatorButton?.click());
    await waitFor(() => expect(evaluatorSection?.textContent).toContain("temporal_range_dueDate"));
    const stringArrayEvaluatorSelect = evaluatorSection?.querySelector("select");
    await act(async () => {
      if (!stringArrayEvaluatorSelect) return;
      stringArrayEvaluatorSelect.value = "exact_string_array_match";
      stringArrayEvaluatorSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addStringArrayEvaluatorButton = Array.from(evaluatorSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    act(() => addStringArrayEvaluatorButton?.click());
    await waitFor(() => expect(evaluatorSection?.textContent).toContain("exact_string_array_match_labels"));
    expect(evaluatorSection?.textContent).toContain("Ignore array order");
    const objectSetEvaluatorSelect = evaluatorSection?.querySelector("select");
    await act(async () => {
      if (!objectSetEvaluatorSelect) return;
      objectSetEvaluatorSelect.value = "object_set_contains";
      objectSetEvaluatorSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addObjectSetEvaluatorButton = Array.from(evaluatorSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    await waitFor(() => expect(addObjectSetEvaluatorButton?.disabled).toBe(false));
    act(() => addObjectSetEvaluatorButton?.click());
    await waitFor(() => expect(evaluatorSection?.textContent).toContain("object_set_contains_selectedAccount"));
    const sizeRangeEvaluatorSelect = evaluatorSection?.querySelector("select");
    await act(async () => {
      if (!sizeRangeEvaluatorSelect) return;
      sizeRangeEvaluatorSelect.value = "object_set_size_range";
      sizeRangeEvaluatorSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addSizeRangeEvaluatorButton = Array.from(evaluatorSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    await waitFor(() => expect(addSizeRangeEvaluatorButton?.disabled).toBe(false));
    act(() => addSizeRangeEvaluatorButton?.click());
    await waitFor(() => expect(evaluatorSection?.textContent).toContain("object_set_size_range_candidateAccounts"));
    const customSection = Array.from(container.querySelectorAll("section")).find((section) => (
      section.querySelector("header strong")?.textContent === "Custom evaluator Functions"
    ));
    const customSelect = customSection?.querySelector("select");
    await act(async () => {
      if (!customSelect) return;
      customSelect.value = "logic.release-evaluator";
      customSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await waitFor(() => expect(Array.from(customSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator")?.disabled).toBe(false));
    const addCustomButton = Array.from(customSection?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Add evaluator");
    act(() => addCustomButton?.click());
    await waitFor(() => expect(customSection?.textContent).toContain("custom:logic.release-evaluator:passed"));
    const saveButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Save suite");
    await act(async () => saveButton?.click());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));

    const updateCall = fetchMock.mock.calls.find((call) => call[1]?.method === "PUT");
    expect(String(updateCall?.[0])).toContain("/api/v1/logic/eval-suites/logic-eval-suite-one?projectId=project-one");
    expect(JSON.parse(String(updateCall?.[1]?.body))).toEqual({
      title: "Port readiness release evaluation",
      metrics: [
        "exact_match_markdownResponse",
        "exact_string_match_markdownResponse",
        "regex_match_markdownResponse",
        "levenshtein_distance_markdownResponse",
        "integer_range_priority",
        "floating_point_range_confidence",
        "temporal_range_dueDate",
        "exact_string_array_match_labels",
        "object_set_contains_selectedAccount",
        "object_set_size_range_candidateAccounts",
        "custom:logic.release-evaluator:passed"
      ],
      builtInEvaluators: [{
        id: expect.any(String),
        evaluatorId: "exact_match",
        outputMappings: { exact_match_markdownResponse: { outputId: "value" } },
        actual: { kind: "tested_output", path: "markdownResponse" },
        expected: { kind: "expected", path: "markdownResponse" }
      }, {
        id: expect.any(String),
        evaluatorId: "exact_string_match",
        outputMappings: { exact_string_match_markdownResponse: { outputId: "value" } },
        actual: { kind: "tested_output", path: "markdownResponse" },
        expected: { kind: "expected", path: "markdownResponse" },
        options: { ignoreCase: false, trimWhitespace: false }
      }, {
        id: expect.any(String),
        evaluatorId: "regex_match",
        outputMappings: { regex_match_markdownResponse: { outputId: "value" } },
        actual: { kind: "tested_output", path: "markdownResponse" },
        expected: { kind: "expected", path: "markdownResponse" }
      }, {
        id: expect.any(String),
        evaluatorId: "levenshtein_distance",
        outputMappings: { levenshtein_distance_markdownResponse: { outputId: "value" } },
        actual: { kind: "tested_output", path: "markdownResponse" },
        expected: { kind: "expected", path: "markdownResponse" }
      }, {
        id: expect.any(String),
        evaluatorId: "integer_range",
        outputMappings: { integer_range_priority: { outputId: "value" } },
        actual: { kind: "tested_output", path: "priority" },
        expected: { kind: "static", value: { min: 0 } }
      }, {
        id: expect.any(String),
        evaluatorId: "floating_point_range",
        outputMappings: { floating_point_range_confidence: { outputId: "value" } },
        actual: { kind: "tested_output", path: "confidence" },
        expected: { kind: "static", value: { min: 0 } }
      }, {
        id: expect.any(String),
        evaluatorId: "temporal_range",
        outputMappings: { temporal_range_dueDate: { outputId: "value" } },
        actual: { kind: "tested_output", path: "dueDate" },
        expected: { kind: "static", value: { min: "2026-01-01" } }
      }, {
        id: expect.any(String),
        evaluatorId: "exact_string_array_match",
        outputMappings: { exact_string_array_match_labels: { outputId: "value" } },
        actual: { kind: "tested_output", path: "labels" },
        expected: { kind: "expected", path: "labels" },
        options: { ignoreCase: false, trimWhitespace: false, orderIndependent: false }
      }, {
        id: expect.any(String),
        evaluatorId: "object_set_contains",
        outputMappings: { object_set_contains_selectedAccount: { outputId: "value" } },
        actual: { kind: "tested_output", path: "selectedAccount" },
        expected: { kind: "expected", path: "allowedAccounts" }
      }, {
        id: expect.any(String),
        evaluatorId: "object_set_size_range",
        outputMappings: { object_set_size_range_candidateAccounts: { outputId: "value" } },
        actual: { kind: "tested_output", path: "candidateAccounts" },
        expected: { kind: "static", value: { min: 1 } }
      }],
      customEvaluators: [{
        id: "custom-logic.release-evaluator",
        functionId: "logic.release-evaluator",
        inputMappings: {
          userInput: { kind: "tested_input", path: "userInput" }
        },
        outputMappings: {
          "custom:logic.release-evaluator:passed": { outputId: "passed" }
        }
      }],
      evaluatorObjectives: {
        exact_match_markdownResponse: { kind: "boolean", expected: true },
        exact_string_match_markdownResponse: { kind: "boolean", expected: true },
        regex_match_markdownResponse: { kind: "boolean", expected: true },
        levenshtein_distance_markdownResponse: { kind: "number", operator: "less_than_or_equal", target: 0 },
        integer_range_priority: { kind: "boolean", expected: true },
        floating_point_range_confidence: { kind: "boolean", expected: true },
        temporal_range_dueDate: { kind: "boolean", expected: true },
        exact_string_array_match_labels: { kind: "boolean", expected: true },
        object_set_contains_selectedAccount: { kind: "boolean", expected: true },
        object_set_size_range_candidateAccounts: { kind: "boolean", expected: true },
        "custom:logic.release-evaluator:passed": { kind: "boolean", expected: true }
      },
      caseDefinitions: [{
        id: "case-one",
        title: "Governed response",
        input: { userInput: "Is the vessel ready?" },
        expected: { markdownResponse: "The vessel is ready." },
        mode: "read_only",
        expectedStatus: "completed",
        requiredOutputKeys: ["markdownResponse"]
      }],
      objectSetCaseSources: [{
        id: "customers",
        kind: "object_set",
        objectTypeId: "Customer",
        limit: 7,
        inputMappings: {
          userInput: { kind: "property", propertyId: "prompt" },
          accountName: {
            kind: "linked_property",
            linkTypeId: "customer-account",
            direction: "outgoing",
            linkedObjectTypeId: "Account",
            propertyId: "name"
          }
        },
        expectedMappings: {
          markdownResponse: { kind: "property", propertyId: "expectedResponse" },
          allowedAccounts: {
            kind: "linked_object_set",
            linkTypeId: "customer-account",
            direction: "outgoing",
            linkedObjectTypeId: "Account",
            limit: 10
          }
        }
      }],
      resultDataset: {
        projectId: "project-one",
        resourceId: "eval-results-one",
        schemaVersion: "1"
      },
      expectedUpdatedAt: "2026-08-01T00:00:00.000Z"
    });
  });
});

function renderPanel(publishedFunctionValue: PlatformAgentPublishedFunctionSummary | undefined) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <AgentEvaluationPanel projectId="project-one" publishedFunction={publishedFunctionValue} onOpenFunction={() => undefined} />
    </I18nProvider>
  ));
  return container;
}

function publishedFunction(): PlatformAgentPublishedFunctionSummary {
  return {
    functionId: "agent-function:agent-one:portReadiness",
    agentId: "agent-one",
    ontologyId: "ontology-main",
    functionName: "Port readiness chatbot",
    apiName: "portReadiness",
    description: "Answers readiness questions.",
    version: "1.0.0",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-agent" },
    publishedAt: "2026-08-01T00:00:00.000Z",
    publishedBy: "tester"
  };
}

function evaluationFunctionDefinition() {
  return {
    id: "agent-function:agent-one:portReadiness",
    title: "Port readiness",
    description: "Port readiness",
    version: "1.0.0",
    status: "stable",
    inputs: [{ id: "userInput", label: "User input", type: "string", required: true }],
    outputs: [
      { id: "markdownResponse", label: "Response", type: "string", required: true },
      { id: "selectedAccount", label: "Selected account", type: "object", objectTypeId: "Account", required: false },
      { id: "candidateAccounts", label: "Candidate accounts", type: "object_set", objectTypeId: "Account", required: false }
    ],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["Account"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: ["agent-eval:agent-function:agent-one:portReadiness"],
    tags: [],
    projectBinding: { projectId: "project-one", resourceId: "agent-one", resourceType: "runtime-agent" },
    updatedAt: "2026-08-01T00:00:00.000Z"
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

async function waitFor(assertion: () => void, timeoutMs = 2_000): Promise<void> {
  const startedAt = Date.now();
  while (true) {
    try {
      assertion();
      return;
    } catch (error) {
      if (Date.now() - startedAt >= timeoutMs) throw error;
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    }
  }
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
}
