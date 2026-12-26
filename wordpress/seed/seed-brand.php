<?php
/**
 * Idempotens, brandenként paraméterezhető WP-CLI tesztadat-generáló szkript.
 *
 * Futtatás:
 *   KG_BRAND=gamer wp eval-file /var/www/seed/seed-brand.php
 *
 * Beállítja:
 * - Magyar pénznem (HUF, 0 tizedesjegy), ország (HU)
 * - HPOS (High-Performance Order Storage)
 * - Ingyenes házhozszállítás + BACS és COD fizetési módok (Store API checkout kompatibilisen)
 * - Kötelező jogi és alapoldalak (ÁSZF, Adatkezelési tájékoztató, Kapcsolat, Bolt, Kosár, Pénztár)
 * - A POD teszt-katalógus (pod-catalog.json, docs/brand/pod-teszt-katalogus.md): attribútumok (típus, szín, méret,
 *   matricaméret), címkék (kiemelt, ritkaság), kollekciók mint kategóriák, termékképek a csatolt webes mappából
 *   (KG_SEED_MEDIA_DIR, alapból /var/www/seed-media), és 27 termék (póló, pulóver, matrica, matricacsomag; köztük
 *   akciós, hiányzó és elfogyott változat, kevés készletű, előrendelhető és kép nélküli)
 * - WooCommerce webhookok (product.* és kategória action.*_product_cat) a Next.js revalidáláshoz
 *
 * @package KG_Headless
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

require_once ABSPATH . 'wp-admin/includes/image.php';
require_once ABSPATH . 'wp-admin/includes/file.php';
require_once ABSPATH . 'wp-admin/includes/media.php';

$brand        = strtolower( trim( (string) ( getenv( 'KG_BRAND' ) ?: 'gamer' ) ) );
$frontend_url = untrailingslashit( trim( (string) ( getenv( 'KG_FRONTEND_URL' ) ?: "http://{$brand}.localhost:3000" ) ) );

/**
 * Lokális frontend-host: loopback vagy `<brand>.localhost` aldomain (ADR-0014: a demo nem ilyen).
 */
function kg_seed_is_local_host( string $host ): bool {
	$host = strtolower( $host );
	return in_array( $host, array( 'localhost', '127.0.0.1' ), true ) || str_ends_with( $host, '.localhost' );
}

$fe_host_check = (string) ( wp_parse_url( $frontend_url, PHP_URL_HOST ) ?? '' );

// A seed felülírja a bolt beállításait és a jogi oldalakat: éles példányon soha nem fut.
if ( 'production' === wp_get_environment_type() ) {
	fwrite( STDERR, "[KGoblin Seed] HIBA: production környezetben (WP_ENVIRONMENT_TYPE) a seed nem futtatható.\n" );
	exit( 1 );
}

// A `kg_local_` titok nyilvános: csak teljesen lokális környezetben (lokális frontend és
// `WP_ENVIRONMENT_TYPE=local`) fogadható el, máshol (pl. demo) saját titok kötelező (ADR-0014). A setup-
// szkriptek mindig átadják az alapértelmezést, ezért az előtagot is vizsgáljuk, nem csak az üres értéket.
$seed_secret = trim( (string) getenv( 'KG_WEBHOOK_SECRET' ) );
$fully_local = kg_seed_is_local_host( $fe_host_check ) && 'local' === wp_get_environment_type();
if ( ! $fully_local && ( '' === $seed_secret || str_starts_with( $seed_secret, 'kg_local_' ) ) ) {
	fwrite( STDERR, "[KGoblin Seed] HIBA: nem lokális környezetben saját KG_WEBHOOK_SECRET kötelező (a kg_local_ alapérték nyilvános).\n" );
	exit( 1 );
}
$brand_upper  = strtoupper( preg_replace( '/[^a-z0-9]/i', '', $brand ) );
$sku_prefix   = 'gamer' === $brand ? 'KG-GMR' : 'KG-' . substr( $brand_upper, 0, 4 );
$shop_label   = 'gamer' === $brand ? 'KincsGoblin Gamer Webáruház' : 'KincsGoblin (' . ucfirst( $brand ) . ') Webáruház';

echo "=== [KGoblin Seed] Brand: {$brand} ({$shop_label}) | SKU prefix: {$sku_prefix} | Frontend: {$frontend_url} ===\n";

// 1. Alap WooCommerce és magyar pénznem beállítások
update_option( 'kg_headless_brand', $brand );
update_option( 'kg_headless_frontend_url', $frontend_url );
update_option( 'kg_headless_default_delivery_time', '1–3 munkanap' );
update_option( 'woocommerce_currency', 'HUF' );
update_option( 'woocommerce_currency_pos', 'right_space' );
update_option( 'woocommerce_price_thousand_sep', ' ' );
update_option( 'woocommerce_price_decimal_sep', ',' );
update_option( 'woocommerce_price_num_decimals', 0 );
update_option( 'woocommerce_default_country', 'HU' );
update_option( 'woocommerce_store_country', 'HU' );
update_option( 'woocommerce_store_address', 'Kossuth Lajos utca 12.' );
update_option( 'woocommerce_store_city', 'Budapest' );
update_option( 'woocommerce_store_postcode', '1053' );
update_option( 'woocommerce_coming_soon', 'no' );
update_option( 'woocommerce_store_pages_only', 'no' );
update_option( 'woocommerce_enable_guest_checkout', 'yes' );
update_option( 'woocommerce_notify_low_stock_amount', 2 );

// 2. HPOS (High-Performance Order Storage) biztonságos engedélyezése
update_option( 'woocommerce_feature_custom_orders_table_enabled', 'yes' );
if ( 'yes' !== get_option( 'woocommerce_custom_orders_table_enabled' ) ) {
	$legacy_orders = get_posts(
		array(
			'post_type'      => 'shop_order',
			'post_status'    => 'any',
			'posts_per_page' => 1,
			'fields'         => 'ids',
		)
	);
	if ( ! empty( $legacy_orders ) ) {
		update_option( 'woocommerce_custom_orders_table_data_sync_enabled', 'yes' );
	}
	update_option( 'woocommerce_custom_orders_table_enabled', 'yes' );
}

