<?php
/**
 * Plugin Name: KGoblin Headless Commerce
 * Plugin URI: https://github.com/Kincs-Goblin/KGoblin
 * Description: Headless WooCommerce backend kiegészítés a KGoblin multi-brand platformhoz: Store API céges számla és adószám validáció, kötelező jogi nyilatkozatok (ÁSZF, fizetési kötelezettség), EU Omnibus 30 napos legalacsonyabb ár követés és Store API kiterjesztés, valamint nem-admin kérések átirányítása a Next.js storefrontra.
 * Version: 0.1.0
 * Author: KGoblin Team
 * Requires at least: 6.4
 * Requires PHP: 8.2
 * WC requires at least: 8.5
 * WC tested up to: 11.3
 * Text Domain: kg-headless
 *
 * @package KG_Headless
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'KG_HEADLESS_VERSION', '0.1.0' );
define( 'KG_HEADLESS_PATH', plugin_dir_path( __FILE__ ) );

require_once KG_HEADLESS_PATH . 'includes/class-kg-omnibus.php';
require_once KG_HEADLESS_PATH . 'includes/class-kg-product-extensions.php';
require_once KG_HEADLESS_PATH . 'includes/class-kg-checkout-fields.php';
require_once KG_HEADLESS_PATH . 'includes/class-kg-slug-redirects.php';

/**
 * 1. WooCommerce HPOS (High-Performance Order Storage) kompatibilitás deklarálása.
 */
add_action(
	'before_woocommerce_init',
	function (): void {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility(
				'custom_order_tables',
				__FILE__,
				true
			);
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility(
				'cart_checkout_blocks',
				__FILE__,
				true
			);
		}
	}
);

/**
 * 2. Modulok inicializálása.
 */
add_action(
	'plugins_loaded',
	function (): void {
		\KG_Headless\Omnibus::init();
		\KG_Headless\Product_Extensions::init();
		\KG_Headless\Checkout_Fields::init();
		\KG_Headless\Slug_Redirects::init();
		add_filter( 'woocommerce_package_rates', 'kg_headless_prefer_free_shipping' );
	}
);

/**
 * Put free shipping first so Woo defaults to delivery when a previously chosen flat rate disappears.
 *
 * @param array<string, WC_Shipping_Rate> $rates Shipping rates keyed by Woo rate ID.
 * @return array<string, WC_Shipping_Rate>
 */
function kg_headless_prefer_free_shipping( array $rates ): array {
	$free_rates  = array();
	$other_rates = array();

	foreach ( $rates as $rate_id => $rate ) {
		$method_id = $rate->get_method_id();
		if ( 'free_shipping' === $method_id ) {
			$free_rates[ $rate_id ] = $rate;
		} elseif ( 'flat_rate' !== $method_id ) {
			$other_rates[ $rate_id ] = $rate;
		}
	}

	return $free_rates ? $free_rates + $other_rates : $rates;
}

/**
 * 3. Headless frontend átirányítás:
 *    Minden nem-admin, nem-REST (`wp-json`), nem-login és nem-cron frontend kérést
 *    átirányít a brandhez tartozó Next.js storefront URL-re.
 */
function kg_headless_get_frontend_url(): string {
	$env_url = getenv( 'KG_FRONTEND_URL' );
	if ( is_string( $env_url ) && '' !== trim( $env_url ) ) {
		return untrailingslashit( trim( $env_url ) );
	}

	if ( defined( 'KG_FRONTEND_URL' ) && is_string( KG_FRONTEND_URL ) && '' !== trim( KG_FRONTEND_URL ) ) {
		return untrailingslashit( trim( KG_FRONTEND_URL ) );
	}

	$opt_url = (string) get_option( 'kg_headless_frontend_url', '' );
	if ( '' !== trim( $opt_url ) ) {
		return untrailingslashit( trim( $opt_url ) );
	}

	// Nincs csendes `localhost` fallback: konfiguráció nélkül a vásárló nem kerülhet rossz hostra.
	static $logged = false; // kérésenként egyszer naplóz
	if ( ! $logged ) {
		$logged = true;
		error_log( '[kg-headless] KG_FRONTEND_URL nincs beállítva: a frontend-kérések 503-at kapnak, a Woo-linkek a WordPress saját URL-jei maradnak.' );
	}
	return '';
}

