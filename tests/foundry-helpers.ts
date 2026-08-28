import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Page
} from "@playwright/test";
import pg from "pg";

export const mobileViewport = { width: 390, height: 844 };

export type ResponsiveViewport = {
  label: string;
  size: { width: number; height: number };
};

export const zh = {
  agentStudio: "AIP 智能体工作室",
  codeCards: ["管道", "函数", "分析", "模型", "应用"],
  codeDeveloperTools: "开发者工具",
  logicMetricNoSourceConnector: "无需源系统连接器",
  logicEvalFilterAll: "全部",
  logicEvalFilterFailed: "失败",
  logicEvalFilterPassed: "已通过",
  logicEvalComparison: "评测对比",
  logicEvalSelected: "选中",
  logicEvalNoFilterCases: "没有匹配当前筛选的用例",
  logicRunInputValue: "core.objects",
  logicRunSecondInputValue: "core.logic",
  logicRail: ["配置", "预览", "批量测试", "评测", "运行", "版本", "使用情况"],
  logicRuntimePrompt: "源无关的逻辑函数",
  logicRuntimeSummary: "运行时摘要逻辑",
  logicRuntimeSummaryEval: "运行时摘要冒烟评测",
  productRail: [
    "AIP 逻辑",
    "AIP 智能体工作室",
    "应用市场",
    "数据连接器",
    "管道构建器",
    "工作流关系",
    "Contour",
    "代码仓库",
    "本体"
  ],
  searchAgents: "搜索智能体..."
};

export function configureFoundryTest(): void {
  test.beforeEach(async ({ page, request }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("platform-foundry-locale", "zh-CN");
      window.localStorage.setItem("platform-foundry-product-rail", "expanded");
    });
    await Promise.all([
      authenticateFoundryRequest(request),
      authenticateFoundryRequest(page.context().request)
    ]);
  });

  test.afterEach(async ({ page, request }) => {
    await Promise.all([
      logoutFoundryRequest(page.context().request),
      logoutFoundryRequest(request)
    ]);
  });
}

let dotEnvLoaded = false;

function loadTestDotEnv(): void {
  if (dotEnvLoaded) return;
  dotEnvLoaded = true;
  const path = resolve(process.cwd(), ".env");
  if (!existsSync(path)) return;
  const raw = readFileSync(path, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] ??= value;
  }
}

