type SourceWizardStepId =
  | "overview"
  | "nameLocation"
  | "connectionDetails"
  | "summary";

export type DataConnectionOnboardingLesson = {
  projectName: string;
  selectedLesson: string;
  sourceInstructionTitle: string;
  launch: {
    query: string;
    resultTitle: string;
    primaryAction: string;
  };
  steps: Array<{
    id: string;
    icon: string;
    title: string;
    detail: string;
    status: "done" | "active" | "queued";
  }>;
};
export type DataConnectionRestApiLessonTutorial = {
  lessonTitle: string;
  sectionTitle: string;
  selectedStep: string;
  steps: Array<{
    id: string;
    label: string;
    status: "done" | "active" | "queued";
  }>;
  inputConnectionDetails: {
    heading: string;
    stepTitle: string;
    requiredSections: string[];
    sourceSetupFields: string[];
    highlightedField: string;
    nextAction: string;
  };
};
export function dataConnectionOnboardingLesson(): DataConnectionOnboardingLesson {
  return {
    projectName: "My Data Project",
    selectedLesson: "Data Connection - Getting Data into Foundry",
    sourceInstructionTitle: "A Source has instructions for connecting to a system",
    launch: {
      query: "data connection",
      resultTitle: "Data Connection",
      primaryAction: "New source"
    },
    steps: [
      {
        id: "permissions",
        icon: "lock",
        title: "Confirm project permissions",
        detail: "Review organization and project permissions before creating the first Source.",
        status: "done"
      },
      {
        id: "empty-project",
        icon: "folder-open",
        title: "Open an empty project",
        detail: "Start from an empty project workspace that can hold Sources, Syncs, and exports.",
        status: "active"
      },
      {
        id: "basic-concepts",
        icon: "learning",
        title: "Review basic concepts",
        detail: "Learn how Sources, Syncs, exports, and object-backed data flow together.",
        status: "queued"
      },
      {
        id: "source-instructions",
        icon: "manual",
        title: "Read source instructions",
        detail: "Capture the connection instructions that tell Foundry how to reach the external system.",
        status: "queued"
      },
      {
        id: "sync-instructions",
        icon: "data-lineage",
        title: "Review sync instructions",
        detail: "Understand how a Sync retrieves data from a Source and writes governed outputs.",
        status: "queued"
      },
      {
        id: "egress-policies",
        icon: "globe-network",
        title: "Prepare egress policies",
        detail: "Allow the network path that lets Foundry or an agent connect to the external Source.",
        status: "queued"
      },
      {
        id: "open-data-connection",
        icon: "search",
        title: "Open Data Connection",
        detail: "Use application search to open the Data Connection workspace from the project.",
        status: "queued"
      },
      {
        id: "new-source",
        icon: "add",
        title: "Start a new source",
        detail: "Choose New source from Data Connection home to begin the guided setup flow.",
        status: "queued"
      }
    ]
  };
}

export function dataConnectionRestApiLessonTutorial(): DataConnectionRestApiLessonTutorial {
  return {
    lessonTitle: "Data Connection: REST API",
    sectionTitle: "Input Connection Details",
    selectedStep: "Input Connection Details",
    steps: [
      { id: "overview", label: "Overview", status: "done" },
      { id: "open-source-docs", label: "Open the documentation", status: "done" },
      { id: "source-setup", label: "Source Setup", status: "done" },
      { id: "input-connection-details", label: "Input Connection Details", status: "active" },
      { id: "test-connection", label: "Test Connection", status: "queued" },
      { id: "configure-output", label: "Configure Output", status: "queued" },
      { id: "create-a-sync", label: "Create a Sync", status: "queued" }
    ],
    inputConnectionDetails: {
      heading: "Input Connection Details",
      stepTitle: "Step 1: Update the S3 connection settings",
      requiredSections: [
        "Domain base URL",
        "Path Parameters",
        "Auth Headers",
        "JSON response fields"
      ],
      sourceSetupFields: [
        "Domain",
        "Path",
        "Header name",
        "Header value"
      ],
      highlightedField: "public training endpoint",
      nextAction: "Next"
    }
  };
}
