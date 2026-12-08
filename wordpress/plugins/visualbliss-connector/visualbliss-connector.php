<?php
/**
 * Plugin Name: VisualBliss Connector
 * Plugin URI: https://visualbliss.local
 * Description: Native enterprise connector and bidirectional sync engine for VisualBliss Studio.
 * Version: 2.0.0
 * Requires PHP: 8.3
 * Author: VisualBliss
 */

if (!defined('ABSPATH')) exit;

final class VisualBliss_Connector {
    private const API_NAMESPACE = 'visualbliss/v1';

    public function __construct() {
        add_action('admin_menu', [$this, 'admin_menu']);
        add_action('rest_api_init', [$this, 'register_routes']);
        add_action('admin_enqueue_scripts', [$this, 'enqueue_admin']);
        add_action('wp_ajax_visualbliss_service_action', [$this, 'handle_ajax']);
        add_action('admin_post_visualbliss_save_settings', [$this, 'handle_save_settings']);
    }

    public function admin_menu(): void {
        add_menu_page('VisualBliss', 'VisualBliss', 'edit_posts', 'visualbliss', [$this, 'dashboard'], 'dashicons-layout', 58);
        $screens = [
            'AI Generation' => ['slug' => 'ai', 'cap' => 'edit_posts'],
            'Visual Editor' => ['slug' => 'editor', 'cap' => 'edit_posts'],
            'Import & Sync' => ['slug' => 'import', 'cap' => 'edit_posts'],
            'Design Intelligence' => ['slug' => 'intelligence', 'cap' => 'edit_posts'],
            'Templates' => ['slug' => 'templates', 'cap' => 'edit_posts'],
            'Components' => ['slug' => 'components', 'cap' => 'edit_posts'],
            'Motion Studio' => ['slug' => 'motion', 'cap' => 'edit_posts'],
            'Asset Vault' => ['slug' => 'assets', 'cap' => 'upload_files'],
            'Integrations' => ['slug' => 'integrations', 'cap' => 'manage_options'],
            'Project History' => ['slug' => 'history', 'cap' => 'edit_posts'],
            'Export & Publishing' => ['slug' => 'export', 'cap' => 'publish_pages'],
            'Diagnostics' => ['slug' => 'diagnostics', 'cap' => 'manage_options'],
            'Settings' => ['slug' => 'settings', 'cap' => 'manage_options']
        ];
        foreach ($screens as $label => $cfg) {
            add_submenu_page('visualbliss', $label, $label, $cfg['cap'], 'visualbliss-' . $cfg['slug'], [$this, 'screen']);
        }
    }

    public function enqueue_admin(string $hook): void {
        if (!str_contains((string) $hook, 'visualbliss')) return;
        wp_enqueue_style('visualbliss-admin', plugin_dir_url(__FILE__) . 'assets/admin.css', [], '2.0.0');
    }

    public function register_routes(): void {
        register_rest_route(self::API_NAMESPACE, '/health', [
            'methods' => 'GET',
            'permission_callback' => [$this, 'can_use'],
            'callback' => [$this, 'health']
        ]);
        register_rest_route(self::API_NAMESPACE, '/generate', [
            'methods' => 'POST',
            'permission_callback' => [$this, 'can_edit'],
            'callback' => [$this, 'generate']
        ]);
        register_rest_route(self::API_NAMESPACE, '/publish', [
            'methods' => 'POST',
            'permission_callback' => [$this, 'can_publish'],
            'callback' => [$this, 'publish']
        ]);
        register_rest_route(self::API_NAMESPACE, '/projects/publish', [
            'methods' => 'POST',
            'permission_callback' => [$this, 'can_use_service_token'],
            'callback' => [$this, 'publish_project']
        ]);
        register_rest_route(self::API_NAMESPACE, '/content/export', [
            'methods' => 'GET',
            'permission_callback' => [$this, 'can_use_service_token'],
            'callback' => [$this, 'export_content']
        ]);
        register_rest_route(self::API_NAMESPACE, '/media/sync', [
            'methods' => 'POST',
            'permission_callback' => [$this, 'can_use_service_token'],
            'callback' => [$this, 'sync_media']
        ]);
        register_rest_route(self::API_NAMESPACE, '/projects', [
            'methods' => 'GET',
            'permission_callback' => [$this, 'can_edit'],
            'callback' => [$this, 'list_studio_projects']
        ]);
    }