function testEnvValue(...names: string[]): string | undefined {
  loadTestDotEnv();
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function foundryTestNamespace(): string {
  return testEnvValue(
    "PLATFORM_FOUNDRY_TEST_NAMESPACE",
    "PLATFORM_FOUNDRY_RUNTIME_ID",
    "PLATFORM_FOUNDRY_RUNTIME_ID"
  ) ?? "foundry-platform";
}

async function deleteFoundryProjectArtifacts(
  client: pg.PoolClient,
  namespace: string,
  projectIds: string[]
): Promise<void> {
  if (!projectIds.length) return;
  const legacyRecords = await client.query<{ available: boolean }>(
    "select to_regclass('public.platform_records') is not null as available"
  );
  if (!legacyRecords.rows[0]?.available) {
    const resources = await client.query(
      `select kernel_resource_id
       from platform_project_resource_search_projection
       where namespace = $1 and project_id = any($2::text[])`,
      [namespace, projectIds]
    );
    const kernelResourceIds = resources.rows.map((row) => String(row.kernel_resource_id));
    for (const table of [
      "platform_project_resource_file_manifests",
      "platform_project_resource_file_branches",
      "platform_project_resource_file_transaction_refs",
      "platform_project_resource_file_transactions",
      "platform_project_resource_files",
      "platform_project_resource_file_summary"
    ]) {
      await client.query(
        `delete from ${table} where namespace = $1 and project_id = any($2::text[])`,
        [namespace, projectIds]
      );
    }
    if (kernelResourceIds.length) {
      await client.query(
        `delete from platform_resources
         where namespace = $1 and resource_id = any($2::text[]) and kind_id = 'platform.project-resource'`,
        [namespace, kernelResourceIds]
      );
    }
    await client.query(
      `delete from platform_project_resource_search_projection
       where namespace = $1 and project_id = any($2::text[])`,
      [namespace, projectIds]
    );
    await client.query(
      `delete from platform_project_resource_summary
       where namespace = $1 and project_id = any($2::text[])`,
      [namespace, projectIds]
    );
    // Dedicated audit events are append-only for the application role and remain as deletion evidence.
    await client.query(
      `delete from platform_projects
       where namespace = $1 and project_id = any($2::text[])`,
      [namespace, projectIds]
    );
    return;
  }
  const resources = await client.query(
    `select record_id
     from platform_records
     where namespace = $1
       and area = 'projects'
       and record_type = 'project-resource'
       and payload->>'projectId' = any($2::text[])`,
    [namespace, projectIds]
  );
  const resourceIds = resources.rows.map((row) => String(row.record_id));

  await client.query(
    `delete from platform_project_resource_files
     where namespace = $1 and project_id = any($2::text[])`,
    [namespace, projectIds]
  );
  await client.query(
    `delete from platform_events
     where namespace = $1
       and area = 'projects'
       and (
         record_id = any($2::text[])
         or record_id = any($3::text[])
         or payload->>'projectId' = any($2::text[])
       )`,
    [namespace, projectIds, resourceIds.length ? resourceIds : [""]]
  );
  await client.query(
    `delete from platform_records
     where namespace = $1
       and area = 'projects'
       and record_type = 'project-resource'
       and payload->>'projectId' = any($2::text[])`,
    [namespace, projectIds]
  );
  await client.query(
    `delete from platform_records
     where namespace = $1
       and area = 'projects'
       and record_type = 'project'
       and record_id = any($2::text[])`,
    [namespace, projectIds]
  );
}

async function cleanupFoundryProjectArtifactsByQuery(
  query: string,
  values: unknown[],
  dedicatedQuery: string
): Promise<void> {
  if (testEnvValue("PLATFORM_PERSISTENCE_MODE") === "memory") return;
  const connectionString = testEnvValue("FOUNDRY_DATABASE_URL", "DATABASE_URL");
  if (!connectionString) return;

  const namespace = foundryTestNamespace();
  const pool = new pg.Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query("begin");
    const legacyRecords = await client.query<{ available: boolean }>(
      "select to_regclass('public.platform_records') is not null as available"
    );
    const projects = await client.query(
      legacyRecords.rows[0]?.available ? query : dedicatedQuery,
      [namespace, ...values]
    );
    const projectIds = projects.rows.map((row) => String(row.record_id));
    await deleteFoundryProjectArtifacts(client, namespace, projectIds);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

export async function cleanupFoundryProjectArtifacts(projectKeys: string[]): Promise<void> {
  const keys = Array.from(new Set(projectKeys.map((key) => key.trim()).filter(Boolean)));
  if (!keys.length) return;
  await cleanupFoundryProjectArtifactsByQuery(
    `select record_id
     from platform_records
     where namespace = $1
       and area = 'projects'
       and record_type = 'project'
       and (record_id = any($2::text[]) or payload->>'name' = any($2::text[]))`,
    [keys],
    `select project_id as record_id
     from platform_projects
     where namespace = $1
       and (project_id = any($2::text[]) or name = any($2::text[]))`
  );
}

export async function cleanupFoundryProjectTestArtifacts(): Promise<void> {
  await cleanupFoundryProjectArtifactsByQuery(
    `select record_id
     from platform_records
     where namespace = $1
       and area = 'projects'
       and record_type = 'project'
       and (
         record_id like 'project-playwright-project-%'
         or record_id like 'project-contour-smoke-%'
         or payload->>'name' like 'Playwright Project %'
         or payload->>'name' like 'Contour Smoke %'
         or payload->>'description' = 'Created by Playwright to verify backend persistence.'
         or payload->>'description' = 'Contour smoke project'
       )`,
    [],
    `select project_id as record_id
     from platform_projects
     where namespace = $1
       and (
         project_id like 'project-playwright-project-%'
         or project_id like 'project-contour-smoke-%'
         or name like 'Playwright Project %'
         or name like 'Contour Smoke %'
         or payload->>'description' = 'Created by Playwright to verify backend persistence.'
         or payload->>'description' = 'Contour smoke project'
       )`
  );
}

export async function foundryMutationHeaders(request: APIRequestContext): Promise<Record<string, string>> {
  const sessionResponse = await request.get("/api/v1/auth/session");
  if (!sessionResponse.ok()) {
    throw new Error(`Unable to refresh the Foundry auth session for CSRF (${sessionResponse.status()}).`);
  }
  const state = await request.storageState();
  const csrfToken = state.cookies.find((cookie) => cookie.name === "platform_csrf")?.value;
  if (!csrfToken) {
    throw new Error("Cookie-authenticated Foundry mutations require a platform_csrf cookie.");
  }
  return {
    "X-Platform-CSRF-Token": csrfToken
  };
}

export async function createGovernanceReviewerRequest(): Promise<APIRequestContext> {
  const username = testEnvValue("PLATFORM_GOVERNANCE_REVIEWER_USERNAME");
  const password = testEnvValue("PLATFORM_GOVERNANCE_REVIEWER_PASSWORD");
  if (!username || !password) {
    throw new Error("Governance reviewer credentials are not configured for dual-control acceptance.");
  }
  const apiPort = testEnvValue("PLAYWRIGHT_API_PORT", "PLATFORM_API_PORT") ?? "8790";
  const baseURL = testEnvValue("PLAYWRIGHT_API_URL") ?? `http://127.0.0.1:${apiPort}`;
  const reviewer = await playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { "X-Requested-With": "XMLHttpRequest" }
  });
  const tenant = foundryAuthTenantScope();
  const login = await reviewer.post("/api/v1/auth/login", {
    headers: { "Sec-Fetch-Site": "same-origin" },
    data: { usernameOrEmail: username, password, ...tenant }
  });
  if (!login.ok()) {
    const reason = await login.text().catch(() => "");
    await reviewer.dispose();
    throw new Error(`Governance reviewer login failed (${login.status()}): ${reason}`);
  }
  const sessionResponse = await reviewer.get("/api/v1/auth/session");
  const session = sessionResponse.ok()
    ? await sessionResponse.json() as {
      authenticated?: boolean;
      user?: { username?: string };
    }
    : {};
  if (!session.authenticated || session.user?.username !== username) {
    await reviewer.dispose();
    throw new Error("Governance reviewer session did not resolve to the configured current-system identity.");
  }
  return reviewer;
}