// 3. Teszt fizetési módok (BACS és COD) aktiválása
$bacs_settings                 = get_option( 'woocommerce_bacs_settings', array() );
$bacs_settings['enabled']      = 'yes';
$bacs_settings['title']        = 'Előre utalás (Banki átutalás)';
$bacs_settings['description']  = 'A megrendelés végösszegét bankszámlánkra történő átutalással egyenlítheted ki.';
$bacs_settings['instructions'] = 'Kérjük, a közlemény rovatban tüntesd fel a rendelési számodat!';
update_option( 'woocommerce_bacs_settings', $bacs_settings );

$cod_settings                       = get_option( 'woocommerce_cod_settings', array() );
$cod_settings['enabled']            = 'yes';
$cod_settings['title']              = 'Utánvétes fizetés a futárnál';
$cod_settings['description']        = 'Fizetés készpénzzel vagy bankkártyával közvetlenül a futárnak az átvételkor.';
$cod_settings['instructions']       = 'Készpénzzel és bankkártyával is fizethetsz a futárnál.';
$cod_settings['enable_for_virtual'] = 'yes';
update_option( 'woocommerce_cod_settings', $cod_settings );

// 3b. Fizetési gatewayek (Stripe, Barion, SimplePay) sandbox/teszt alapbeállítása env-változókból (ADR-0017, KG-13).
// Titkos kulcs soha nincs kódba égetve: ha az env-kulcs meg van adva, a seed engedélyezi és beállítja a teszt módot.
$stripe_pub_key = trim( (string) ( getenv( 'STRIPE_TEST_PUBLISHABLE_KEY' ) ?: '' ) );
$stripe_sec_key = trim( (string) ( getenv( 'STRIPE_TEST_SECRET_KEY' ) ?: '' ) );
$stripe_wh_sec  = trim( (string) ( getenv( 'STRIPE_TEST_WEBHOOK_SECRET' ) ?: '' ) );
$stripe_opts    = get_option( 'woocommerce_stripe_settings', array() );
if ( ! is_array( $stripe_opts ) ) {
	$stripe_opts = array();
}
$stripe_opts['testmode']                       = 'yes';
$stripe_opts['upe_checkout_experience_enabled'] = 'yes';
if ( '' !== $stripe_pub_key && '' !== $stripe_sec_key ) {
	$stripe_opts['enabled']              = 'yes';
	$stripe_opts['test_publishable_key'] = $stripe_pub_key;
	$stripe_opts['test_secret_key']      = $stripe_sec_key;
	if ( '' !== $stripe_wh_sec ) {
		$stripe_opts['test_webhook_secret'] = $stripe_wh_sec;
	}
	echo "Stripe teszt gateway engedélyezve (env kulcsokkal).\n";
}
update_option( 'woocommerce_stripe_settings', $stripe_opts );

$barion_poskey = trim( (string) ( getenv( 'BARION_TEST_POSKEY' ) ?: '' ) );
$barion_payee  = trim( (string) ( getenv( 'BARION_TEST_PAYEE_EMAIL' ) ?: '' ) );
$barion_opts   = get_option( 'woocommerce_barion_settings', array() );
if ( ! is_array( $barion_opts ) ) {
	$barion_opts = array();
}
$barion_opts['environment'] = 'test';
if ( '' !== $barion_poskey ) {
	$barion_opts['enabled'] = 'yes';
	$barion_opts['poskey']  = $barion_poskey;
	if ( '' !== $barion_payee ) {
		$barion_opts['payee'] = $barion_payee;
	}
	echo "Barion teszt gateway engedélyezve (env POSKey-jel).\n";
}
update_option( 'woocommerce_barion_settings', $barion_opts );

$sp_merchant = trim( (string) ( getenv( 'SIMPLEPAY_SANDBOX_MERCHANT_HUF' ) ?: '' ) );
$sp_secret   = trim( (string) ( getenv( 'SIMPLEPAY_SANDBOX_SECRET_HUF' ) ?: '' ) );
$sp_opts     = get_option( 'woocommerce_simplepay_settings', array() );
if ( ! is_array( $sp_opts ) ) {
	$sp_opts = array();
}
$sp_opts['sandbox'] = 'yes';
if ( '' !== $sp_merchant && '' !== $sp_secret ) {
	$sp_opts['enabled']             = 'yes';
	$sp_opts['huf_sandbox_merchant'] = $sp_merchant;
	$sp_opts['huf_sandbox_secret']   = $sp_secret;
	echo "SimplePay sandbox gateway engedélyezve (env kulcsokkal).\n";
}
update_option( 'woocommerce_simplepay_settings', $sp_opts );

