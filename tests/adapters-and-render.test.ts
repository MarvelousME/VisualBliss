import { describe, expect, it } from "vitest";
import {
  craftjsToIR, demoWebsite, grapesjsToIR, irToCraftjs, irToGrapesJS, irToPuck,
  puckToIR, renderWebsiteHtml, renderWebsiteMarkup
} from "../packages/shared/src";

describe("editor adapter round trips", () => {
  it.each([
    ["GrapesJS", (website: ReturnType<typeof demoWebsite>) => {
      const exported = irToGrapesJS(website);
      return grapesjsToIR({ title: website.title, rootStyles: exported.rootStyles, components: exported.components }, website.projectId);
    }],
    ["Puck", (website: ReturnType<typeof demoWebsite>) => {
      const exported = irToPuck(website);
      return puckToIR({ title: website.title, rootProps: exported.rootProps, content: exported.content }, website.projectId);
    }],
    ["Craft.js", (website: ReturnType<typeof demoWebsite>) => {
      const exported = irToCraftjs(website);
      return craftjsToIR(exported, website.projectId);
    }]
  ])("%s preserves supported hierarchy, IDs, text, links and styles", (_engine, roundTrip) => {
    const original = demoWebsite();
    const converted = roundTrip(original);
    expect(converted.report.unsupportedNodes).toEqual([]);
    expect(converted.website.root.children[0].id).toBe(original.root.children[0].id);
    expect(converted.website.root.children[0].children.map((node) => node.id))
      .toEqual(original.root.children[0].children.map((node) => node.id));
    expect(converted.website.root.children[0].children[0].props.text).toBe("Build remarkable digital places.");
    expect(converted.website.root.children[0].children[1].props.href).toBe("#");
    expect(converted.website.root.styles.base.background).toBe(original.root.styles.base.background);
    expect(converted.website.root.children[0].styles.base.padding).toBe("72px 8%");
  });

  it("reports unsupported editor components instead of silently claiming full fidelity", () => {
    const converted = grapesjsToIR({
      components: [{ id: "custom-widget-1", tagName: "custom-widget", components: [] }]
    });
    expect(converted.report.unsupportedNodes).toContain("custom-widget-1");
    expect(converted.report.warnings).not.toHaveLength(0);
  });
});

describe("safe Website IR rendering", () => {
  it("uses allowlisted tags and escapes text and attributes while rejecting active URLs and CSS fetches", () => {
    const website = demoWebsite();
    const heading = website.root.children[0].children[0];
    heading.tagName = "script";
    heading.props.text = `<script>alert("x")</script>`;
    const cta = website.root.children[0].children[1];
    cta.props.href = "javascript:alert(1)";
    cta.styles.base.background = "url(https://attacker.invalid/track)";

    const markup = renderWebsiteMarkup(website);
    expect(markup).not.toContain("<script>");
    expect(markup).toContain("&lt;script&gt;");
    expect(markup).not.toContain("javascript:");
    expect(markup).not.toContain("attacker.invalid");
    expect(renderWebsiteHtml(website)).toContain("Content-Security-Policy");
  });
});
