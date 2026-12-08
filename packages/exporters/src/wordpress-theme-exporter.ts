import { renderPageMarkup, type WebsiteIR } from "@visualbliss/shared";
import { compileMotionRuntimeJs } from "@visualbliss/motion";
import {
  buildAllPagesCss,
  buildInteractionsRuntimeJs,
  collectExportUnsupportedFeatures,
  resolveBundledAssets,
  safeSlug,
  type ExportBundleResult,
  type ExportManifest,
  type ExportOptions
} from "./static-html-exporter";
import { createZipBuffer, type ZipBundleFile } from "./zip-writer";

function phpSingleQuoteEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export function exportWordPressThemeBundle(website: WebsiteIR, options?: ExportOptions): ExportBundleResult {
  const themeSlug = safeSlug(website.title);
  const files: ZipBundleFile[] = [];
  const bundled = resolveBundledAssets(website, `${themeSlug}/assets`, options?.assetBinaries);
  files.push(...bundled.files);

  const styleCss = `/*
Theme Name: ${website.title.replace(/\*\//g, "")}
Theme URI: https://visualbliss.local
Author: VisualBliss Enterprise
Description: Exported installable WordPress theme generated from VisualBliss Website IR v${website.schemaVersion}.
Version: 1.0.0
Requires at least: 6.4
Requires PHP: 8.3
License: GPL-2.0-or-later
Text Domain: ${themeSlug}
*/

${buildAllPagesCss(website)}
`;

  const functionsPhp = `<?php
if (!defined('ABSPATH')) exit;

add_action('after_setup_theme', function (): void {
    add_theme_support('title-tag');
    add_theme_support('post-thumbnails');
    add_theme_support('html5', ['search-form', 'comment-form', 'comment-list', 'gallery', 'caption', 'style', 'script']);
    register_nav_menus(['primary' => __('Primary Menu', '${phpSingleQuoteEscape(themeSlug)}')]);
});

add_action('wp_enqueue_scripts', function (): void {
    wp_enqueue_style('${phpSingleQuoteEscape(themeSlug)}-style', get_stylesheet_uri(), [], '1.0.0');
    wp_enqueue_script('${phpSingleQuoteEscape(themeSlug)}-motion', get_template_directory_uri() . '/assets/motion.js', [], '1.0.0', true);
    wp_enqueue_script('${phpSingleQuoteEscape(themeSlug)}-interactions', get_template_directory_uri() . '/assets/interactions.js', [], '1.0.0', true);
});
`;

  const headerPhp = `<?php if (!defined('ABSPATH')) exit; ?>
<!doctype html>
<html <?php language_attributes(); ?>>
<head>
  <meta charset="<?php bloginfo('charset'); ?>">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <?php wp_head(); ?>
</head>
<body <?php body_class(); ?>>
<?php wp_body_open(); ?>
`;

  const footerPhp = `<?php if (!defined('ABSPATH')) exit; ?>
<?php wp_footer(); ?>
</body>
</html>
`;

  const manifestPages: ExportManifest["pages"] = [];
  const homePage = website.pages.find((p) => p.isHome) ?? website.pages[0];
  const homeMarkup = renderPageMarkup(website, homePage.id, { inlineBaseStyles: false });

  const frontPagePhp = `<?php
if (!defined('ABSPATH')) exit;
get_header();
echo wp_kses_post('${phpSingleQuoteEscape(homeMarkup)}');
get_footer();
`;

  const indexPhp = `<?php
if (!defined('ABSPATH')) exit;
get_header();
if (have_posts()) {
    while (have_posts()) {
        the_post();
        the_content();
    }
} else {
    echo wp_kses_post('${phpSingleQuoteEscape(homeMarkup)}');
}
get_footer();
`;

  files.push(
    { path: `${themeSlug}/style.css`, content: styleCss },
    { path: `${themeSlug}/functions.php`, content: functionsPhp },
    { path: `${themeSlug}/header.php`, content: headerPhp },
    { path: `${themeSlug}/footer.php`, content: footerPhp },
    { path: `${themeSlug}/front-page.php`, content: frontPagePhp },
    { path: `${themeSlug}/index.php`, content: indexPhp },
    { path: `${themeSlug}/assets/motion.js`, content: compileMotionRuntimeJs(website.motion) },
    { path: `${themeSlug}/assets/interactions.js`, content: buildInteractionsRuntimeJs() }
  );
  manifestPages.push({ id: homePage.id, route: homePage.route, outputPath: `${themeSlug}/front-page.php` });

  for (const page of website.pages) {
    if (page.id === homePage.id) continue;
    const tplPath = `${themeSlug}/page-${safeSlug(page.slug)}.php`;
    const markup = renderPageMarkup(website, page.id, { inlineBaseStyles: false });
    const tplPhp = `<?php
/*
Template Name: ${page.title.replace(/\*\//g, "")}
*/
if (!defined('ABSPATH')) exit;
get_header();
echo wp_kses_post('${phpSingleQuoteEscape(markup)}');
get_footer();
`;
    files.push({ path: tplPath, content: tplPhp });
    manifestPages.push({ id: page.id, route: page.route, outputPath: tplPath });
  }

  const manifest: ExportManifest = {
    format: "wordpress",
    schemaVersion: website.schemaVersion,
    projectId: website.projectId,
    title: website.title,
    generatedAt: new Date().toISOString(),
    pages: manifestPages,
    assets: bundled.manifestAssets,
    unsupportedFeatures: collectExportUnsupportedFeatures(website)
  };
  files.push({ path: `${themeSlug}/visualbliss-export-manifest.json`, content: JSON.stringify(manifest, null, 2) + "\n" });

  return {
    zip: createZipBuffer(files),
    files,
    manifest,
    filename: `${themeSlug}-wp-theme.zip`
  };
}