// 4. Szállítási zóna és módok biztosítása (Magyarország: házhozszállítás, csomagautomata, ingyenes szállítás 25 000 Ft felett)
if ( class_exists( 'WC_Shipping_Zones' ) ) {
	$hu_zone_name = 'Magyarország';
	$hu_zone      = null;
	foreach ( \WC_Shipping_Zones::get_zones() as $zone_data ) {
		if ( isset( $zone_data['zone_name'] ) && $hu_zone_name === $zone_data['zone_name'] ) {
			$hu_zone = new \WC_Shipping_Zone( (int) $zone_data['id'] );
			break;
		}
	}

	if ( ! $hu_zone ) {
		$hu_zone = new \WC_Shipping_Zone();
		$hu_zone->set_zone_name( $hu_zone_name );
		$hu_zone->set_zone_order( 0 );
		$hu_zone->add_location( 'HU', 'country' );
		$hu_zone->save();
		echo "Magyarország szállítási zóna létrehozva (#{$hu_zone->get_id()}).\n";
	}

	$existing_hu_methods = array();
	foreach ( $hu_zone->get_shipping_methods( false ) as $method ) {
		$existing_hu_methods[ $method->id ] = $method;
	}

	$flat_instance_id = isset( $existing_hu_methods['flat_rate'] )
		? (int) $existing_hu_methods['flat_rate']->instance_id
		: (int) $hu_zone->add_shipping_method( 'flat_rate' );
	update_option(
		"woocommerce_flat_rate_{$flat_instance_id}_settings",
		array(
			'title'      => 'Házhozszállítás (GLS)',
			'tax_status' => 'none',
			'cost'       => '1490',
		)
	);
	echo "Szállítási mód szinkronizálva: Házhozszállítás (GLS) 1 490 Ft (#{$flat_instance_id}).\n";

	$pickup_instance_id = isset( $existing_hu_methods['local_pickup'] )
		? (int) $existing_hu_methods['local_pickup']->instance_id
		: (int) $hu_zone->add_shipping_method( 'local_pickup' );
	update_option(
		"woocommerce_local_pickup_{$pickup_instance_id}_settings",
		array(
			'title'      => 'Csomagautomata',
			'tax_status' => 'none',
			'cost'       => '990',
		)
	);
	echo "Szállítási mód szinkronizálva: Csomagautomata 990 Ft (#{$pickup_instance_id}).\n";

	$free_instance_id = isset( $existing_hu_methods['free_shipping'] )
		? (int) $existing_hu_methods['free_shipping']->instance_id
		: (int) $hu_zone->add_shipping_method( 'free_shipping' );
	update_option(
		"woocommerce_free_shipping_{$free_instance_id}_settings",
		array(
			'title'            => 'Ingyenes szállítás',
			'requires'         => 'min_amount',
			'min_amount'       => '25000',
			'ignore_discounts' => 'no',
		)
	);
	echo "Szállítási mód szinkronizálva: Ingyenes szállítás 25 000 Ft felett (#{$free_instance_id}).\n";

	// Fallback zóna (0): külföldi (EU) kosarakhoz egységes futárdíj, egyezve a fixture-rel.
	$default_zone         = new \WC_Shipping_Zone( 0 );
	$existing_def_methods = array();
	foreach ( $default_zone->get_shipping_methods( false ) as $method ) {
		$existing_def_methods[ $method->id ] = $method;
	}
	$eu_flat_instance_id = isset( $existing_def_methods['flat_rate'] )
		? (int) $existing_def_methods['flat_rate']->instance_id
		: (int) $default_zone->add_shipping_method( 'flat_rate' );
	update_option(
		"woocommerce_flat_rate_{$eu_flat_instance_id}_settings",
		array(
			'title'      => 'Nemzetközi futárszolgálat (EU)',
			'tax_status' => 'none',
			'cost'       => '3990',
		)
	);
	echo "Fallback szállítási mód szinkronizálva: Nemzetközi futárszolgálat (EU) 3 990 Ft (#{$eu_flat_instance_id}).\n";
}

// 4b. Kuponok engedélyezése és teszt kupon (GOBLIN10, 10% kedvezmény) idempotens létrehozása (KG-12)
update_option( 'woocommerce_enable_coupons', 'yes' );
if ( class_exists( 'WC_Coupon' ) && function_exists( 'wc_get_coupon_id_by_code' ) ) {
	$coupon_code = 'GOBLIN10';
	$coupon_id   = wc_get_coupon_id_by_code( $coupon_code );
	$coupon      = $coupon_id ? new \WC_Coupon( $coupon_id ) : new \WC_Coupon();
	$coupon->set_code( $coupon_code );
	$coupon->set_discount_type( 'percent' );
	$coupon->set_amount( 10 );
	$coupon->set_description( 'KGoblin teszt kupon: 10% kedvezmény a kosárra.' );
	$coupon->set_individual_use( false );
	$coupon->set_free_shipping( false );
	$saved_coupon_id = $coupon->save();
	echo "Teszt kupon kész: {$coupon_code} (10%, #{$saved_coupon_id}).\n";
}

// 5. Jogi és WooCommerce alapoldalak létrehozása (idempotensen)
$pages_config = array(
	'bolt'                     => array(
		'title'   => 'Bolt',
		'content' => '',
		'option'  => 'woocommerce_shop_page_id',
	),
	'kosar'                    => array(
		'title'   => 'Kosár',
		'content' => '<!-- wp:woocommerce/cart /-->',
		'option'  => 'woocommerce_cart_page_id',
	),
	'penztar'                  => array(
		'title'   => 'Pénztár',
		'content' => '<!-- wp:woocommerce/checkout /-->',
		'option'  => 'woocommerce_checkout_page_id',
	),
	'fiokom'                   => array(
		'title'   => 'Fiókom',
		'content' => '[woocommerce_my_account]',
		'option'  => 'woocommerce_myaccount_page_id',
	),
	'aszf'                     => array(
		'title'   => 'Általános Szerződési Feltételek (ÁSZF)',
		'content' => "<h2>Általános Szerződési Feltételek</h2><p>Jelen ÁSZF a {$shop_label} (Üzemeltető: KincsGoblin Kft., 1053 Budapest, Kossuth Lajos utca 12., Adószám: 12345678-2-42) által nyújtott elektronikus kereskedelmi szolgáltatásokat igénybe vevő Vásárló jogait és kötelezettségeit szabályozza.</p><h3>1. Elállási jog</h3><p>A fogyasztót a 45/2014. (II. 26.) Korm. rendelet alapján 14 napos indokolás nélküli elállási jog illeti meg.</p><h3>2. Jótállás és kellékszavatosság</h3><p>Minden tartós fogyasztási cikkre (perifériák, hardverek) a hatályos magyar jogszályok szerinti kötelező jótállást biztosítunk.</p>",
		'option'  => 'woocommerce_terms_page_id',
	),
	'adatkezelesi-tajekoztato' => array(
		'title'   => 'Adatkezelési tájékoztató',
		'content' => '<h2>Adatkezelési tájékoztató (GDPR)</h2><p>A KincsGoblin Kft. a megrendelések teljesítése, számlázás és kiszállítás céljából kezeli a Vásárlók személyes adatait az EU 2016/679 rendelete (GDPR) és az Infotv. előírásainak megfelelően.</p>',
		'option'  => 'wp_page_for_privacy_policy',
	),
	'elallasi-tajekoztato'     => array(
		'title'   => 'Elállási tájékoztató',
		'content' => '<h2>Elállási jog gyakorlásának menete</h2><p>A fogyasztó a termék kézhezvételétől számított 14 napon belül jogosult indokolás nélkül elállni a szerződéstől.</p>',
		'option'  => '',
	),
);

