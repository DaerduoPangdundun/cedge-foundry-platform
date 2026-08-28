import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type Page,
} from "@playwright/test";
import type {
  DeveloperApplicationRecord,
  DeveloperApplicationResponse,
} from "../packages/shared/src/developer_applications";
import type { PlatformProjectListResponse } from "../packages/shared/src/projects";
import { configureFoundryTest, openFoundrySection } from "./foundry-helpers";

const visualOutput = "artifacts/developer-console-visual";

configureFoundryTest();

test("Developer Console official page structure and primary surfaces", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const headers = await mutationHeaders(request);
  const projectDirectory = await jsonFrom<PlatformProjectListResponse>(
    await request.get("/api/projects?limit=20&status=active"),
    "load project directory",
  );
  const projectId = projectDirectory.projects[0]?.projectId;
  expect(
    projectId,
    "visual verification requires one accessible active project",
  ).toBeTruthy();
  await archiveStaleVisualFixtures(request, projectId!, headers);
  await page.addInitScript((selectedProjectId) => {
    window.localStorage.setItem("platform-foundry-locale", "en-US");
    window.localStorage.setItem("platform-foundry-product-rail", "expanded");
    window.localStorage.setItem(
      "platform-foundry-project-context",
      selectedProjectId,
    );
  }, projectId);

  const stamp = Date.now();
  let application = await applicationFrom(
    await request.post("/api/developer-applications", {
      data: {
        projectId,
        displayName: `Developer Console Visual ${stamp}`,
        description:
          "Temporary fixture for official Developer Console visual verification.",
        applicationType: "client",
        authorizationProfile: {
          mode: "user_delegated",
          restrictionMode: "restricted",
          redirectUris: ["http://localhost:3000/auth/callback"],
          corsOrigins: ["http://localhost:3000"],
        },
      },
      headers,
    }),
    "create visual fixture",
  );
  let wizardApplication: DeveloperApplicationRecord | undefined;

  try {
    application = await applicationFrom(
      await request.patch(applicationPath(application), {
        data: { expectedRevision: application.revision, status: "active" },
        headers,
      }),
      "activate visual fixture",
    );
    await expectOk(
      await request.post(
        applicationPath(application, "/authorization-clients"),
        {
          data: {
            displayName: "Visual verification public client",
            redirectUris: application.authorizationProfile.redirectUris,
            corsOrigins: application.authorizationProfile.corsOrigins,
          },
          headers,
        },
      ),
      "create visual fixture OAuth client",
    );

    await openFoundrySection(page, "developerConsole", { projectId });
    await expect(
      page.getByRole("heading", { name: "Developer Console" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Applications" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "OAuth clients", exact: true }),
    ).toBeVisible();
    await capture(page, "01-home.png");

    await page.goto(
      `/foundry/?section=developerConsole&projectId=${encodeURIComponent(projectId)}&developerApplicationId=${encodeURIComponent(application.applicationId)}&developerTab=overview`,
      { waitUntil: "domcontentloaded" },
    );
    await expect(
      page.locator(".developer-console-detail__shell"),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Platform SDK", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Ontology SDK", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "MCP", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Application enabled")).toBeVisible();
    await capture(page, "02-overview.png");

    await openDetailPage(page, "OAuth & scopes", "OAuth & scopes");
    await expect(
      page.getByRole("tab", { name: "Credentials & grants" }),
    ).toBeVisible();
    await expect(
      page.getByRole("tab", { name: "Restrictions & access" }),
    ).toBeVisible();
    await capture(page, "03-oauth.png");

    await openDetailPage(page, "Sharing & tokens", "Sharing & tokens");
    await expect(
      page.getByText("Share application with users and groups"),
    ).toBeVisible();
    await expect(
      page.getByText("Share application with organizations"),
    ).toBeVisible();
    await capture(page, "04-sharing.png");

    await openDetailPage(page, "Website hosting", "Website hosting");
    await expect(page.getByRole("tab", { name: "General" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Advanced" })).toBeVisible();
    await capture(page, "05-hosting.png");

    await openDetailPage(page, "Metrics", "Metrics");
    await expect(page.getByRole("tab", { name: "Overview" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Analytics" })).toBeVisible();
    await capture(page, "06-metrics.png");

    await page.getByRole("button", { name: "Back home" }).click();
    await page.getByRole("button", { name: "New application" }).click();
    await expect(
      page.getByRole("navigation", { name: "Application creation steps" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Resources/ })).toBeVisible();
    await capture(page, "07-create-basic.png");

    await page
      .getByRole("textbox", { name: "Application name" })
      .fill(`Combined application ${stamp}`);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByText("Client-facing application:", { exact: true }).click();
    await page.getByText("Backend service", { exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(
      page.getByText("User permissions", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Application permissions", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: /No, skip for now/ }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText(/Public client/).first()).toBeVisible();
    await expect(
      page.getByText("Confidential client", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Create application", exact: true })
      .click();
    await expect(
      page.locator(".developer-console-detail__shell"),
    ).toBeVisible();
    const wizardApplicationId = new URL(page.url()).searchParams.get(
      "developerApplicationId",
    );
    expect(wizardApplicationId).toBeTruthy();
    wizardApplication = await applicationFrom(
      await request.get(
        `/api/developer-applications/${encodeURIComponent(wizardApplicationId!)}?projectId=${encodeURIComponent(projectId!)}`,
      ),
      "load combined wizard application",
    );
    const clients = await jsonFrom<{
      clients: Array<{ clientType: string }>;
    }>(
      await request.get(
        applicationPath(wizardApplication, "/authorization-clients"),
      ),
      "load combined wizard clients",
    );
    expect(clients.clients.map((client) => client.clientType).sort()).toEqual([
      "confidential",
      "public",
    ]);
    await openDetailPage(page, "OAuth & scopes", "OAuth & scopes");
    const clientSelector = page.locator(
      ".developer-console-oauth__card select",
    );
    await expect(clientSelector.locator("option")).toHaveCount(2);
    const confidentialClientId = await clientSelector
      .locator("option")
      .filter({ hasText: "confidential" })
      .getAttribute("value");
    expect(confidentialClientId).toBeTruthy();
    await clientSelector.selectOption(confidentialClientId!);
    await expect(
      page.getByRole("heading", { name: "Service client credentials" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "Overview" })).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
    await capture(page, "08-mobile-overview.png");
  } finally {
    if (wizardApplication) {
      await request
        .post(applicationPath(wizardApplication, "/archive"), {
          data: { expectedRevision: wizardApplication.revision },
          headers,
        })
        .catch(() => undefined);
    }
    await request
      .post(applicationPath(application, "/archive"), {
        data: { expectedRevision: application.revision },
        headers,
      })
      .catch(() => undefined);
  }
});

async function openDetailPage(
  page: Page,
  buttonName: string,
  heading: string,
): Promise<void> {
  await page.getByRole("button", { name: buttonName, exact: true }).click();
  await expect(
    page.getByRole("heading", { name: heading, exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(700);
}

async function capture(page: Page, fileName: string): Promise<void> {
  await page.evaluate(async () => {
    if ("fonts" in document) await document.fonts.ready;
  });
  await page.screenshot({
    path: `${visualOutput}/${fileName}`,
    fullPage: true,
  });
}

async function mutationHeaders(
  request: APIRequestContext,
): Promise<Record<string, string>> {
  await expectOk(await request.get("/api/auth/session"), "load CSRF session");
  const state = await request.storageState();
  const csrf = state.cookies.find(
    (cookie) => cookie.name === "platform_csrf",
  )?.value;
  expect(csrf).toBeTruthy();
  return { "X-Platform-CSRF-Token": csrf! };
}

async function applicationFrom(
  response: APIResponse,
  label: string,
): Promise<DeveloperApplicationRecord> {
  const body = await jsonFrom<DeveloperApplicationResponse>(response, label);
  expect(body.application).toBeTruthy();
  return body.application!;
}

async function jsonFrom<T>(response: APIResponse, label: string): Promise<T> {
  await expectOk(response, label);
  return (await response.json()) as T;
}

async function expectOk(response: APIResponse, label: string): Promise<void> {
  if (!response.ok())
    throw new Error(
      `${label} failed with HTTP ${response.status()}: ${await response.text()}`,
    );
}

function applicationPath(
  application: DeveloperApplicationRecord,
  suffix = "",
): string {
  return `/api/developer-applications/${encodeURIComponent(application.applicationId)}${suffix}?projectId=${encodeURIComponent(application.projectId)}`;
}

async function archiveStaleVisualFixtures(
  request: APIRequestContext,
  projectId: string,
  headers: Record<string, string>,
): Promise<void> {
  const body = await jsonFrom<{ applications: DeveloperApplicationRecord[] }>(
    await request.get(
      `/api/developer-applications?projectId=${encodeURIComponent(projectId)}&limit=100`,
    ),
    "load stale visual fixtures",
  );
  for (const application of body.applications) {
    if (
      application.status === "archived" ||
      !/^(Developer Console Visual|Developer Console Debug|Combined application) /.test(
        application.displayName,
      )
    ) {
      continue;
    }
    await expectOk(
      await request.post(applicationPath(application, "/archive"), {
        data: { expectedRevision: application.revision },
        headers,
      }),
      `archive stale visual fixture ${application.applicationId}`,
    );
  }
}