add_action(
	'template_redirect',
	function (): void {
		if (
			is_admin() ||
			wp_doing_ajax() ||
			wp_doing_cron() ||
			( defined( 'REST_REQUEST' ) && REST_REQUEST ) ||
			( defined( 'WP_CLI' ) && WP_CLI ) ||
			is_robots() ||
			is_favicon()
		) {
			return;
		}

		// Százalékkódolt (%xx) karakterek megtartása (sanitize_text_field törölné az ékezetes URL oktetteket)
		$raw_uri     = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_unslash( $_SERVER['REQUEST_URI'] ) : '/';
		$request_uri = '/' . ltrim( $raw_uri, '/' );

		// Biztonsági ellenőrzés, ha a rewrite még nem futott le wp-json vagy wp-login esetén
		if (
			str_starts_with( $request_uri, '/wp-json' ) ||
			str_starts_with( $request_uri, '/wp-admin' ) ||
			str_starts_with( $request_uri, '/wp-login.php' ) ||
			str_contains( $request_uri, 'rest_route=' )
		) {
			return;
		}

		$target_base = kg_headless_get_frontend_url();
		if ( '' === $target_base ) {
			wp_die( 'KG_FRONTEND_URL nincs beállítva.', 'Konfigurációs hiba', array( 'response' => 503 ) );
		}
		$target_url = kg_headless_append_payment_notices_to_redirect( $target_base . $request_uri );
		$target_url = esc_url_raw( $target_url );

		wp_redirect( $target_url, 302, 'KGoblin-Headless' );
		exit;
	},
	1
);

/**
 * Sikertelen vagy megszakított fizetési visszatéréskor a WooCommerce sessionben maradt
 * hibaállapotot zárt hibakódként (`cancelled` | `timeout` | `declined` | `failed`) és az esetleges
 * SimplePay `transactionId`-t query paraméterben továbbítja a Next.js storefront felé (ADR-0017).
 *
 * A `wp_redirect` filteren is fut, mert a `?wc-api=...` gateway return handlerek a `parse_request`
 * fázisban `wp_safe_redirect` + `exit`-tel kilépnek a `template_redirect` előtt; így még ugyanabban
 * a PHP kérésben (ahol a `$_GET['r']` és az in-memory `wc_get_notices('error')` él) átírja a belső
 * WP `/kosar` (`cancel_order=true`) vagy `/penztar` célokat a `KG_FRONTEND_URL/penztar` címre.
 *
 * @param string     $target_url Cél URL.
 * @param array|null $query_vars Opcionális bemeneti query tömb (alapértelmezetten `$_GET`).
 * @return string Kibővített / átírt cél URL.
 */