foreach ( $pages_config as $slug => $page_data ) {
	$existing = get_page_by_path( $slug, OBJECT, 'page' );
	if ( $existing ) {
		wp_update_post(
			array(
				'ID'           => $existing->ID,
				'post_title'   => $page_data['title'],
				'post_content' => $page_data['content'],
				'post_status'  => 'publish',
			)
		);
		$page_id = (int) $existing->ID;
	} else {
		$page_id = (int) wp_insert_post(
			array(
				'post_title'   => $page_data['title'],
				'post_name'    => $slug,
				'post_content' => $page_data['content'],
				'post_status'  => 'publish',
				'post_type'    => 'page',
			)
		);
	}

	if ( '' !== $page_data['option'] && $page_id > 0 ) {
		update_option( $page_data['option'], $page_id );
	}
	echo "Oldal szinkronizálva: {$page_data['title']} (#{$page_id})\n";
}

// 6. POD teszt-katalógus: egyetlen forrás a seednek és a woo-client fixture-generátorának
//    (wordpress/seed/pod-catalog.json, docs/brand/pod-teszt-katalogus.md). A termékképek a webapp statikus
//    mappájából jönnek (apps/web/public/brands/gamer/products/), amelyet a Compose csak olvashatóan csatol.
$seed_dir      = rtrim( (string) ( getenv( 'KG_SEED_DIR' ) ?: '/var/www/seed' ), '/' );
$seed_media    = rtrim( (string) ( getenv( 'KG_SEED_MEDIA_DIR' ) ?: '/var/www/seed-media' ), '/' );
$catalog_raw   = file_get_contents( $seed_dir . '/pod-catalog.json' );
$catalog       = is_string( $catalog_raw ) ? json_decode( $catalog_raw, true ) : null;
if ( ! is_array( $catalog ) ) {
	fwrite( STDERR, "[KGoblin Seed] HIBA: a {$seed_dir}/pod-catalog.json nem olvasható.\n" );
	exit( 1 );
}
$media_subdir = (string) $catalog['mediaPath'];

/**
 * Termékkép feltöltése a médiatárba idempotensen (a `_kg_seed_asset` meta alapján). Ha a forrásfájl nincs
 * csatolva (pl. más Compose-fájl), a termék kép nélkül készül el, a seed nem áll meg.
 */
function kg_seed_ensure_media( string $file, string $alt, string $media_dir, string $media_subdir ): int {
	$asset_key = 'pod/' . $file;
	$existing  = get_posts(
		array(
			'post_type'      => 'attachment',
			'post_status'    => 'inherit',
			'posts_per_page' => 1,
			'fields'         => 'ids',
			'meta_key'       => '_kg_seed_asset',
			'meta_value'     => $asset_key,
		)
	);
	if ( ! empty( $existing ) ) {
		$att_id = (int) $existing[0];
		update_post_meta( $att_id, '_wp_attachment_image_alt', $alt );
		return $att_id;
	}

	$source = $media_dir . '/' . $file;
	if ( ! is_readable( $source ) ) {
		echo "Figyelmeztetés: hiányzó termékkép, a termék kép nélkül készül: {$source}\n";
		return 0;
	}

	$upload_dir = wp_upload_dir();
	$target_dir = trailingslashit( $upload_dir['basedir'] ) . $media_subdir;
	if ( ! file_exists( $target_dir ) ) {
		wp_mkdir_p( $target_dir );
	}
	$filepath = trailingslashit( $target_dir ) . $file;
	if ( ! copy( $source, $filepath ) ) {
		echo "Figyelmeztetés: a termékkép nem másolható: {$file}\n";
		return 0;
	}

	$attachment_id = wp_insert_attachment(
		array(
			'guid'           => trailingslashit( $upload_dir['baseurl'] ) . $media_subdir . '/' . $file,
			'post_mime_type' => 'image/webp',
			'post_title'     => $alt,
			'post_content'   => '',
			'post_status'    => 'inherit',
		),
		$filepath
	);
	if ( is_wp_error( $attachment_id ) || ! $attachment_id ) {
		return 0;
	}

	$attach_data = wp_generate_attachment_metadata( $attachment_id, $filepath );
	wp_update_attachment_metadata( $attachment_id, $attach_data );
	update_post_meta( $attachment_id, '_wp_attachment_image_alt', $alt );
	update_post_meta( $attachment_id, '_kg_seed_asset', $asset_key );

	return (int) $attachment_id;
}

// A régi gamer-periféria tesztadat helyére a POD-katalógus lép: a régi termékek kukába kerülnek.
$legacy_skus = array( 'KB-001', 'MS-002', 'HS-003', 'MC-004', 'CM-005', 'PD-006', 'AR-007', 'LT-008', 'VAR-009', 'PRE-010', 'OOS-011', 'LOW-012' );
foreach ( $legacy_skus as $legacy_sku ) {
	$legacy_id = wc_get_product_id_by_sku( $sku_prefix . '-' . $legacy_sku );
	if ( $legacy_id ) {
		$legacy_product = wc_get_product( $legacy_id );
		if ( $legacy_product ) {
			foreach ( $legacy_product->get_children() as $child_id ) {
				wp_trash_post( $child_id );
			}
			wp_trash_post( $legacy_id );
			echo "Régi teszttermék kukába: [{$sku_prefix}-{$legacy_sku}] (#{$legacy_id})\n";
		}
	}
}