    public function can_use(WP_REST_Request $request): bool {
        return is_user_logged_in() && current_user_can('edit_posts');
    }

    public function can_edit(WP_REST_Request $request): bool {
        return wp_verify_nonce((string) $request->get_header('X-WP-Nonce'), 'wp_rest') && current_user_can('edit_posts');
    }

    public function can_publish(WP_REST_Request $request): bool {
        $post_id = absint($request->get_param('post_id'));
        return wp_verify_nonce((string) $request->get_header('X-WP-Nonce'), 'wp_rest')
            && current_user_can('publish_posts')
            && $post_id > 0
            && current_user_can('edit_post', $post_id);
    }

    public function can_use_service_token(WP_REST_Request $request): bool {
        $expected = $this->api_secret();
        $authorization = (string) $request->get_header('Authorization');
        if (strlen($expected) < 32 || !str_starts_with($authorization, 'Bearer ')) return false;
        return hash_equals($expected, substr($authorization, 7));
    }

    /** Backwards-compatible alias */
    public function can_publish_project(WP_REST_Request $request): bool {
        return $this->can_use_service_token($request);
    }

    private function api_url(string $path): string {
        $base = rtrim((string) get_option('visualbliss_api_url', 'http://studio:3000'), '/');
        return $base . $path;
    }

    private function api_secret(): string {
        return (string) get_option('visualbliss_service_secret', '');
    }

    private function studio_request(string $method, string $path, ?array $body = null): array {
        $args = [
            'method' => $method,
            'timeout' => 15,
            'headers' => [
                'Authorization' => 'Bearer ' . $this->api_secret(),
                'Content-Type' => 'application/json'
            ]
        ];
        if ($body !== null) $args['body'] = wp_json_encode($body);
        $response = wp_remote_request($this->api_url($path), $args);
        if (is_wp_error($response)) {
            return ['ok' => false, 'status' => 502, 'data' => ['error' => $response->get_error_message()]];
        }
        $code = (int) wp_remote_retrieve_response_code($response);
        $decoded = json_decode(wp_remote_retrieve_body($response), true);
        return ['ok' => $code >= 200 && $code < 300, 'status' => $code, 'data' => is_array($decoded) ? $decoded : ['raw' => wp_remote_retrieve_body($response)]];
    }

    public function health(WP_REST_Request $request): WP_REST_Response {
        $res = $this->studio_request('GET', '/api/health');
        return new WP_REST_Response($res['data'], $res['status']);
    }

    public function list_studio_projects(WP_REST_Request $request): WP_REST_Response {
        $res = $this->studio_request('GET', '/api/projects');
        return new WP_REST_Response($res['data'], $res['status']);
    }

    public function generate(WP_REST_Request $request): WP_REST_Response {
        $prompt = sanitize_textarea_field((string) $request->get_param('prompt'));
        if ($prompt === '' || strlen($prompt) > 4000) return new WP_REST_Response(['message' => 'Invalid prompt'], 400);
        $res = $this->studio_request('POST', '/api/ai/generate', ['prompt' => $prompt]);
        return new WP_REST_Response($res['data'], $res['status']);
    }

    public function publish(WP_REST_Request $request): WP_REST_Response {
        $post_id = absint($request->get_param('post_id'));
        $content = wp_kses_post((string) $request->get_param('content'));
        if (!$post_id || get_post($post_id) === null) return new WP_REST_Response(['message' => 'Post not found'], 404);
        $updated = wp_update_post(['ID' => $post_id, 'post_content' => $content], true);
        if (is_wp_error($updated)) return new WP_REST_Response(['message' => $updated->get_error_message()], 500);
        return new WP_REST_Response(['updated' => $updated], 200);
    }