function kg_headless_append_payment_notices_to_redirect( string $target_url, ?array $query_vars = null ): string {
	if ( str_contains( $target_url, 'payment_error=' ) ) {
		return $target_url;
	}

	$get_vars       = is_array( $query_vars ) ? $query_vars : ( isset( $_GET ) && is_array( $_GET ) ? $_GET : array() );
	$error_code     = '';
	$transaction_id = '';

	// Ha maga a redirect cél vagy a kérés `cancel_order` jelzést hordoz (pl. Barion megszakítás -> cancel URL)
	$target_query_str = (string) ( wp_parse_url( $target_url, PHP_URL_QUERY ) ?? '' );
	$target_query     = array();
	if ( '' !== $target_query_str ) {
		parse_str( $target_query_str, $target_query );
	}
	if (
		( isset( $target_query['cancel_order'] ) && ( 'true' === $target_query['cancel_order'] || '1' === $target_query['cancel_order'] ) ) ||
		( isset( $get_vars['cancel_order'] ) && ( 'true' === $get_vars['cancel_order'] || '1' === $get_vars['cancel_order'] ) )
	) {
		$error_code = 'cancelled';
	}

	// 1. SimplePay v2.1 base64 `r` válaszparaméter ellenőrzése (`{"e":"FAIL"|"CANCEL"|"TIMEOUT","t":12345}`)
	if ( isset( $get_vars['r'] ) && is_string( $get_vars['r'] ) && '' !== $get_vars['r'] ) {
		// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode
		$decoded_r = base64_decode( (string) wp_unslash( $get_vars['r'] ), true );
		if ( is_string( $decoded_r ) && '' !== $decoded_r ) {
			$parsed_r = json_decode( $decoded_r, true );
			if ( is_array( $parsed_r ) ) {
				$sp_event = strtoupper( (string) ( $parsed_r['e'] ?? '' ) );
				if ( 'CANCEL' === $sp_event ) {
					$error_code = 'cancelled';
				} elseif ( 'TIMEOUT' === $sp_event ) {
					$error_code = 'timeout';
				} elseif ( 'FAIL' === $sp_event ) {
					$error_code = 'declined';
				}
				if ( isset( $parsed_r['t'] ) && is_scalar( $parsed_r['t'] ) ) {
					$candidate_tid = trim( (string) $parsed_r['t'] );
					if ( preg_match( '/^[A-Za-z0-9_-]{4,64}$/', $candidate_tid ) ) {
						$transaction_id = $candidate_tid;
					}
				}
			}
		}
	}

	// 2. WooCommerce error notice-ok vizsgálata és törlése a WP-sessionből
	if ( function_exists( 'wc_get_notices' ) ) {
		$error_notices = wc_get_notices( 'error' );
		if ( is_array( $error_notices ) && ! empty( $error_notices ) ) {
			$combined = '';
			foreach ( $error_notices as $entry ) {
				$raw       = is_array( $entry ) && isset( $entry['notice'] )
					? (string) $entry['notice']
					: ( is_string( $entry ) ? $entry : '' );
				$clean     = trim( preg_replace( '/\s+/', ' ', strip_tags( $raw ) ) ?? '' );
				$combined .= ' ' . $clean;
			}
			if ( function_exists( 'wc_clear_notices' ) ) {
				wc_clear_notices();
			}

			$lower = function_exists( 'mb_strtolower' )
				? mb_strtolower( $combined, 'UTF-8' )
				: strtolower( $combined );
			if ( '' === $error_code ) {
				if ( str_contains( $lower, 'timeout' ) || str_contains( $lower, 'időtúllép' ) || str_contains( $lower, 'lejárt' ) ) {
					$error_code = 'timeout';
				} elseif ( str_contains( $lower, 'cancel' ) || str_contains( $lower, 'megszakít' ) || str_contains( $lower, 'visszavon' ) ) {
					$error_code = 'cancelled';
				} elseif ( str_contains( $lower, 'declin' ) || str_contains( $lower, 'elutasít' ) || str_contains( $lower, 'sikertelen' ) ) {
					$error_code = 'declined';
				} elseif ( '' !== trim( $combined ) ) {
					$error_code = 'failed';
				}
			}

			if ( '' === $transaction_id && preg_match( '/\btransaction(?:_?id)?[:=\s#]+([A-Za-z0-9_-]{4,64})/i', $combined, $m ) ) {
				$transaction_id = $m[1];
			}
		}
	}

	if ( '' === $error_code ) {
		return $target_url;
	}

	// Ha a cél egy belső WP kosár/pénztár/cancel URL (nem wp-admin), irányítsuk egyenesen a Next.js `/penztar` oldalra.
	$frontend = kg_headless_get_frontend_url();
	if ( '' !== $frontend ) {
		$fe_host     = strtolower( (string) ( wp_parse_url( $frontend, PHP_URL_HOST ) ?? '' ) );
		$target_host = strtolower( (string) ( wp_parse_url( $target_url, PHP_URL_HOST ) ?? '' ) );
		$target_path = (string) ( wp_parse_url( $target_url, PHP_URL_PATH ) ?? '' );
		$is_wp_front = ( '' === $target_host || $target_host !== $fe_host )
			&& ! str_starts_with( $target_path, '/wp-admin' )
			&& ! str_starts_with( $target_path, '/wp-login.php' );

		if (
			$is_wp_front &&
			( str_starts_with( $target_path, '/kosar' ) ||
				str_starts_with( $target_path, '/penztar' ) ||
				isset( $target_query['cancel_order'] ) )
		) {
			$target_url = $frontend . '/penztar';
		} elseif ( '' !== $fe_host && $target_host === $fe_host && str_starts_with( $target_path, '/kosar' ) && isset( $target_query['cancel_order'] ) ) {
			$target_url = $frontend . '/penztar';
		}
	}

	$params = array(
		'payment_error' => $error_code,
	);
	if ( '' !== $transaction_id ) {
		$params['transactionId'] = $transaction_id;
	}

	$sep = str_contains( $target_url, '?' ) ? '&' : '?';
	return $target_url . $sep . http_build_query( $params );
}

