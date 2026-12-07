import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET as getProjects } from "../apps/web/app/api/projects/route";
import { POST as generate } from "../apps/web/app/api/ai/generate/route";
import { matchesTrustedOrigin } from "../apps/web/lib/auth";

describe("API authentication boundaries", () => {
  it("accepts only the configured origin and equivalent loopback aliases", () => {
    expect(matchesTrustedOrigin("http://127.0.0.1:2052", "http://localhost:2052")).toBe(true);
    expect(matchesTrustedOrigin("http://localhost:2052", "http://localhost:2052")).toBe(true);
    expect(matchesTrustedOrigin("http://127.0.0.1:2053", "http://localhost:2052")).toBe(false);
    expect(matchesTrustedOrigin("https://127.0.0.1:2052", "http://localhost:2052")).toBe(false);
    expect(matchesTrustedOrigin("http://localhost:2052/path", "http://localhost:2052")).toBe(false);
    expect(matchesTrustedOrigin("https://attacker.example", "https://visualbliss.example")).toBe(false);
  });

  it("does not accept an untrusted tenant header as identity", async () => {
    const request = new NextRequest("http://localhost/api/projects", {
      headers: { "x-tenant-id": "attacker-controlled-tenant" }
    });
    const response = await getProjects(request);
    expect(response.status).toBe(401);
  });

  it("rejects AI generation before contacting a provider when unauthenticated", async () => {
    const request = new NextRequest("http://localhost/api/ai/generate", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": "forged" },
      body: JSON.stringify({ prompt: "Build a website" })
    });
    const response = await generate(request);
    expect(response.status).toBe(401);
  });
});