    public function publish_project(WP_REST_Request $request): WP_REST_Response {
        $project_id = (string) $request->get_param('project_id');
        $page_slug = sanitize_title((string) ($request->get_param('page_slug') ?: 'home'));
        $title = sanitize_text_field((string) $request->get_param('title'));
        $content = (string) $request->get_param('content');
        $status = (string) $request->get_param('status');
        $revision_id = sanitize_text_field((string) ($request->get_param('revision_id') ?: ''));
        $expected_hash = sanitize_text_field((string) ($request->get_param('expected_remote_hash') ?: ''));
        $force = (bool) $request->get_param('force');

        if (!preg_match('/^[A-Za-z0-9_-]{1,80}$/', $project_id) || $title === '' || strlen($content) > 524288) {
            return new WP_REST_Response(['message' => 'Invalid project payload'], 400);
        }
        if (!in_array($status, ['draft', 'publish'], true)) {
            return new WP_REST_Response(['message' => 'Status must be draft or publish'], 400);
        }

        $sync_key = $page_slug === 'home' ? $project_id : ($project_id . ':' . $page_slug);
        $existing = get_posts([
            'post_type' => 'page',
            'post_status' => ['publish', 'draft', 'pending', 'private'],
            'meta_key' => '_visualbliss_project_id',
            'meta_value' => $sync_key,
            'numberposts' => 1,
            'fields' => 'ids'
        ]);

        // Conflict detection when remote WordPress page was edited independently since last sync
        if ($existing && $expected_hash !== '' && !$force) {
            $remote_post = get_post((int) $existing[0]);
            if ($remote_post) {
                $current_remote_hash = hash('sha256', (string) $remote_post->post_content);
                if (!hash_equals($expected_hash, $current_remote_hash)) {
                    return new WP_REST_Response([
                        'conflict' => true,
                        'message' => 'Remote WordPress page was modified since last sync',
                        'remote_id' => (int) $remote_post->ID,
                        'remote_hash' => $current_remote_hash,
                        'remote_modified_gmt' => (string) $remote_post->post_modified_gmt,
                        'remote_content' => (string) $remote_post->post_content
                    ], 409);
                }
            }
        }

        $sanitized_content = wp_kses_post($content);
        $post_data = [
            'post_type' => 'page',
            'post_status' => $status,
            'post_title' => $title,
            'post_name' => sanitize_title('visualbliss-' . $sync_key),
            'post_content' => $sanitized_content
        ];
        if ($existing) $post_data['ID'] = (int) $existing[0];
        $post_id = wp_insert_post($post_data, true);
        if (is_wp_error($post_id)) return new WP_REST_Response(['message' => 'WordPress could not save the page'], 500);

        $content_hash = hash('sha256', $sanitized_content);
        update_post_meta((int) $post_id, '_visualbliss_project_id', $sync_key);
        update_post_meta((int) $post_id, '_visualbliss_content_hash', $content_hash);
        if ($revision_id !== '') update_post_meta((int) $post_id, '_visualbliss_revision_id', $revision_id);

        $saved = get_post((int) $post_id);
        return new WP_REST_Response([
            'id' => (int) $post_id,
            'link' => (string) get_permalink((int) $post_id),
            'status' => (string) get_post_status((int) $post_id),
            'content_hash' => $content_hash,
            'modified_gmt' => $saved ? (string) $saved->post_modified_gmt : ''
        ], 200);
    }

    public function export_content(WP_REST_Request $request): WP_REST_Response {
        $pages = get_posts([
            'post_type' => ['page', 'post'],
            'post_status' => ['publish', 'draft', 'pending', 'private'],
            'numberposts' => 100,
            'orderby' => 'modified',
            'order' => 'DESC'
        ]);
        $attachments = get_posts([
            'post_type' => 'attachment',
            'post_status' => 'inherit',
            'numberposts' => 100
        ]);

        $exported_pages = [];
        foreach ($pages as $p) {
            $exported_pages[] = [
                'id' => (int) $p->ID,
                'post_type' => (string) $p->post_type,
                'slug' => (string) $p->post_name,
                'title' => (string) get_the_title($p),
                'status' => (string) $p->post_status,
                'content' => (string) $p->post_content,
                'content_hash' => hash('sha256', (string) $p->post_content),
                'modified_gmt' => (string) $p->post_modified_gmt,
                'link' => (string) get_permalink($p->ID),
                'visualbliss_project_id' => (string) get_post_meta($p->ID, '_visualbliss_project_id', true),
                'visualbliss_revision_id' => (string) get_post_meta($p->ID, '_visualbliss_revision_id', true)
            ];
        }

        $exported_media = [];
        foreach ($attachments as $att) {
            $exported_media[] = [
                'id' => (int) $att->ID,
                'title' => (string) get_the_title($att),
                'mime_type' => (string) get_post_mime_type($att),
                'url' => (string) wp_get_attachment_url($att->ID),
                'alt' => (string) get_post_meta($att->ID, '_wp_attachment_image_alt', true),
                'asset_hash' => (string) get_post_meta($att->ID, '_visualbliss_asset_hash', true)
            ];
        }

        return new WP_REST_Response([
            'site_name' => (string) get_bloginfo('name'),
            'site_url' => (string) home_url('/'),
            'pages' => $exported_pages,
            'media' => $exported_media
        ], 200);
    }

