import { describe, expect, it } from "vitest";
import { generatedTextToWebsite } from "../packages/shared/src/ai-output";
import { htmlToWebsite } from "../packages/shared/src/html-import";
import { hashPassword, verifyPassword } from "../apps/web/lib/credentials";
import { createSessionToken, verifySessionToken } from "../apps/web/lib/auth";
import { isPublicIPv4, validateSourceUrl } from "../apps/web/lib/safe-crawl";
import { readRequestBodyWithinLimit } from "../apps/web/lib/read-limited-body";

describe("bounded request bodies", () => {
  it("accepts content at the byte limit and rejects an oversized stream", async () => {
    const accepted = await readRequestBodyWithinLimit(new Request("http://localhost", { method: "POST", body: "abc" }), 3);
    expect(accepted?.toString()).toBe("abc");

    const rejected = await readRequestBodyWithinLimit(new Request("http://localhost", { method: "POST", body: "abcd" }), 3);
    expect(rejected).toBeNull();
  });
});

describe("authentication primitives", () => {
  it("verifies salted scrypt passwords and rejects mismatches", () => {
    const encoded = hashPassword("test-password-with-sufficient-length");
    expect(verifyPassword("test-password-with-sufficient-length", encoded)).toBe(true);
    expect(verifyPassword("wrong-password", encoded)).toBe(false);
  });

  it("signs expiring sessions and rejects tampering", () => {
    const original = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "test-secret-with-more-than-32-bytes-for-authentication";
    try {
      const token = createSessionToken("user-id", Math.floor(Date.now() / 1000) + 60);
      expect(verifySessionToken(token)?.sub).toBe("user-id");
      expect(verifySessionToken(`${token}x`)).toBeNull();
      expect(verifySessionToken(createSessionToken("user-id", 1))).toBeNull();
    } finally {
      if (original === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = original;
    }
  });
});

describe("safe imported content", () => {
  it("drops executable HTML and blocks active link schemes", () => {
    const website = htmlToWebsite(
      "<html><head><title>Safe page</title></head><body><main><h1>Hello</h1><script>alert(1)</script><a href='javascript:alert(1)'>Open</a></main></body></html>",
      "import-id"
    );
    expect(website.title).toBe("Safe page");
    const main = website.root.children[0];
    expect(main.children.some((node) => node.tagName === "script")).toBe(false);
    expect(main.children.find((node) => node.type === "link")?.props.href).toBe("#");
  });

  it("enforces HTML size and structural budgets", () => {
    expect(() => htmlToWebsite("x".repeat(5 * 1024 * 1024 + 1), "too-large"))
      .toThrow("HTML document exceeds the 5 MB parsing limit");
    const excessiveNodes = `<html><body>${"<div></div>".repeat(1002)}</body></html>`;
    expect(() => htmlToWebsite(excessiveNodes, "too-many"))
      .toThrow("Imported HTML exceeds structural limits");
  });

  it("turns validated AI structured output into canonical Website IR", () => {
    const website = generatedTextToWebsite(JSON.stringify({
      title: "Calm Gardens",
      intro: "Thoughtful outdoor spaces.",
      primaryColor: "#223322",
      backgroundColor: "#eeeecc",
      sections: [{ heading: "Our approach", body: "Built with local plants.", ctaText: "Explore" }]
    }), "new-id");
    expect(website.root.children).toHaveLength(2);
    expect(website.root.children[0].children[0].props.text).toBe("Calm Gardens");
    expect(() => generatedTextToWebsite("not-json", "new-id")).toThrow();
  });
});

describe("SSRF URL policy", () => {
  it("rejects private and special-use IPv4 ranges", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.20.1.2", "192.168.1.1", "169.254.169.254", "100.64.0.1", "224.0.0.1"]) {
      expect(isPublicIPv4(address)).toBe(false);
    }
    expect(isPublicIPv4("1.1.1.1")).toBe(true);
  });

  it("rejects local hosts and nonstandard ports", () => {
    expect(() => validateSourceUrl(new URL("http://127.0.0.1/"))).toThrow();
    expect(() => validateSourceUrl(new URL("https://example.com:8443/"))).toThrow();
    expect(() => validateSourceUrl(new URL("https://user:pass@example.com/"))).toThrow();
  });
});
