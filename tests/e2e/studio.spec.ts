import { test, expect } from "@playwright/test";
import { demoWebsite } from "../../packages/shared/src";

test("authenticated studio persists revisions and reports missing provider configuration", async ({ page }) => {
  const email = process.env.VISUALBLISS_ADMIN_EMAIL;
  const password = process.env.VISUALBLISS_ADMIN_PASSWORD;
  test.skip(!email || !password, "Set VisualBliss bootstrap credentials to run authenticated E2E.");

  await page.goto("/login");
  const anonymous = await page.evaluate(async () => {
    const response = await fetch("/api/projects", { headers: { "X-Tenant-ID": "demo" } });
    return response.status;
  });
  expect(anonymous).toBe(401);

  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Aster & Oak", { exact: true })).toBeVisible();
  const sessionCookie = (await page.context().cookies()).find((cookie) => cookie.name === "vb_session");
  expect(sessionCookie?.httpOnly).toBe(true);
  await page.getByRole("button", { name: "GrapesJS" }).click();
  await expect(page.locator(".gjs-editor")).toBeVisible();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByTitle("Aster & Oak responsive preview")).toBeVisible();

  const initialWebsite = demoWebsite();
  const created = await page.evaluate(async (website) => {
    const response = await fetch("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ website })
    });
    return { status: response.status, body: await response.json() };
  }, initialWebsite);
  expect(created.status).toBe(201);
  const projectId = created.body.id as string;
  const changedWebsite = { ...initialWebsite, title: "Persisted Studio Update" };
  const updated = await page.evaluate(async ({ id, website }) => {
    const response = await fetch(`/api/projects/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ website, label: "E2E update" })
    });
    return { status: response.status, body: await response.json() };
  }, { id: projectId, website: changedWebsite });
  expect(updated.status).toBe(200);
  expect(updated.body.website.title).toBe("Persisted Studio Update");

  const revisions = await page.evaluate(async (id) => {
    const response = await fetch(`/api/projects/${id}/revisions`);
    return response.json();
  }, projectId);
  expect(revisions.revisions).toHaveLength(2);

  const initialRevision = revisions.revisions.find((revision: { label: string }) => revision.label === "Initial revision");
  expect(initialRevision).toBeTruthy();
  const rollback = await page.evaluate(async ({ id, revisionId }) => {
    const response = await fetch(`/api/projects/${id}/revisions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ revisionId })
    });
    return response.status;
  }, { id: projectId, revisionId: initialRevision.id });
  expect(rollback).toBe(200);
  const restored = await page.evaluate(async (id) => {
    const response = await fetch(`/api/projects/${id}`);
    return response.json();
  }, projectId);
  expect(restored.project.ir.title).toBe(initialWebsite.title);

  const exported = await page.evaluate(async (website) => {
    const response = await fetch("/api/exports/html", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ website })
    });
    return { status: response.status, html: await response.text() };
  }, initialWebsite);
  expect(exported.status).toBe(200);
  expect(exported.html).toContain("<!doctype html>");
  expect(exported.html).toContain("Content-Security-Policy");

  const firstPublish = await page.evaluate(async (id) => {
    const response = await fetch(`/api/projects/${id}/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "draft" })
    });
    return { status: response.status, body: await response.json() };
  }, projectId);
  expect(firstPublish.status).toBe(200);
  expect(firstPublish.body.wordpress.status).toBe("draft");
  const repeatedPublish = await page.evaluate(async (id) => {
    const response = await fetch(`/api/projects/${id}/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "draft" })
    });
    return response.json();
  }, projectId);
  expect(repeatedPublish.wordpress.id).toBe(firstPublish.body.wordpress.id);

  const asset = await page.evaluate(async () => {
    const bytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0y8AAAAASUVORK5CYII="), (char) => char.charCodeAt(0));
    const form = new FormData();
    form.set("file", new File([bytes], "pixel.png", { type: "image/png" }));
    const response = await fetch("/api/assets", { method: "POST", body: form });
    return { status: response.status, asset: await response.json() };
  });
  expect(asset.status).toBe(201);
  const assetRead = await page.evaluate(async (id) => {
    const response = await fetch(`/api/assets/${id}`);
    return { status: response.status, cacheControl: response.headers.get("cache-control") };
  }, asset.asset.id);
  expect(assetRead.status).toBe(200);
  expect(assetRead.cacheControl).toBe("private, no-store");

  const serviceToken = process.env.WORDPRESS_SERVICE_TOKEN;
  if (serviceToken) {
    const serviceProject = await page.evaluate(async ({ token, website }) => {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "X-Tenant-ID": "demo" },
        body: JSON.stringify({ website })
      });
      return { status: response.status, body: await response.json() };
    }, { token: serviceToken, website: initialWebsite });
    expect(serviceProject.status).toBe(201);
    const crossTenantStatus = await page.evaluate(async (id) => (await fetch(`/api/projects/${id}`)).status, serviceProject.body.id);
    expect(crossTenantStatus).toBe(404);
    const crossTenantAssetStatus = await page.evaluate(async ({ id, token }) => (await fetch(`/api/assets/${id}`, { headers: { authorization: `Bearer ${token}` } })).status, { id: asset.asset.id, token: serviceToken });
    expect(crossTenantAssetStatus).toBe(404);
  }

  await page.getByPlaceholder("Describe a section, page or entire website...").fill("A botanical studio");
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.getByRole("status")).toContainText("Ollama provider is selected but OLLAMA_BASE_URL is not configured");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.context().cookies()).some((cookie) => cookie.name === "vb_session")).toBe(false);
});