function kg_headless_is_wc_api_request(): bool {
	if ( isset( $_GET['wc-api'] ) && is_string( $_GET['wc-api'] ) && '' !== $_GET['wc-api'] ) {
		return true;
	}
	if ( function_exists( 'get_query_var' ) && '' !== (string) get_query_var( 'wc-api' ) ) {
		return true;
	}
	$request_uri = isset( $_SERVER['REQUEST_URI'] ) && is_string( $_SERVER['REQUEST_URI'] )
		? (string) ( wp_parse_url( $_SERVER['REQUEST_URI'], PHP_URL_PATH ) ?? '' )
		: '';
	return 1 === preg_match( '#^/(?:[^/]+/)?wc-api(?:/|$)#', $request_uri );
}

add_filter(
	'wp_redirect',
	static function ( string $location ): string {
		if ( is_admin() || '' === $location ) {
			return $location;
		}
		$frontend = kg_headless_get_frontend_url();
		if ( '' === $frontend ) {
			return $location;
		}
		$fe_host   = strtolower( (string) ( wp_parse_url( $frontend, PHP_URL_HOST ) ?? '' ) );
		$loc_host  = strtolower( (string) ( wp_parse_url( $location, PHP_URL_HOST ) ?? '' ) );
		$wp_host   = function_exists( 'home_url' )
			? strtolower( (string) ( wp_parse_url( home_url(), PHP_URL_HOST ) ?? '' ) )
			: '';
		$is_internal_target = '' === $loc_host
			|| $loc_host === $fe_host
			|| ( '' !== $wp_host && $loc_host === $wp_host );
		if ( ! $is_internal_target ) {
			return $location;
		}
		$is_wc_api = kg_headless_is_wc_api_request();
		if ( ! $is_wc_api && $loc_host !== $fe_host ) {
			return $location;
		}
		return kg_headless_append_payment_notices_to_redirect( $location );
	},
	10,
	1
);

/**
 * Store API kosárürítés kifizetett rendelés után (ADR-0017, KG-13):
 * A WooCommerce natív `wc_clear_cart_after_payment()` csak a klasszikus `template_redirect` hookon fut,
 * a Store API `GET /wc/store/v1/cart` végponton nem. Ha az `order_awaiting_payment` vagy a Store API
 * `store_api_draft_order` rendelése már fizetett/feldolgozás alatti státuszba lépett és a `cart_hash`
 * megegyezik (tehát a vásárló nem rakott össze azóta új kosarat), kiürítjük a kosarat.
 *
 * @param mixed $cart Opcionális `WC_Cart` példány.
 */
function kg_headless_maybe_clear_paid_cart_in_store_api( mixed $cart = null ): void {
	if ( ! ( defined( 'REST_REQUEST' ) && REST_REQUEST ) ) {
		return;
	}
	if ( ! function_exists( 'WC' ) || ! WC()->session || ! function_exists( 'wc_get_order' ) ) {
		return;
	}
	$active_cart = ( is_object( $cart ) && method_exists( $cart, 'is_empty' ) ) ? $cart : WC()->cart;
	if ( ! is_object( $active_cart ) || ! method_exists( $active_cart, 'is_empty' ) || $active_cart->is_empty() ) {
		return;
	}
	$session_keys    = array( 'order_awaiting_payment', 'store_api_draft_order' );
	$unpaid_statuses = array( 'pending', 'failed', 'cancelled', 'checkout-draft' );

	foreach ( $session_keys as $session_key ) {
		$order_id = (int) WC()->session->get( $session_key );
		if ( $order_id <= 0 ) {
			continue;
		}
		$order = wc_get_order( $order_id );
		if ( ! is_object( $order ) || ! method_exists( $order, 'get_status' ) ) {
			WC()->session->set( $session_key, null );
			continue;
		}
		if ( in_array( (string) $order->get_status(), $unpaid_statuses, true ) ) {
			continue;
		}
		if (
			method_exists( $order, 'has_cart_hash' ) &&
			method_exists( $active_cart, 'get_cart_hash' ) &&
			$order->has_cart_hash( (string) $active_cart->get_cart_hash() )
		) {
			$active_cart->empty_cart();
		}
		WC()->session->set( $session_key, null );
	}
}

add_action( 'woocommerce_cart_loaded_from_session', 'kg_headless_maybe_clear_paid_cart_in_store_api', 20, 1 );

