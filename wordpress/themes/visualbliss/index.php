<?php if (!defined('ABSPATH')) exit; ?>
<!doctype html>
<html <?php language_attributes(); ?>>
<head><meta charset="<?php bloginfo('charset'); ?>"><meta name="viewport" content="width=device-width, initial-scale=1"><?php wp_head(); ?></head>
<body <?php body_class(); ?>>
<main class="vb-shell"><header><h1><?php bloginfo('name'); ?></h1></header><div class="vb-content"><?php if (have_posts()) { while (have_posts()) { the_post(); ?><article <?php post_class(); ?>><h2><a href="<?php the_permalink(); ?>"><?php the_title(); ?></a></h2><?php the_content(); ?></article><?php } } ?></div></main>
<?php wp_footer(); ?>
</body></html>