    public function sync_media(WP_REST_Request $request): WP_REST_Response {
        $filename = sanitize_file_name((string) $request->get_param('filename'));
        $mime_type = sanitize_mime_type((string) $request->get_param('mime_type'));
        $asset_hash = sanitize_text_field((string) $request->get_param('content_hash'));
        $base64 = (string) $request->get_param('data_base64');

        $allowed_mimes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
        if ($filename === '' || !in_array($mime_type, $allowed_mimes, true) || !preg_match('/^[a-f0-9]{64}$/', $asset_hash)) {
            return new WP_REST_Response(['message' => 'Invalid media sync payload'], 400);
        }

        $existing = get_posts([
            'post_type' => 'attachment',
            'post_status' => 'inherit',
            'meta_key' => '_visualbliss_asset_hash',
            'meta_value' => $asset_hash,
            'numberposts' => 1,
            'fields' => 'ids'
        ]);
        if ($existing) {
            $att_id = (int) $existing[0];
            return new WP_REST_Response([
                'id' => $att_id,
                'url' => (string) wp_get_attachment_url($att_id),
                'deduplicated' => true
            ], 200);
        }

        $bytes = base64_decode($base64, true);
        if ($bytes === false || strlen($bytes) === 0 || strlen($bytes) > 10 * 1024 * 1024) {
            return new WP_REST_Response(['message' => 'Invalid or oversized media bytes'], 400);
        }

        $upload = wp_upload_bits($filename, null, $bytes);
        if (!empty($upload['error'])) {
            return new WP_REST_Response(['message' => (string) $upload['error']], 500);
        }
        $att_id = wp_insert_attachment([
            'post_mime_type' => $mime_type,
            'post_title' => pathinfo($filename, PATHINFO_FILENAME),
            'post_content' => '',
            'post_status' => 'inherit'
        ], $upload['file']);
        if (is_wp_error($att_id)) return new WP_REST_Response(['message' => 'Could not register attachment'], 500);
        update_post_meta((int) $att_id, '_visualbliss_asset_hash', $asset_hash);

        return new WP_REST_Response([
            'id' => (int) $att_id,
            'url' => (string) wp_get_attachment_url((int) $att_id),
            'deduplicated' => false
        ], 201);
    }

    public function handle_save_settings(): void {
        if (!current_user_can('manage_options')) wp_die(esc_html__('Administrator permissions are required.', 'visualbliss'));
        check_admin_referer('visualbliss_settings_save');
        $studio_url = isset($_POST['visualbliss_studio_url']) ? esc_url_raw((string) $_POST['visualbliss_studio_url']) : '';
        if ($studio_url !== '' && preg_match('#^https?://#i', $studio_url)) {
            update_option('visualbliss_studio_url', $studio_url);
        }
        wp_safe_redirect(admin_url('admin.php?page=visualbliss-settings&updated=1'));
        exit;
    }

    public function dashboard(): void {
        if (!current_user_can('edit_posts')) wp_die(esc_html__('Insufficient permissions.', 'visualbliss'));
        $counts = wp_count_posts('page');
        $health = $this->studio_request('GET', '/api/health');
        $studio_url = esc_url((string) get_option('visualbliss_studio_url', 'http://localhost:2051'));
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html__('VisualBliss Dashboard', 'visualbliss') . '</h1>';
        echo '<p>' . esc_html__('Manage VisualBliss projects, multi-engine visual editing, bidirectional sync and publishing.', 'visualbliss') . '</p>';
        echo '<div class="visualbliss-card"><strong>' . esc_html__('Site & Studio Status', 'visualbliss') . '</strong><p>';
        echo esc_html(sprintf(__('Published pages: %1$d · Drafts: %2$d · Studio API: %3$s', 'visualbliss'), (int) $counts->publish, (int) $counts->draft, $health['ok'] ? 'Connected (HTTP 200)' : 'Unreachable'));
        echo '</p><a class="button button-primary" href="' . $studio_url . '" target="_blank" rel="noopener noreferrer">' . esc_html__('Open VisualBliss Studio', 'visualbliss') . '</a></div></div>';
    }

