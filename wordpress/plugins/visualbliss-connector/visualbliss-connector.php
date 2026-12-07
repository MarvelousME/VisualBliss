<?php
/**
 * Plugin Name: VisualBliss Connector
 * Plugin URI: https://visualbliss.local
 * Description: Native connector for VisualBliss Enterprise.
 * Version: 1.0.0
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
    }

    public function admin_menu(): void {
        add_menu_page('VisualBliss', 'VisualBliss', 'edit_posts', 'visualbliss', [$this, 'dashboard'], 'dashicons-layout', 58);
        $screens = [
            'AI Generation' => 'ai',
            'Visual Editor' => 'editor',
            'Import' => 'import',
            'Design Intelligence' => 'intelligence',
            'Templates' => 'templates',
            'Components' => 'components',
            'Motion Studio' => 'motion',
            'Asset Vault' => 'assets',
            'Integrations' => 'integrations',
            'Project History' => 'history',
            'Export & Publishing' => 'export',
            'Diagnostics' => 'diagnostics',
            'Settings' => 'settings'
        ];
        foreach ($screens as $label => $slug) {
            $capability = $slug === 'settings' ? 'manage_options' : 'edit_posts';
            add_submenu_page('visualbliss', $label, $label, $capability, 'visualbliss-' . $slug, [$this, 'screen']);
        }
    }

    public function enqueue_admin(string $hook): void {
        if (!str_contains((string) $hook, 'visualbliss')) return;
        wp_enqueue_style('visualbliss-admin', plugin_dir_url(__FILE__) . 'assets/admin.css', [], '1.0.0');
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
            'permission_callback' => [$this, 'can_publish_project'],
            'callback' => [$this, 'publish_project']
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

    public function can_publish_project(WP_REST_Request $request): bool {
        $expected = $this->api_secret();
        $authorization = (string) $request->get_header('Authorization');
        if (strlen($expected) < 32 || !str_starts_with($authorization, 'Bearer ')) return false;
        return hash_equals($expected, substr($authorization, 7));
    }

    private function api_url(string $path): string {
        $base = rtrim((string) get_option('visualbliss_api_url', 'http://visualbliss:2052'), '/');
        return $base . $path;
    }

    private function api_secret(): string {
        return (string) get_option('visualbliss_service_secret', '');
    }

    public function health(WP_REST_Request $request): WP_REST_Response {
        $response = wp_remote_get($this->api_url('/api/health'), [
            'timeout' => 10,
            'headers' => ['Authorization' => 'Bearer ' . $this->api_secret(), 'X-Tenant-ID' => 'wordpress']
        ]);
        if (is_wp_error($response)) return new WP_REST_Response(['status' => 'error', 'message' => $response->get_error_message()], 502);
        return new WP_REST_Response(json_decode(wp_remote_retrieve_body($response), true), wp_remote_retrieve_response_code($response));
    }

    public function generate(WP_REST_Request $request): WP_REST_Response {
        $prompt = sanitize_textarea_field((string) $request->get_param('prompt'));
        if ($prompt === '' || strlen($prompt) > 4000) return new WP_REST_Response(['message' => 'Invalid prompt'], 400);
        $response = wp_remote_post($this->api_url('/api/ai/generate'), [
            'timeout' => 60,
            'headers' => ['Content-Type' => 'application/json', 'Authorization' => 'Bearer ' . $this->api_secret(), 'X-Tenant-ID' => 'wordpress'],
            'body' => wp_json_encode(['prompt' => $prompt])
        ]);
        if (is_wp_error($response)) return new WP_REST_Response(['message' => $response->get_error_message()], 502);
        return new WP_REST_Response(json_decode(wp_remote_retrieve_body($response), true), wp_remote_retrieve_response_code($response));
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
        $title = sanitize_text_field((string) $request->get_param('title'));
        $content = (string) $request->get_param('content');
        $status = (string) $request->get_param('status');
        if (!preg_match('/^[A-Za-z0-9_-]{1,80}$/', $project_id) || $title === '' || strlen($content) > 524288) {
            return new WP_REST_Response(['message' => 'Invalid project payload'], 400);
        }
        if (!in_array($status, ['draft', 'publish'], true)) {
            return new WP_REST_Response(['message' => 'Status must be draft or publish'], 400);
        }

        $existing = get_posts([
            'post_type' => 'page',
            'post_status' => ['publish', 'draft', 'pending', 'private'],
            'meta_key' => '_visualbliss_project_id',
            'meta_value' => $project_id,
            'numberposts' => 1,
            'fields' => 'ids'
        ]);
        $post_data = [
            'post_type' => 'page',
            'post_status' => $status,
            'post_title' => $title,
            'post_name' => sanitize_title('visualbliss-' . $project_id),
            'post_content' => wp_kses_post($content)
        ];
        if ($existing) $post_data['ID'] = (int) $existing[0];
        $post_id = wp_insert_post($post_data, true);
        if (is_wp_error($post_id)) return new WP_REST_Response(['message' => 'WordPress could not save the page'], 500);
        update_post_meta((int) $post_id, '_visualbliss_project_id', $project_id);

        return new WP_REST_Response([
            'id' => (int) $post_id,
            'link' => (string) get_permalink((int) $post_id),
            'status' => (string) get_post_status((int) $post_id)
        ], 200);
    }

    public function dashboard(): void {
        if (!current_user_can('edit_posts')) wp_die(esc_html__('Insufficient permissions.', 'visualbliss'));
        $counts = wp_count_posts('page');
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html__('VisualBliss Dashboard', 'visualbliss') . '</h1>';
        echo '<p>' . esc_html__('Manage VisualBliss projects, editing and publishing from this WordPress site.', 'visualbliss') . '</p>';
        echo '<div class="visualbliss-card"><strong>' . esc_html__('WordPress pages', 'visualbliss') . '</strong><p>';
        echo esc_html(sprintf(__('Published: %1$d · Drafts: %2$d', 'visualbliss'), (int) $counts->publish, (int) $counts->draft));
        echo '</p><a class="button button-primary" href="' . esc_url((string) get_option('visualbliss_studio_url', 'http://localhost:2051')) . '" target="_blank" rel="noopener noreferrer">' . esc_html__('Open Studio', 'visualbliss') . '</a></div></div>';
    }

    public function screen(): void {
        $screen = isset($_GET['page']) ? sanitize_key((string) $_GET['page']) : 'visualbliss';
        $title = ucwords(str_replace(['visualbliss-', '-'], ['', ' '], $screen));
        if ($screen === 'visualbliss-ai') {
            $this->render_screen($title, 'Generate a structured website through the authenticated VisualBliss API.', true);
            return;
        }
        if ($screen === 'visualbliss-history' || $screen === 'visualbliss-export') {
            $this->render_history_screen($title);
            return;
        }
        if ($screen === 'visualbliss-diagnostics') {
            $this->render_diagnostics_screen($title);
            return;
        }
        if ($screen === 'visualbliss-settings') {
            $this->render_settings_screen($title);
            return;
        }
        $copy = $screen === 'visualbliss-editor'
            ? 'Open the VisualBliss Studio to edit the current project with the GrapesJS visual engine.'
            : 'This workspace opens in VisualBliss Studio. Features not connected to a workflow are identified as unavailable.';
        $this->render_screen($title, $copy);
    }

    private function render_screen(string $title, string $copy, bool $showGenerator = false): void {
        if (!current_user_can('edit_posts')) wp_die(esc_html__('Insufficient permissions.', 'visualbliss'));
        $nonce = wp_create_nonce('wp_rest');
        $studio_url = esc_url((string) get_option('visualbliss_studio_url', 'http://localhost:2051'));
        echo '<div class="wrap visualbliss-admin">';
        echo '<div class="visualbliss-admin__header"><h1>' . esc_html($title) . '</h1><a class="button button-primary" href="' . $studio_url . '" target="_blank" rel="noopener noreferrer">Open Studio</a></div>';
        echo '<p>' . esc_html($copy) . '</p>';
        if ($showGenerator) {
            echo '<div class="visualbliss-card"><label for="visualbliss-prompt"><strong>AI website prompt</strong></label>';
            echo '<textarea id="visualbliss-prompt" rows="5" style="width:100%;max-width:800px"></textarea>';
            echo '<p><button class="button" id="visualbliss-generate">Generate</button></p><pre id="visualbliss-result" aria-live="polite"></pre></div>';
            echo '<script>document.getElementById("visualbliss-generate").addEventListener("click",async()=>{const p=document.getElementById("visualbliss-prompt").value;const r=await fetch("' . esc_url_raw(rest_url('visualbliss/v1/generate')) . '",{method:"POST",headers:{"Content-Type":"application/json","X-WP-Nonce":"' . esc_js($nonce) . '"},body:JSON.stringify({prompt:p})});document.getElementById("visualbliss-result").textContent=await r.text();});</script>';
        }
        echo '</div>';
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
        echo '<table class="widefat striped"><thead><tr><th>' . esc_html__('Page', 'visualbliss') . '</th><th>' . esc_html__('Status', 'visualbliss') . '</th><th>' . esc_html__('Actions', 'visualbliss') . '</th></tr></thead><tbody>';
        foreach ($pages as $page) {
            echo '<tr><td>' . esc_html(get_the_title($page)) . '</td><td>' . esc_html(get_post_status($page)) . '</td><td>';
            echo '<a href="' . esc_url((string) get_edit_post_link($page->ID)) . '">' . esc_html__('Edit', 'visualbliss') . '</a>';
            if (get_post_status($page) === 'publish') echo ' · <a href="' . esc_url((string) get_permalink($page)) . '">' . esc_html__('View', 'visualbliss') . '</a>';
            echo '</td></tr>';
        }
        if (!$pages) echo '<tr><td colspan="3">' . esc_html__('No VisualBliss pages have been published yet.', 'visualbliss') . '</td></tr>';
        echo '</tbody></table></div>';
    }

    private function render_diagnostics_screen(string $title): void {
        if (!current_user_can('edit_posts')) wp_die(esc_html__('Insufficient permissions.', 'visualbliss'));
        $response = wp_remote_get($this->api_url('/api/health'), [
            'timeout' => 10,
            'headers' => ['Authorization' => 'Bearer ' . $this->api_secret(), 'X-Tenant-ID' => 'wordpress']
        ]);
        $status = is_wp_error($response) ? 'error' : (string) wp_remote_retrieve_response_code($response);
        $message = is_wp_error($response) ? $response->get_error_message() : wp_remote_retrieve_body($response);
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html($title) . '</h1>';
        echo '<p>' . esc_html__('Enterprise API HTTP status: ', 'visualbliss') . esc_html($status) . '</p>';
        echo '<pre>' . esc_html($message) . '</pre></div>';
    }

    private function render_settings_screen(string $title): void {
        if (!current_user_can('manage_options')) wp_die(esc_html__('Administrator permissions are required.', 'visualbliss'));
        $configured = strlen($this->api_secret()) >= 32;
        echo '<div class="wrap visualbliss-admin"><h1>' . esc_html($title) . '</h1>';
        echo '<p>' . esc_html__('The service URL and shared token are provisioned by the Docker installer.', 'visualbliss') . '</p>';
        echo '<table class="widefat striped"><tbody>';
        echo '<tr><th>' . esc_html__('Enterprise API', 'visualbliss') . '</th><td>' . esc_html($this->api_url('/api/health')) . '</td></tr>';
        echo '<tr><th>' . esc_html__('Service authentication', 'visualbliss') . '</th><td>' . esc_html($configured ? 'Configured (value hidden)' : 'Not configured') . '</td></tr>';
        echo '</tbody></table></div>';
    }

    public function handle_ajax(): void {
        check_ajax_referer('visualbliss_nonce');
        if (!current_user_can('edit_posts')) wp_send_json_error(['message' => 'Forbidden'], 403);
        wp_send_json_success(['status' => 'ok']);
    }
}

new VisualBliss_Connector();