// 7. Globális WooCommerce attribútumok és kifejezések
function kg_seed_ensure_attribute( string $slug, string $label, array $terms ): array {
	$taxonomy = wc_attribute_taxonomy_name( $slug );
	$attr_id  = wc_attribute_taxonomy_id_by_name( $taxonomy );

	if ( ! $attr_id ) {
		$attr_id = wc_create_attribute(
			array(
				'name'         => $label,
				'slug'         => $slug,
				'type'         => 'select',
				'order_by'     => 'menu_order',
				'has_archives' => false,
			)
		);
		if ( is_wp_error( $attr_id ) ) {
			echo 'Attribútum hiba (' . $slug . '): ' . $attr_id->get_error_message() . "\n";
			return array();
		}
		register_taxonomy(
			$taxonomy,
			array( 'product' ),
			array(
				'hierarchical' => false,
				'show_ui'      => true,
				'query_var'    => true,
				'rewrite'      => false,
			)
		);
	}

	if ( ! taxonomy_exists( $taxonomy ) ) {
		register_taxonomy(
			$taxonomy,
			array( 'product' ),
			array(
				'hierarchical' => false,
				'show_ui'      => true,
				'query_var'    => true,
				'rewrite'      => false,
			)
		);
	}

	$term_ids = array();
	foreach ( $terms as $term_slug => $term_name ) {
		$existing = term_exists( $term_slug, $taxonomy );
		if ( ! $existing ) {
			$created = wp_insert_term( $term_name, $taxonomy, array( 'slug' => $term_slug ) );
			if ( ! is_wp_error( $created ) ) {
				$term_ids[ $term_slug ] = (int) $created['term_id'];
			}
		} else {
			$tid = is_array( $existing ) ? (int) $existing['term_id'] : (int) $existing;
			wp_update_term( $tid, $taxonomy, array( 'name' => $term_name ) );
			$term_ids[ $term_slug ] = $tid;
		}
	}

	echo "Attribútum kész: {$taxonomy} (#{$attr_id}) [" . implode( ', ', array_keys( $term_ids ) ) . "]\n";
	return array(
		'id'       => (int) $attr_id,
		'taxonomy' => $taxonomy,
		'terms'    => $term_ids,
	);
}

$attributes_map = array();
foreach ( $catalog['attributes'] as $attr_slug => $attr_def ) {
	$attributes_map[ $attr_slug ] = kg_seed_ensure_attribute( $attr_slug, (string) $attr_def['name'], $attr_def['terms'] );
}

// A régi, csak a periféria-termékekhez használt attribútumok és szín-kifejezések törlése.
foreach ( array( 'kapcsolo', 'platform' ) as $legacy_attr ) {
	$legacy_attr_id = wc_attribute_taxonomy_id_by_name( wc_attribute_taxonomy_name( $legacy_attr ) );
	if ( $legacy_attr_id ) {
		wc_delete_attribute( $legacy_attr_id );
		echo "Régi attribútum törölve: pa_{$legacy_attr}\n";
	}
}
foreach ( array( 'obszidian-fekete', 'goblin-arany', 'holdfeny-feher' ) as $legacy_term ) {
	$legacy_term_obj = get_term_by( 'slug', $legacy_term, $attributes_map['szin']['taxonomy'] );
	if ( $legacy_term_obj ) {
		wp_delete_term( (int) $legacy_term_obj->term_id, $attributes_map['szin']['taxonomy'] );
	}
}

delete_transient( 'wc_attribute_taxonomies' );

// 8. Termékcímkék (kiemelt + ritkaság)
$tags_data = array(
	'kiemelt'            => 'Kiemelt',
	'ritkasag-gyakori'   => 'Gyakori',
	'ritkasag-ritka'     => 'Ritka',
	'ritkasag-epikus'    => 'Epikus',
	'ritkasag-legendas'  => 'Legendás',
);
$tag_ids = array();
foreach ( $tags_data as $tag_slug => $tag_name ) {
	$existing = term_exists( $tag_slug, 'product_tag' );
	if ( ! $existing ) {
		$created = wp_insert_term( $tag_name, 'product_tag', array( 'slug' => $tag_slug ) );
		if ( ! is_wp_error( $created ) ) {
			$tag_ids[ $tag_slug ] = (int) $created['term_id'];
		}
	} else {
		$tid = is_array( $existing ) ? (int) $existing['term_id'] : (int) $existing;
		wp_update_term( $tid, 'product_tag', array( 'name' => $tag_name ) );
		$tag_ids[ $tag_slug ] = $tid;
	}
}

// 9. Kollekciók: a katalógus kollekciói a termékkategóriák
$categories_data = array();
foreach ( $catalog['collections'] as $collection ) {
	$categories_data[ $collection['slug'] ] = array(
		'name'        => $collection['name'],
		'description' => $collection['description'],
	);
}

$category_ids = array();
foreach ( $categories_data as $slug => $cat_info ) {
	$term = term_exists( $slug, 'product_cat' );
	if ( ! $term ) {
		$term = wp_insert_term(
			$cat_info['name'],
			'product_cat',
			array(
				'slug'        => $slug,
				'description' => $cat_info['description'],
			)
		);
	} else {
		$tid = is_array( $term ) ? (int) $term['term_id'] : (int) $term;
		wp_update_term(
			$tid,
			'product_cat',
			array(
				'name'        => $cat_info['name'],
				'description' => $cat_info['description'],
			)
		);
	}

	if ( ! is_wp_error( $term ) ) {
		$category_ids[ $slug ] = is_array( $term ) ? (int) $term['term_id'] : (int) $term;
		echo "Kategória kész: {$cat_info['name']} (#{$category_ids[$slug]})\n";
	}
}