async function authenticateFoundryRequest(request: APIRequestContext): Promise<void> {
  const statusResponse = await request.get("/api/v1/auth/status");
  expect(statusResponse.ok()).toBeTruthy();
  const status = await statusResponse.json() as { requireLogin?: boolean; bootstrapRequired?: boolean };
  if (!status.requireLogin) return;

  const sessionResponse = await request.get("/api/v1/auth/session");
  if (sessionResponse.ok()) {
    const session = await sessionResponse.json() as { authenticated?: boolean };
    if (session.authenticated) return;
  }

  const username = testEnvValue("PLATFORM_AUTH_DEV_ADMIN_USERNAME", "PLATFORM_AUTH_DEV_ADMIN_USERNAME") ?? "admin";
  const password = testEnvValue("PLATFORM_AUTH_DEV_ADMIN_PASSWORD", "PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
  if (!password) {
    throw new Error("PLATFORM_AUTH_REQUIRED is enabled but PLATFORM_AUTH_DEV_ADMIN_PASSWORD is not set for Playwright tests.");
  }

  const tenant = foundryAuthTenantScope();
  let loginResponse = status.bootstrapRequired
    ? await request.post("/api/v1/auth/bootstrap", {
        headers: { "Sec-Fetch-Site": "same-origin" },
        data: {
          username,
          displayName: testEnvValue("PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME", "PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME") ?? "Platform Admin",
          email: testEnvValue("PLATFORM_AUTH_DEV_ADMIN_EMAIL", "PLATFORM_AUTH_DEV_ADMIN_EMAIL"),
          password,
          ...tenant
        }
      })
    : await request.post("/api/v1/auth/login", {
        headers: { "Sec-Fetch-Site": "same-origin" },
        data: {
          usernameOrEmail: username,
          password,
          ...tenant
        }
      });
  if (status.bootstrapRequired && loginResponse.status() === 409) {
    loginResponse = await request.post("/api/v1/auth/login", {
      headers: { "Sec-Fetch-Site": "same-origin" },
      data: {
        usernameOrEmail: username,
        password,
        ...tenant
      }
    });
  }
  if (!loginResponse.ok()) {
    const responseText = await loginResponse.text().catch(() => "");
    let reason = responseText.trim();
    try {
      const parsed = JSON.parse(responseText) as { error?: unknown; message?: unknown };
      reason = typeof parsed.message === "string"
        ? parsed.message
        : typeof parsed.error === "string" ? parsed.error : reason;
    } catch {
      undefined;
    }
    throw new Error(
      `Playwright authentication failed (${loginResponse.status()}): ${reason || "No server reason returned."}`
    );
  }
}

function foundryAuthTenantScope(): { organizationId: string; spaceId: string } {
  return {
    organizationId: testEnvValue("PLATFORM_AUTH_TEST_ORGANIZATION_ID", "PLATFORM_AUTH_DEV_ADMIN_ORGANIZATION_ID") ?? "platform",
    spaceId: testEnvValue("PLATFORM_AUTH_TEST_SPACE_ID", "PLATFORM_AUTH_DEV_ADMIN_SPACE_ID") ?? "platform-default"
  };
}

async function logoutFoundryRequest(request: APIRequestContext): Promise<void> {
  try {
    await request.post("/api/v1/auth/logout");
  } catch {
    undefined;
  }
}

export async function openFoundrySection(page: Page, section: string, extraParams: Record<string, string> = {}) {
  const params = new URLSearchParams({ section, ...extraParams });
  await page.goto(`/foundry/?${params.toString()}`, { waitUntil: "domcontentloaded" });
  await page.locator(".app-shell").waitFor({ state: "visible" });
  await page.evaluate(async () => {
    if ("fonts" in document) await document.fonts.ready;
  });
  if (section === "workflowLineage" && extraParams.workflowLineageView === "graph") {
    if (extraParams.openSavedGraph === "1") {
      await page.locator(".workflow-lineage-notice").waitFor({ state: "visible" });
    }
    const graphReady = page.locator(".workflow-lineage-node").first().or(page.locator(".workflow-lineage-empty-graph"));
    await graphReady.waitFor({ state: "visible" });
    if (await page.locator(".workflow-lineage-node").count()) {
      // A saved graph may restore an open responsive details panel over the
      // bottom-left zoom tools. Fit is test setup, so dispatch it even when
      // that persisted panel state intercepts the pointer hit target.
      await page.locator(".workflow-lineage-zoom-tools button").nth(2).click({ force: true });
    }
  }
}

export async function expectAppShellWithinViewport(page: Page, viewport: ResponsiveViewport, label = "app shell") {
  const shellWidth = await page.locator(".app-shell").evaluate((element) => Math.ceil(element.getBoundingClientRect().width));
  expect(shellWidth, label).toBeLessThanOrEqual(viewport.size.width + 1);
}

export async function expectZoomReadoutToChange(page: Page, controlsSelector: string, readoutSelector: string) {
  const readout = page.locator(readoutSelector).first();
  await expect(readout).toBeVisible();
  const before = await readout.innerText();
  const percentage = Number.parseInt(before.replace(/[^\d]/g, ""), 10);
  const buttonIndex = Number.isFinite(percentage) && percentage >= 145 ? 1 : 0;
  await page.locator(`${controlsSelector} button`).nth(buttonIndex).click();
  await expect(readout).not.toHaveText(before);
}

export async function expectNoPageOverflow(page: Page, label = "page overflow") {
  const overflow = await page.evaluate(() => {
    const documentWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    return Math.ceil(documentWidth - window.innerWidth);
  });
  expect(overflow, label).toBeLessThanOrEqual(1);
}
