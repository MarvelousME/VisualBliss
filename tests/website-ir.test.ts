import { describe, expect, it } from "vitest";
import { demoWebsite, WebsiteIRSchema } from "../packages/shared/src";

describe("Website IR", () => {
  it("creates a valid canonical demo website", () => {
    const website = demoWebsite();
    expect(WebsiteIRSchema.parse(website).schemaVersion).toBe("1.0");
  });

  it("rejects invalid IR", () => {
    expect(() => WebsiteIRSchema.parse({ projectId: "x" })).toThrow();
  });
});