// A régi periféria-kategóriák törlése (a termékeik már a kukában vannak).
foreach ( array( 'gamer-periferiak', 'streaming-es-audio', 'ergonomia-es-kiegeszitok', 'gyujtoi-kiadasok' ) as $legacy_cat ) {
	$legacy_cat_term = get_term_by( 'slug', $legacy_cat, 'product_cat' );
	if ( $legacy_cat_term ) {
		wp_delete_term( (int) $legacy_cat_term->term_id, 'product_cat' );
		echo "Régi kategória törölve: {$legacy_cat}\n";
	}
}

// 10. POD-termékek a katalógusból: grafikánként póló, kapucnis pulóver és matrica (változatos termékek), plusz
//     kollekciónként egy egyszerű matricacsomag. A tesztállapotok (akció, hiányzó és elfogyott változat, kevés
//     készlet, előrendelés) a katalógus `overrides` mezőjéből jönnek, ugyanúgy, mint a fixture-ben.
$now         = time();
$day_seconds = defined( 'DAY_IN_SECONDS' ) ? (int) DAY_IN_SECONDS : 86400;

/**
 * Omnibus-ártörténet: 25 napja a normál ár, 12 napja a 30 napos legalacsonyabb ár, akciónál 2 napja indult akció.
 */
function kg_seed_price_history( \WC_Product $product, int $regular, int $lowest_30, bool $is_sale, int $now, int $day_seconds ): void {
	$product->update_meta_data(
		\KG_Headless\Omnibus::META_HISTORY,
		array(
			array(
				'timestamp' => $now - ( 25 * $day_seconds ),
				'price'     => $regular,
				'is_sale'   => false,
			),
			array(
				'timestamp' => $now - ( 12 * $day_seconds ),
				'price'     => $lowest_30,
				'is_sale'   => $lowest_30 < $regular,
			),
		)
	);
	$product->update_meta_data( \KG_Headless\Omnibus::META_SALE_START_TS, (string) ( $is_sale ? $now - ( 2 * $day_seconds ) : 0 ) );
	$product->delete_meta_data( \KG_Headless\Omnibus::META_LOWEST_30_DAYS );
}

function kg_seed_set_prices( \WC_Product $product, int $regular, ?int $sale ): bool {
	$product->set_regular_price( (string) $regular );
	$is_sale = null !== $sale && $sale < $regular;
	$product->set_sale_price( $is_sale ? (string) $sale : '' );
	$product->set_price( (string) ( $is_sale ? $sale : $regular ) );
	return $is_sale;
}

function kg_seed_paragraphs( array $lines, array $vars ): string {
	$out = array();
	foreach ( $lines as $line ) {
		$out[] = '<p>' . strtr( (string) $line, $vars ) . '</p>';
	}
	return implode( "\n", $out );
}

function kg_seed_attribute( array $meta, array $term_slugs, int $position, bool $variation ): \WC_Product_Attribute {
	$options = array();
	foreach ( $term_slugs as $slug ) {
		if ( isset( $meta['terms'][ $slug ] ) ) {
			$options[] = $meta['terms'][ $slug ];
		}
	}
	$attr = new \WC_Product_Attribute();
	$attr->set_id( $meta['id'] );
	$attr->set_name( $meta['taxonomy'] );
	$attr->set_options( $options );
	$attr->set_position( $position );
	$attr->set_visible( true );
	$attr->set_variation( $variation );
	return $attr;
}

/** A termék közös mezői: név, leírások, kategória, címkék, képek, szállítási idő. */
function kg_seed_fill_product( \WC_Product $product, array $spec, array $category_ids, array $tag_ids ): void {
	$product->set_name( $spec['name'] );
	$product->set_sku( $spec['sku'] );
	$product->set_slug( $spec['slug'] );
	$product->set_status( 'publish' );
	$product->set_catalog_visibility( 'visible' );
	$product->set_featured( $spec['featured'] );
	$product->set_short_description( $spec['short'] );
	$product->set_description( $spec['description'] );
	$product->set_category_ids( isset( $category_ids[ $spec['collection'] ] ) ? array( $category_ids[ $spec['collection'] ] ) : array() );

	$assigned = array();
	foreach ( array_merge( $spec['featured'] ? array( 'kiemelt' ) : array(), array( 'ritkasag-' . $spec['rarity'] ) ) as $tag_slug ) {
		if ( isset( $tag_ids[ $tag_slug ] ) ) {
			$assigned[] = $tag_ids[ $tag_slug ];
		}
	}
	$product->set_tag_ids( $assigned );

	$images = array_values( array_filter( $spec['images'] ) );
	$product->set_image_id( $images[0] ?? 0 );
	$product->set_gallery_image_ids( array_slice( $images, 1 ) );
	$product->update_meta_data( \KG_Headless\Product_Extensions::META_DELIVERY_TIME, $spec['delivery'] );
}

/** Régi slug (`_wp_old_slug`), hogy a kg-headless 301-gyel átirányítsa. */
function kg_seed_old_slugs( int $product_id, array $old_slugs ): void {
	$existing = get_post_meta( $product_id, '_wp_old_slug', false );
	foreach ( $old_slugs as $old ) {
		if ( ! in_array( $old, $existing, true ) ) {
			add_post_meta( $product_id, '_wp_old_slug', $old );
		}
	}
}

$attr_names = array();
foreach ( $catalog['attributes'] as $attr_slug => $attr_def ) {
	$attr_names[ $attr_slug ] = $attr_def['terms'];
}