    public function screen(): void {
        $screen = isset($_GET['page']) ? sanitize_key((string) $_GET['page']) : 'visualbliss';
        $title = ucwords(str_replace(['visualbliss-', '-'], ['', ' '], $screen));
        switch ($screen) {
            case 'visualbliss-ai':
                $this->render_ai_screen($title);
                return;
            case 'visualbliss-editor':
            case 'visualbliss-motion':
            case 'visualbliss-intelligence':
                $this->render_studio_workflow_screen($title, $screen);
                return;
            case 'visualbliss-import':
                $this->render_import_sync_screen($title);
                return;
            case 'visualbliss-templates':
            case 'visualbliss-components':
                $this->render_library_screen($title, $screen);
                return;
            case 'visualbliss-assets':
                $this->render_assets_screen($title);
                return;
            case 'visualbliss-integrations':
                $this->render_integrations_screen($title);
                return;
            case 'visualbliss-history':
            case 'visualbliss-export':
                $this->render_history_screen($title);
                return;
            case 'visualbliss-diagnostics':
                $this->render_diagnostics_screen($title);
                return;
            case 'visualbliss-settings':
                $this->render_settings_screen($title);
                return;
            default:
                $this->dashboard();
        }
    }

    private function render_ai_screen(string $title): void {
        if (!current_user_can('edit_posts')) wp_die(esc_html__('Insufficient permissions.', 'visualbliss'));
        $nonce = wp_create_nonce('wp_rest');
        $studio_url = esc_url((string) get_option('visualbliss_studio_url', 'http://localhost:2051'));
        echo '<div class="wrap visualbliss-admin"><div class="visualbliss-admin__header"><h1>' . esc_html($title) . '</h1><a class="button button-primary" href="' . $studio_url . '" target="_blank" rel="noopener noreferrer">Open Studio</a></div>';
        echo '<div class="visualbliss-card"><label for="visualbliss-prompt"><strong>AI website prompt</strong></label>';
        echo '<textarea id="visualbliss-prompt" rows="5" style="width:100%;max-width:800px"></textarea>';
        echo '<p><button class="button button-primary" id="visualbliss-generate">Generate via VisualBliss Agents</button></p><pre id="visualbliss-result" aria-live="polite"></pre></div>';
        echo '<script>document.getElementById("visualbliss-generate").addEventListener("click",async()=>{const p=document.getElementById("visualbliss-prompt").value;const r=await fetch("' . esc_url_raw(rest_url('visualbliss/v1/generate')) . '",{method:"POST",headers:{"Content-Type":"application/json","X-WP-Nonce":"' . esc_js($nonce) . '"},body:JSON.stringify({prompt:p})});document.getElementById("visualbliss-result").textContent=await r.text();});</script></div>';
    }

    private function render_studio_workflow_screen(string $title, string $screen): void {
        if (!current_user_can('edit_posts')) wp_die(esc_html__('Insufficient permissions.', 'visualbliss'));
        $projects_res = $this->studio_request('GET', '/api/projects');
        $projects = ($projects_res['ok'] && isset($projects_res['data']['projects']) && is_array($projects_res['data']['projects'])) ? $projects_res['data']['projects'] : [];
        $studio_url = esc_url((string) get_option('visualbliss_studio_url', 'http://localhost:2051'));
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html($title) . '</h1>';
        echo '<p>' . esc_html__('Active tenant projects connected to VisualBliss Studio (GrapesJS, Puck, Craft.js, Freeform, Motion Studio and Design Intelligence).', 'visualbliss') . '</p>';
        echo '<table class="widefat striped"><thead><tr><th>Project</th><th>Schema</th><th>Action</th></tr></thead><tbody>';
        foreach ($projects as $proj) {
            $name = isset($proj['name']) ? (string) $proj['name'] : 'Untitled';
            $ver = isset($proj['ir']['schemaVersion']) ? (string) $proj['ir']['schemaVersion'] : '2.0';
            echo '<tr><td>' . esc_html($name) . '</td><td>IR v' . esc_html($ver) . '</td><td><a class="button" href="' . $studio_url . '" target="_blank" rel="noopener noreferrer">Open in Studio</a></td></tr>';
        }
        if (!$projects) echo '<tr><td colspan="3">' . esc_html__('No WordPress-tenant Studio projects yet. Launch Studio to create or import one.', 'visualbliss') . '</td></tr>';
        echo '</tbody></table></div>';
    }