/**
 * 4. Rendelés-visszaigazoló és jelszó-visszaállító URL-ek átírása a Next.js storefront domainjére,
 *    valamint a storefront host engedélyezése a `wp_safe_redirect` számára (Stripe/SimplePay visszatérés).
 */
add_filter(
	'allowed_redirect_hosts',
	static function ( mixed $hosts ): array {
		$list     = is_array( $hosts ) ? $hosts : array();
		$frontend = kg_headless_get_frontend_url();
		if ( '' === $frontend ) {
			return $list;
		}
		$host = wp_parse_url( $frontend, PHP_URL_HOST );
		if ( is_string( $host ) && '' !== $host ) {
			$normalized = strtolower( $host );
			if ( ! in_array( $normalized, array_map( 'strtolower', $list ), true ) ) {
				$list[] = $normalized;
			}
		}
		return $list;
	}
);
add_filter(
	'woocommerce_get_checkout_order_received_url',
	function ( string $url, \WC_Order $order ): string {
		$frontend = kg_headless_get_frontend_url();
		if ( '' === $frontend ) {
			return $url;
		}
		return sprintf(
			'%s/rendeles-visszaigazolas/%d?key=%s',
			$frontend,
			$order->get_id(),
			rawurlencode( $order->get_order_key() )
		);
	},
	10,
	2
);

add_filter(
	'lostpassword_url',
	function ( string $lostpassword_url ): string {
		$frontend = kg_headless_get_frontend_url();
		if ( is_admin() || '' === $frontend ) {
			return $lostpassword_url;
		}
		return $frontend . '/elfelejtett-jelszo';
	},
	10,
	1
);

/**
 * 5. Lokális Docker fejlesztői környezetben (opt-in) a localhost / host.docker.internal webhook
 *    célcímek és dev portok engedélyezése a `wp_safe_remote_post` hívásokhoz. Élesben soha nincs bekapcsolva.
 */
function kg_headless_allows_local_webhooks(): bool {
	// A WP SSRF-védelmét csak lokális WP-környezetben lazítjuk, egy ottmaradt opció máshol hatástalan.
	if ( 'local' !== wp_get_environment_type() ) {
		return false;
	}
	return '1' === getenv( 'KG_ALLOW_LOCAL_WEBHOOKS' )
		|| 'yes' === get_option( 'kg_headless_allow_local_webhooks' );
}

function kg_headless_is_local_webhook_host( string $host ): bool {
	return in_array(
		strtolower( trim( $host ) ),
		array( 'host.docker.internal', 'localhost', '127.0.0.1' ),
		true
	);
}

add_filter(
	'http_request_host_is_external',
	static function ( mixed $external, mixed $host = '' ): bool {
		if ( ! kg_headless_allows_local_webhooks() || ! is_string( $host ) ) {
			return (bool) $external;
		}
		if ( kg_headless_is_local_webhook_host( $host ) ) {
			return true;
		}
		return (bool) $external;
	},
	10,
	2
);

add_filter(
	'http_allowed_safe_ports',
	static function ( mixed $ports, mixed $host = '' ): mixed {
		if ( ! is_array( $ports ) || ! kg_headless_allows_local_webhooks() ) {
			return $ports;
		}
		if ( ! is_string( $host ) || ! kg_headless_is_local_webhook_host( $host ) ) {
			return $ports;
		}
		$dev_ports = array( 3000, 3001 );
		$fe_port   = wp_parse_url( kg_headless_get_frontend_url(), PHP_URL_PORT );
		if ( is_int( $fe_port ) && $fe_port > 0 ) {
			$dev_ports[] = $fe_port;
		}
		foreach ( $dev_ports as $port ) {
			if ( ! in_array( $port, $ports, true ) ) {
				$ports[] = $port;
			}
		}
		return $ports;
	},
	10,
	2
);

add_filter(
	'woocommerce_webhook_deliver_async',
	static function ( mixed $async, mixed $webhook = null ): bool {
		if ( ! kg_headless_allows_local_webhooks() ) {
			return (bool) $async;
		}
		if ( $webhook instanceof \WC_Webhook ) {
			$host = wp_parse_url( $webhook->get_delivery_url(), PHP_URL_HOST );
			if ( is_string( $host ) && kg_headless_is_local_webhook_host( $host ) ) {
				return false;
			}
		}
		return (bool) $async;
	},
	10,
	2
);