$product_count = 0;
foreach ( $catalog['designs'] as $design ) {
	foreach ( array( 'polo', 'pulover', 'matrica' ) as $type_slug ) {
		$type      = $catalog['types'][ $type_slug ];
		$over      = $design['overrides'][ $type_slug ] ?? array();
		$sku       = $sku_prefix . '-' . $design['code'] . '-' . $type['code'];
		$delivery  = (string) ( $over['deliveryTime'] ?? $type['deliveryTime'] );
		$vars      = array(
			'{title}' => $design['title'],
			'{story}' => $design['story'],
		);
		$is_sticker = 'matrica' === $type_slug;
		$no_image   = ! empty( $over['noImage'] );

		// Változat-kombinációk: ruhán szín × méret, matricán méret.
		$combos = array();
		if ( $is_sticker ) {
			foreach ( $type['sizes'] as $size => $price ) {
				$combos[] = array(
					'attrs'   => array( $attributes_map['matricameret']['taxonomy'] => $size ),
					'key'     => $size,
					'regular' => (int) $price,
					'sku'     => $sku . '-' . $type['sizeCodes'][ $size ],
					'file'    => $design['slug'] . '-matrica.webp',
					'alt'     => $design['title'] . ' matrica',
				);
			}
		} else {
			foreach ( $type['colors'] as $color ) {
				foreach ( $type['sizes'] as $size ) {
					$combos[] = array(
						'attrs'   => array(
							$attributes_map['szin']['taxonomy']  => $color,
							$attributes_map['meret']['taxonomy'] => $size,
						),
						'key'     => $color . '|' . $size,
						'regular' => (int) $type['price'],
						'sku'     => $sku . '-' . $catalog['colorCodes'][ $color ] . '-' . $attr_names['meret'][ $size ],
						'file'    => $design['slug'] . '-' . $type_slug . '-' . $color . '.webp',
						'alt'     => $design['title'] . ' ' . $type['nameSuffix'] . ', ' . strtolower( $attr_names['szin'][ $color ] ),
					);
				}
			}
		}

		$missing      = array_map( fn( $pair ) => implode( '|', $pair ), $over['missing'] ?? array() );
		$out_of_stock = array_map( fn( $pair ) => implode( '|', $pair ), $over['outOfStock'] ?? array() );

		$image_ids = array();
		foreach ( $combos as $i => $combo ) {
			$combos[ $i ]['image'] = $no_image ? 0 : kg_seed_ensure_media( $combo['file'], $combo['alt'], $seed_media, $media_subdir );
			if ( $combos[ $i ]['image'] && ! in_array( $combos[ $i ]['image'], $image_ids, true ) ) {
				$image_ids[] = $combos[ $i ]['image'];
			}
		}

		$existing_id = wc_get_product_id_by_sku( $sku );
		$product     = ( $existing_id && wc_get_product( $existing_id ) instanceof \WC_Product_Variable )
			? wc_get_product( $existing_id )
			: new \WC_Product_Variable();

		kg_seed_fill_product(
			$product,
			array(
				'name'        => $design['title'] . ' ' . $type['nameSuffix'],
				'sku'         => $sku,
				'slug'        => $design['slug'] . '-' . $type_slug,
				'featured'    => in_array( $type_slug, $design['featured'], true ),
				'short'       => '<p>' . strtr( (string) $type['shortDescription'], $vars ) . '</p>',
				'description' => kg_seed_paragraphs( $type['description'], $vars ),
				'collection'  => $design['collection'],
				'rarity'      => $design['rarity'],
				'images'      => $image_ids,
				'delivery'    => $delivery,
			),
			$category_ids,
			$tag_ids
		);

		$product_attrs = array( kg_seed_attribute( $attributes_map['tipus'], array( $type_slug ), 0, false ) );
		if ( $is_sticker ) {
			$product_attrs[] = kg_seed_attribute( $attributes_map['matricameret'], array_keys( $type['sizes'] ), 1, true );
		} else {
			$product_attrs[] = kg_seed_attribute( $attributes_map['szin'], $type['colors'], 1, true );
			$product_attrs[] = kg_seed_attribute( $attributes_map['meret'], $type['sizes'], 2, true );
		}
		$product->set_attributes( $product_attrs );
		$product_id = $product->save();
		kg_seed_old_slugs( $product_id, $over['oldSlugs'] ?? array() );

		foreach ( $combos as $combo ) {
			$vid = wc_get_product_id_by_sku( $combo['sku'] );
			if ( in_array( $combo['key'], $missing, true ) ) {
				// Szándékosan nem létező kombináció: egy korábbi futás változatát is törli.
				if ( $vid ) {
					wp_delete_post( $vid, true );
				}
				continue;
			}
			$variation = ( $vid && wc_get_product( $vid ) instanceof \WC_Product_Variation )
				? wc_get_product( $vid )
				: new \WC_Product_Variation();

			$sale     = $over['sale'] ?? ( $over['saleSizes'][ $combo['key'] ] ?? null );
			$sold_out = ! empty( $over['soldOut'] ) || in_array( $combo['key'], $out_of_stock, true );
			$low      = $over['lowStock'][ $combo['key'] ] ?? null;

			$variation->set_parent_id( $product_id );
			$variation->set_sku( $combo['sku'] );
			$variation->set_status( 'publish' );
			$variation->set_attributes( $combo['attrs'] );
			$is_sale = kg_seed_set_prices( $variation, $combo['regular'], $sale ? (int) $sale['price'] : null );

			$variation->set_manage_stock( true );
			if ( $sold_out ) {
				$variation->set_stock_quantity( 0 );
				$variation->set_backorders( 'no' );
				$variation->set_stock_status( 'outofstock' );
			} elseif ( ! empty( $over['backorder'] ) ) {
				$variation->set_stock_quantity( 0 );
				$variation->set_backorders( 'notify' );
				$variation->set_stock_status( 'onbackorder' );
			} else {
				$variation->set_stock_quantity( null !== $low ? (int) $low : (int) $type['stock'] );
				$variation->set_backorders( 'no' );
				$variation->set_stock_status( 'instock' );
			}
			$variation->set_image_id( $combo['image'] );
			kg_seed_price_history( $variation, $combo['regular'], $sale ? (int) $sale['lowest30'] : $combo['regular'], $is_sale, $now, $day_seconds );
			$variation->save();
		}

		\WC_Product_Variable::sync( $product_id );
		wc_delete_product_transients( $product_id );
		++$product_count;
		echo "POD-termék kész: [{$sku}] {$design['title']} {$type['nameSuffix']} (#{$product_id})\n";
	}
}