    private function render_import_sync_screen(string $title): void {
        if (!current_user_can('edit_posts')) wp_die(esc_html__('Insufficient permissions.', 'visualbliss'));
        $pages = get_posts(['post_type' => 'page', 'post_status' => ['publish', 'draft'], 'numberposts' => 50]);
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html($title) . '</h1>';
        echo '<p>' . esc_html__('Bidirectional sync status between WordPress pages and VisualBliss Studio projects.', 'visualbliss') . '</p>';
        echo '<table class="widefat striped"><thead><tr><th>WP Page</th><th>Linked Project ID</th><th>Revision</th><th>Last Modified (GMT)</th></tr></thead><tbody>';
        foreach ($pages as $p) {
            $pid = (string) get_post_meta($p->ID, '_visualbliss_project_id', true);
            $rev = (string) get_post_meta($p->ID, '_visualbliss_revision_id', true);
            echo '<tr><td>' . esc_html(get_the_title($p)) . '</td><td>' . esc_html($pid !== '' ? $pid : 'Unlinked (ready to import)') . '</td><td>' . esc_html($rev !== '' ? $rev : '—') . '</td><td>' . esc_html((string) $p->post_modified_gmt) . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    private function render_library_screen(string $title, string $screen): void {
        if (!current_user_can('edit_posts')) wp_die(esc_html__('Insufficient permissions.', 'visualbliss'));
        $kind = $screen === 'visualbliss-components' ? 'component' : 'section';
        $res = $this->studio_request('GET', '/api/library?kind=' . rawurlencode($kind));
        $items = ($res['ok'] && isset($res['data']['items']) && is_array($res['data']['items'])) ? $res['data']['items'] : [];
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html($title) . '</h1>';
        echo '<table class="widefat striped"><thead><tr><th>Name</th><th>Category</th><th>Description</th></tr></thead><tbody>';
        foreach ($items as $item) {
            echo '<tr><td>' . esc_html((string) ($item['name'] ?? '')) . '</td><td>' . esc_html((string) ($item['category'] ?? '')) . '</td><td>' . esc_html((string) ($item['description'] ?? '')) . '</td></tr>';
        }
        if (!$items) echo '<tr><td colspan="3">' . esc_html__('Connect Studio to browse saved library entries.', 'visualbliss') . '</td></tr>';
        echo '</tbody></table></div>';
    }

    private function render_assets_screen(string $title): void {
        if (!current_user_can('upload_files')) wp_die(esc_html__('Media upload permissions are required.', 'visualbliss'));
        $attachments = get_posts(['post_type' => 'attachment', 'post_status' => 'inherit', 'numberposts' => 50]);
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html($title) . '</h1>';
        echo '<p>' . esc_html__('WordPress Media Library items synced with the VisualBliss Asset Vault.', 'visualbliss') . '</p>';
        echo '<table class="widefat striped"><thead><tr><th>Media</th><th>MIME</th><th>Vault Hash</th></tr></thead><tbody>';
        foreach ($attachments as $att) {
            $hash = (string) get_post_meta($att->ID, '_visualbliss_asset_hash', true);
            echo '<tr><td>' . esc_html(get_the_title($att)) . '</td><td>' . esc_html((string) get_post_mime_type($att)) . '</td><td>' . esc_html($hash !== '' ? substr($hash, 0, 12) . '…' : 'Local WP Media') . '</td></tr>';
        }
        if (!$attachments) echo '<tr><td colspan="3">' . esc_html__('No media attachments found.', 'visualbliss') . '</td></tr>';
        echo '</tbody></table></div>';
    }

    private function render_integrations_screen(string $title): void {
        if (!current_user_can('manage_options')) wp_die(esc_html__('Administrator permissions are required.', 'visualbliss'));
        $health = $this->studio_request('GET', '/api/health');
        $theme = wp_get_theme();
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html($title) . '</h1>';
        echo '<table class="widefat striped"><tbody>';
        echo '<tr><th>Active WordPress Theme</th><td>' . esc_html($theme->get('Name') . ' ' . $theme->get('Version')) . '</td></tr>';
        echo '<tr><th>VisualBliss Studio Connection</th><td>' . esc_html($health['ok'] ? 'Connected' : 'Disconnected') . '</td></tr>';
        echo '<tr><th>Bidirectional Sync REST Endpoints</th><td>/visualbliss/v1/projects/publish, /content/export, /media/sync</td></tr>';
        echo '</tbody></table></div>';
    }

    private function render_history_screen(string $title): void {
        if (!current_user_can('edit_posts')) wp_die(esc_html__('Insufficient permissions.', 'visualbliss'));
        $pages = get_posts([
            'post_type' => 'page',
            'post_status' => ['publish', 'draft', 'pending', 'private'],
            'meta_key' => '_visualbliss_project_id',
            'numberposts' => 100,
            'orderby' => 'modified',
            'order' => 'DESC'
        ]);
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html($title) . '</h1>';
        echo '<p>' . esc_html__('Pages published from VisualBliss projects. Open a draft in WordPress to review it before publishing.', 'visualbliss') . '</p>';
        echo '<table class="widefat striped"><thead><tr><th>Page</th><th>Status</th><th>Revision</th><th>Actions</th></tr></thead><tbody>';
        foreach ($pages as $page) {
            $rev = (string) get_post_meta($page->ID, '_visualbliss_revision_id', true);
            echo '<tr><td>' . esc_html(get_the_title($page)) . '</td><td>' . esc_html(get_post_status($page)) . '</td><td>' . esc_html($rev !== '' ? $rev : '—') . '</td><td>';
            echo '<a href="' . esc_url((string) get_edit_post_link($page->ID)) . '">' . esc_html__('Edit', 'visualbliss') . '</a>';
            if (get_post_status($page) === 'publish') echo ' · <a href="' . esc_url((string) get_permalink($page)) . '">' . esc_html__('View', 'visualbliss') . '</a>';
            echo '</td></tr>';
        }
        if (!$pages) echo '<tr><td colspan="4">' . esc_html__('No VisualBliss pages have been published yet.', 'visualbliss') . '</td></tr>';
        echo '</tbody></table></div>';
    }

    private function render_diagnostics_screen(string $title): void {
        if (!current_user_can('manage_options')) wp_die(esc_html__('Administrator permissions are required.', 'visualbliss'));
        $res = $this->studio_request('GET', '/api/health');
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html($title) . '</h1>';
        echo '<p>' . esc_html__('Enterprise API HTTP status: ', 'visualbliss') . esc_html((string) $res['status']) . '</p>';
        echo '<pre>' . esc_html((string) wp_json_encode($res['data'], JSON_PRETTY_PRINT)) . '</pre></div>';
    }

    private function render_settings_screen(string $title): void {
        if (!current_user_can('manage_options')) wp_die(esc_html__('Administrator permissions are required.', 'visualbliss'));
        $configured = strlen($this->api_secret()) >= 32;
        $studio_url = (string) get_option('visualbliss_studio_url', 'http://localhost:2051');
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html($title) . '</h1>';
        if (isset($_GET['updated'])) echo '<div class="notice notice-success"><p>Settings saved.</p></div>';
        echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
        echo '<input type="hidden" name="action" value="visualbliss_save_settings">';
        wp_nonce_field('visualbliss_settings_save');
        echo '<table class="form-table"><tbody>';
        echo '<tr><th><label for="visualbliss_studio_url">Studio URL</label></th><td><input id="visualbliss_studio_url" name="visualbliss_studio_url" type="url" class="regular-text" value="' . esc_attr($studio_url) . '"></td></tr>';
        echo '<tr><th>Enterprise API</th><td>' . esc_html($this->api_url('/api/health')) . '</td></tr>';
        echo '<tr><th>Service authentication</th><td>' . esc_html($configured ? 'Configured (token hidden)' : 'Not configured') . '</td></tr>';
        echo '</tbody></table>';
        submit_button('Save VisualBliss Settings');
        echo '</form></div>';
    }

    public function handle_ajax(): void {
        check_ajax_referer('visualbliss_nonce');
        if (!current_user_can('edit_posts')) wp_send_json_error(['message' => 'Forbidden'], 403);
        wp_send_json_success(['status' => 'ok', 'version' => '2.0.0']);
    }
}

new VisualBliss_Connector();
