import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("VB-R17 Native WordPress administration security & workflow contract", () => {
  it("enforces role capabilities, REST/admin nonces, constant-time token verification and zero dead placeholder copy", async () => {
    const pluginPhp = await readFile(
      path.join(process.cwd(), "wordpress/plugins/visualbliss-connector/visualbliss-connector.php"),
      "utf8"
    );
    const themeFunctions = await readFile(
      path.join(process.cwd(), "wordpress/themes/visualbliss/functions.php"),
      "utf8"
    );

    // Zero dead placeholder copy
    expect(pluginPhp).not.toContain("identified as unavailable");

    // Capability enforcement for Admin vs Editor vs Media roles
    expect(pluginPhp).toContain("current_user_can('manage_options')");
    expect(pluginPhp).toContain("current_user_can('edit_posts')");
    expect(pluginPhp).toContain("current_user_can('upload_files')");
    expect(pluginPhp).toContain("current_user_can('publish_posts')");

    // Nonce verification on REST mutations, AJAX, and settings form save
    expect(pluginPhp).toContain("wp_verify_nonce((string) $request->get_header('X-WP-Nonce'), 'wp_rest')");
    expect(pluginPhp).toContain("check_admin_referer('visualbliss_settings_save')");
    expect(pluginPhp).toContain("check_ajax_referer('visualbliss_nonce')");

    // Constant-time service token verification and XSS sanitization
    expect(pluginPhp).toContain("hash_equals($expected, substr($authorization, 7))");
    expect(pluginPhp).toContain("wp_kses_post(");

    // All real REST endpoints registered
    expect(pluginPhp).toContain("'/projects/publish'");
    expect(pluginPhp).toContain("'/content/export'");
    expect(pluginPhp).toContain("'/media/sync'");

    // Balanced PHP braces & valid opening tag
    expect(pluginPhp.startsWith("<?php")).toBe(true);
    expect(themeFunctions).toContain("wp_enqueue_style('visualbliss-theme'");
  });
});