foreach ( $catalog['packs'] as $pack ) {
	$sku         = $sku_prefix . '-' . $pack['code'];
	$existing_id = wc_get_product_id_by_sku( $sku );
	$product     = $existing_id ? wc_get_product( $existing_id ) : new \WC_Product_Simple();
	$image       = kg_seed_ensure_media( $pack['slug'] . '.webp', $pack['name'], $seed_media, $media_subdir );

	kg_seed_fill_product(
		$product,
		array(
			'name'        => $pack['name'],
			'sku'         => $sku,
			'slug'        => $pack['slug'],
			'featured'    => (bool) $pack['featured'],
			'short'       => '<p>' . $pack['shortDescription'] . '</p>',
			'description' => kg_seed_paragraphs( $pack['description'], array() ),
			'collection'  => $pack['collection'],
			'rarity'      => $pack['rarity'],
			'images'      => array( $image ),
			'delivery'    => (string) $catalog['types']['matrica']['deliveryTime'],
		),
		$category_ids,
		$tag_ids
	);
	$sale    = $pack['sale'] ?? null;
	$is_sale = kg_seed_set_prices( $product, (int) $pack['price'], $sale ? (int) $sale['price'] : null );
	$product->set_manage_stock( true );
	$product->set_stock_quantity( (int) $pack['stock'] );
	$product->set_backorders( 'no' );
	$product->set_stock_status( 'instock' );
	$product->set_attributes( array( kg_seed_attribute( $attributes_map['tipus'], array( 'matrica' ), 0, false ) ) );
	kg_seed_price_history( $product, (int) $pack['price'], $sale ? (int) $sale['lowest30'] : (int) $pack['price'], $is_sale, $now, $day_seconds );
	$product_id = $product->save();
	++$product_count;
	echo "Matricacsomag kész: [{$sku}] {$pack['name']} (#{$product_id})\n";
}

// 11. WooCommerce webhookok automatikus beállítása a Next.js revalidáláshoz (KG-46)
$webhook_secret = trim( (string) ( getenv( 'KG_WEBHOOK_SECRET' ) ?: 'kg_local_' . $brand . '_webhook_secret' ) );
$custom_wh_url  = trim( (string) ( getenv( 'KG_WEBHOOK_DELIVERY_URL' ) ?: '' ) );
if ( '' !== $custom_wh_url ) {
	$delivery_url = $custom_wh_url;
} else {
	$parsed_fe = wp_parse_url( $frontend_url );
	$fe_host   = strtolower( (string) ( $parsed_fe['host'] ?? 'localhost' ) );
	$fe_port   = isset( $parsed_fe['port'] ) ? ':' . $parsed_fe['port'] : '';
	if ( kg_seed_is_local_host( $fe_host ) ) {
		// A konténerből a `*.localhost` a saját loopbackre oldódna fel, ezért a hostgépre küldjük.
		$delivery_url = "http://host.docker.internal{$fe_port}/api/webhooks/woo/{$brand}";
	} else {
		$delivery_url = untrailingslashit( $frontend_url ) . "/api/webhooks/woo/{$brand}";
	}
}

$wh_host = strtolower( (string) ( wp_parse_url( $delivery_url, PHP_URL_HOST ) ?? '' ) );
// A lokális webhook-lazítás opciója csak teljesen lokális környezetben kerül be (máshol a plugin úgyis
// figyelmen kívül hagyja, de ne maradjon félrevezető beállítás).
if ( $fully_local && in_array( $wh_host, array( 'host.docker.internal', 'localhost', '127.0.0.1' ), true ) ) {
	update_option( 'kg_headless_allow_local_webhooks', 'yes' );
} else {
	delete_option( 'kg_headless_allow_local_webhooks' );
}

$admin_users = get_users( array( 'role' => 'administrator', 'number' => 1, 'fields' => 'ID' ) );
$wh_user_id  = ! empty( $admin_users ) ? (int) $admin_users[0] : 1;

$webhook_topics = array(
	'product.created'            => "KG ({$brand}) Termék létrehozva",
	'product.updated'            => "KG ({$brand}) Termék frissítve",
	'product.deleted'            => "KG ({$brand}) Termék törölve",
	'product.restored'           => "KG ({$brand}) Termék visszaállítva",
	'action.created_product_cat' => "KG ({$brand}) Kategória létrehozva",
	'action.edited_product_cat'  => "KG ({$brand}) Kategória frissítve",
	'action.delete_product_cat'  => "KG ({$brand}) Kategória törölve",
);

$wh_data_store = \WC_Data_Store::load( 'webhook' );
$existing_wh   = $wh_data_store->search_webhooks( array( 'limit' => 100 ) );
$by_topic      = array();
$kg_wh_prefix  = "KG ({$brand}) ";
foreach ( $existing_wh as $wh_id ) {
	$wh = wc_get_webhook( $wh_id );
	if ( $wh && str_starts_with( $wh->get_name(), $kg_wh_prefix ) ) {
		$by_topic[ $wh->get_topic() ] = $wh;
	}
}

foreach ( $webhook_topics as $topic => $label ) {
	$wh = $by_topic[ $topic ] ?? new \WC_Webhook();
	$wh->set_name( $label );
	$wh->set_user_id( $wh_user_id );
	$wh->set_topic( $topic );
	$wh->set_secret( $webhook_secret );
	$wh->set_delivery_url( $delivery_url );
	$wh->set_status( 'active' );
	$wh->set_api_version( 'wp_api_v3' );
	$saved_wh_id = $wh->save();
	echo "Webhook kész: [{$topic}] (#{$saved_wh_id}) -> {$delivery_url}\n";
}

// 12. Permalink struktúra beállítása (Store API és REST v3 végpontokhoz)
update_option( 'permalink_structure', '/%postname%/' );
flush_rewrite_rules();

echo "=== [KGoblin Seed KÉSZ] Brand ({$brand}) " . count( $catalog['collections'] ) . " kollekcióval, {$product_count} POD-termékkel és aktív webhookokkal kész! ===\n";

