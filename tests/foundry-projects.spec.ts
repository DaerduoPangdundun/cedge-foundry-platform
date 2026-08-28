import { expect, test } from "@playwright/test";
import { cleanupFoundryProjectTestArtifacts, configureFoundryTest } from "./foundry-helpers";

configureFoundryTest();

test.beforeEach(async () => {
  await cleanupFoundryProjectTestArtifacts();
});

test.afterEach(async () => {
  await cleanupFoundryProjectTestArtifacts();
});

test("Files creates persisted projects and resources without legacy localStorage drafts", async ({ page, request }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("platform-foundry-locale", "en-US");
    window.localStorage.setItem("platform-foundry-product-rail", "expanded");
  });

  const stamp = Date.now();
  const projectName = `Playwright Project ${stamp}`;
  const resourceName = `Playwright Folder ${stamp}`;
  const linkName = `Playwright Link ${stamp}`;
  const linkUrl = `https://example.test/specs/${stamp}`;
  const uploadName = "Uploaded files 1";
  const uploadFileNames = [`requirements-${stamp}.txt`, `drawing-${stamp}.step`];
  const uploadFileContent = new Map(uploadFileNames.map((fileName) => [fileName, `test file ${fileName}`]));
  const renamedResourceName = `Renamed Folder ${stamp}`;
  const projectRequests: string[] = [];
  page.on("request", (projectRequest) => {
    const requestUrl = projectRequest.url();
    if (!requestUrl.includes("/api/projects")) return;
    projectRequests.push(`${projectRequest.method()} ${new URL(requestUrl).pathname}`);
  });

  await page.goto("/foundry/?section=files", { waitUntil: "domcontentloaded" });
  await page.locator(".app-shell").waitFor({ state: "visible" });
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await expect(page.getByText("Manufacturing Operations Demo").first()).toBeVisible();
  await expect(page.getByText("Platform Infrastructure")).toHaveCount(0);

  const beforeStorage = await page.evaluate(() => ({
    projects: window.localStorage.getItem("platform-foundry-local-file-projects"),
    resources: window.localStorage.getItem("platform-foundry-local-project-resources")
  }));

  let newProjectButton = page.getByRole("button", { name: "New project" });
  if (await newProjectButton.count() === 0) {
    const projectBreadcrumb = page.locator(".project-path button").first();
    if (await projectBreadcrumb.count()) {
      await projectBreadcrumb.click();
    }
    newProjectButton = page.getByRole("button", { name: "New project" });
  }
  await newProjectButton.first().click();

  const projectModal = page.locator("form.project-modal").filter({ hasText: "Create new project" });
  await expect(projectModal).toBeVisible();
  await projectModal.locator("textarea").nth(0).fill(projectName);
  await projectModal.locator("textarea").nth(1).fill("Created by Playwright to verify backend persistence.");
  await projectModal.locator("button[type='submit']").click();
  await expect(page.getByText(projectName).first()).toBeVisible();
  await expect(page.locator(".project-sidebar-description")).toContainText("Created by Playwright to verify backend persistence.");
  await expect(page.locator(".project-workspace__sidebar textarea")).toHaveCount(0);

  await page.locator(".project-content-toolbar").getByRole("button", { name: /^New$/ }).click();
  await page.locator(".project-create-option").filter({ hasText: "Folder" }).first().click();

  const resourceModal = page.locator("form.project-resource-modal");
  await expect(resourceModal).toBeVisible();
  await resourceModal.locator("input").first().fill(resourceName);
  await resourceModal.locator("button[type='submit']").click();
  await expect(page.getByText(resourceName).first()).toBeVisible();
  await expect(page.locator(".project-workspace__details").getByText("Resource details")).toBeVisible();
  await expect(page.locator(".project-workspace__details").getByText("Resource type")).toBeVisible();

  await page.locator(".project-content-toolbar").getByRole("button", { name: /^New$/ }).click();
  await page.locator(".project-create-option").filter({ hasText: "Web link" }).first().click();
  await expect(resourceModal).toBeVisible();
  await resourceModal.locator("input").nth(0).fill(linkName);
  await resourceModal.locator("input").nth(1).fill(linkUrl);
  await resourceModal.locator("button[type='submit']").click();
  await expect(page.getByText(linkName).first()).toBeVisible();
  await expect(page.locator(".project-workspace__details a.project-resource-source-link").filter({ hasText: linkUrl })).toBeVisible();

  await page.locator(".project-content-toolbar").getByRole("button", { name: /^New$/ }).click();
  await page.locator(".project-create-option").filter({ hasText: "Upload files" }).first().click();
  await expect(resourceModal).toBeVisible();
  await resourceModal.locator("input[type='file']").setInputFiles(uploadFileNames.map((fileName) => ({
    name: fileName,
    mimeType: "text/plain",
    buffer: Buffer.from(uploadFileContent.get(fileName)!)
  })));
  await resourceModal.locator("button[type='submit']").click();
  await expect(page.getByText(uploadName).first()).toBeVisible();
  await expect(page.locator(".project-workspace__details").getByText("File count")).toBeVisible();
  await expect(page.locator(".project-workspace__details").getByText("Uploaded file names")).toBeVisible();
  await expect(page.locator(".project-workspace__details").getByText(uploadFileNames.join(", "))).toBeVisible();
  await expect(page.locator(".project-workspace__details").getByRole("heading", { name: "Uploaded files" })).toBeVisible();
  await expect(page.locator(".project-workspace__details").getByText(uploadFileNames[0]).first()).toBeVisible();
  await expect(page.locator(".project-workspace__details").getByText(uploadFileNames[1]).first()).toBeVisible();

  const afterStorage = await page.evaluate(() => ({
    projects: window.localStorage.getItem("platform-foundry-local-file-projects"),
    resources: window.localStorage.getItem("platform-foundry-local-project-resources")
  }));

  expect(beforeStorage).toEqual({ projects: null, resources: null });
  expect(afterStorage).toEqual({ projects: null, resources: null });
  expect(projectRequests).toContain("POST /api/projects");

  const projectListResponse = await request.get("/api/projects");
  expect(projectListResponse.ok()).toBeTruthy();
  const projectList = await projectListResponse.json() as {
    projects: Array<{ projectId: string; name: string }>;
  };
  expect(projectList.projects.some((item) => item.name === "Platform Infrastructure")).toBe(false);
  const project = projectList.projects.find((item) => item.name === projectName);
  expect(project).toBeTruthy();

  const resourceListResponse = await request.get(`/api/projects/${encodeURIComponent(project!.projectId)}/resources`);
  expect(resourceListResponse.ok()).toBeTruthy();
  const resourceList = await resourceListResponse.json() as {
    resources: Array<{
      resourceId: string;
      name: string;
      projectId: string;
      sourceUrl?: string;
      fileCount?: number;
      fileNames?: string[];
      files?: Array<{ fileId: string; fileName: string; mimeType?: string; sizeBytes: number; sha256: string }>;
    }>;
  };
  expect(resourceList.resources).toContainEqual(expect.objectContaining({
    name: resourceName,
    projectId: project!.projectId
  }));
  expect(resourceList.resources).toContainEqual(expect.objectContaining({
    name: linkName,
    projectId: project!.projectId,
    sourceUrl: linkUrl
  }));
  const uploadedResource = resourceList.resources.find((item) => item.name === uploadName);
  expect(uploadedResource).toMatchObject({
    projectId: project!.projectId,
    fileCount: uploadFileNames.length,
    fileNames: uploadFileNames
  });
  expect(uploadedResource?.files?.map((file) => file.fileName)).toEqual(uploadFileNames);
  expect(uploadedResource?.files?.[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);

  const filesResponse = await request.get(`/api/projects/${encodeURIComponent(project!.projectId)}/resources/${encodeURIComponent(uploadedResource!.resourceId)}/files`);
  expect(filesResponse.ok()).toBeTruthy();
  const filesList = await filesResponse.json() as {
    files: Array<{ fileId: string; fileName: string; mimeType?: string; sizeBytes: number; sha256: string }>;
  };
  expect(filesList.files.map((file) => file.fileName).sort()).toEqual([...uploadFileNames].sort());
  const downloadResponse = await request.get(`/api/projects/${encodeURIComponent(project!.projectId)}/resources/${encodeURIComponent(uploadedResource!.resourceId)}/files/${encodeURIComponent(filesList.files[0].fileId)}`);
  expect(downloadResponse.ok()).toBeTruthy();
  expect(await downloadResponse.text()).toBe(uploadFileContent.get(filesList.files[0].fileName));

  await page.goto("/foundry/?section=files", { waitUntil: "domcontentloaded" });
  await page.locator(".app-shell").waitFor({ state: "visible" });
  await page.waitForLoadState("networkidle").catch(() => undefined);
  if (await page.getByText(linkName).count() === 0) {
    const projectBreadcrumb = page.locator(".project-path button").first();
    if (await projectBreadcrumb.count()) {
      await projectBreadcrumb.click();
    }
    await expect(page.getByText(projectName).first()).toBeVisible();
    await page.getByText(projectName).first().click();
  }
  await expect(page.getByText(linkName).first()).toBeVisible();
  await page.locator("tr", { hasText: linkName }).first().click();
  await expect(page.locator(".project-workspace__details").getByText("Resource details")).toBeVisible();

  const resourceRow = page.locator("tr", { hasText: linkName }).first();
  await expect(resourceRow).toBeVisible();
  await resourceRow.click({ button: "right" });
  const contextMenu = page.locator(".project-file-context-menu");
  await expect(contextMenu).toBeVisible();
  await expect(contextMenu.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
  await expect(contextMenu.getByRole("menuitem", { name: "Copy RID" })).toBeVisible();
  await contextMenu.getByRole("menuitem", { name: "Rename" }).click();
  const renameModal = page.locator("form.project-resource-modal").filter({ hasText: "Rename item" });
  await expect(renameModal).toBeVisible();
  await renameModal.locator("input").first().fill(renamedResourceName);
  await renameModal.locator("button[type='submit']").click();
  await expect(page.getByText(renamedResourceName).first()).toBeVisible();

  const renamedListResponse = await request.get(`/api/projects/${encodeURIComponent(project!.projectId)}/resources`);
  expect(renamedListResponse.ok()).toBeTruthy();
  const renamedList = await renamedListResponse.json() as {
    resources: Array<{ name: string; projectId: string; resourceId: string }>;
  };
  const renamedResource = renamedList.resources.find((item) => item.name === renamedResourceName);
  expect(renamedResource).toBeTruthy();

  const renamedRow = page.locator("tr", { hasText: renamedResourceName }).first();
  await renamedRow.getByRole("button", { name: "Delete resource" }).click();
  const deleteModal = page.locator(".repository-confirm-modal").filter({ hasText: "Delete resource" });
  await expect(deleteModal).toBeVisible();
  await deleteModal.getByRole("button", { name: "Delete resource" }).click();
  await expect(page.locator("tr", { hasText: renamedResourceName })).toHaveCount(0);

  const activeAfterDeleteResponse = await request.get(`/api/projects/${encodeURIComponent(project!.projectId)}/resources`);
  expect(activeAfterDeleteResponse.ok()).toBeTruthy();
  const activeAfterDelete = await activeAfterDeleteResponse.json() as {
    resources: Array<{ name: string; resourceId: string }>;
  };
  expect(activeAfterDelete.resources.some((item) => item.resourceId === renamedResource!.resourceId)).toBe(false);

  const archivedResponse = await request.get(`/api/projects/${encodeURIComponent(project!.projectId)}/resources?status=archived`);
  expect(archivedResponse.ok()).toBeTruthy();
  const archivedList = await archivedResponse.json() as {
    resources: Array<{ name: string; resourceId: string; status: string }>;
  };
  expect(archivedList.resources).toContainEqual(expect.objectContaining({
    name: renamedResourceName,
    resourceId: renamedResource!.resourceId,
    status: "archived"
  }));
});
