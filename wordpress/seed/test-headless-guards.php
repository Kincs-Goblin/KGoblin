<?php
/**
 * WordPress nélküli unit-tesztek a kg-headless plugin fail-closed őreihez:
 * frontend URL feloldása (nincs csendes `localhost` fallback) és a lokális webhook-lazítás
 * környezeti kapuja (SSRF-védelem csak `local` WP-környezetben lazul).
 *
 * Futtatás (ugyanaz, mint a CI `PHP (kg-headless)` jobja):
 *   docker run --rm -v "$PWD:/repo" -w /repo php:8.2-cli php wordpress/seed/test-headless-guards.php
 *
 * @package KG_Headless
 */

declare(strict_types=1);

define( 'ABSPATH', __DIR__ . '/' );

// Minimális WP-stubok: a plugin betöltéskor csak hookokat regisztrál.
$kg_test_options  = array();
$kg_test_env_type = 'production';
$kg_test_notices  = array();

function plugin_dir_path( string $file ): string {
	return dirname( $file ) . '/';
}
$kg_test_hooks = array();
function add_action( string $hook, callable $callback, mixed ...$rest ): void {
	$GLOBALS['kg_test_hooks'][ $hook ][] = $callback;
}
function add_filter( string $hook, callable $callback, mixed ...$rest ): void {
	$GLOBALS['kg_test_hooks'][ $hook ][] = $callback;
}
function is_admin(): bool {
	return false;
}
/** Az első regisztrált callback egy hookra (a plugin mindegyikre egyet regisztrál). */
function kg_test_hook( string $hook ): callable {
	return $GLOBALS['kg_test_hooks'][ $hook ][0];
}
function get_option( string $name, mixed $default = false ): mixed {
	global $kg_test_options;
	return $kg_test_options[ $name ] ?? $default;
}
function untrailingslashit( string $value ): string {
	return rtrim( $value, '/\\' );
}
function wp_get_environment_type(): string {
	global $kg_test_env_type;
	return $kg_test_env_type;
}
function wp_parse_url( string $url, int $component = -1 ): mixed {
	return parse_url( $url, $component );
}
function wp_unslash( mixed $value ): mixed {
	return is_string( $value ) ? stripslashes( $value ) : $value;
}
function wc_get_notices( string $notice_type = '' ): array {
	global $kg_test_notices;
	if ( '' === $notice_type ) {
		return $kg_test_notices;
	}
	return $kg_test_notices[ $notice_type ] ?? array();
}
function wc_clear_notices(): void {
	global $kg_test_notices;
	$kg_test_notices = array();
}
function home_url( string $path = '' ): string {
	return 'https://wp.example.com' . $path;
}
function sanitize_text_field( string $str ): string {
	return trim( strip_tags( $str ) );
}
function __( string $text, string $domain = 'default' ): string {
	return $text;
}
class WP_REST_Request {
	public function __construct(
		private string $method = 'POST',
		private string $route = '/wc/store/v1/checkout',
		private array $params = array(),
	) {}
	public function get_method(): string {
		return $this->method;
	}
	public function get_route(): string {
		return $this->route;
	}
	public function get_param( string $key ): mixed {
		return $this->params[ $key ] ?? null;
	}
}

class WC_Shipping_Rate {
	public function __construct( private string $method_id ) {}

	public function get_method_id(): string {
		return $this->method_id;
	}
}

// A `woocommerce_get_checkout_order_received_url` filter típusa miatt kell egy minimális rendelés-stub.
class WC_Order {
	private array $meta = array();
	public function __construct( array $initial_meta = array() ) {
		$this->meta = $initial_meta;
	}
	public function get_id(): int {
		return 42;
	}
	public function get_order_key(): string {
		return 'wc_order_abc';
	}
	public function get_meta( string $key, bool $single = true ): mixed {
		return $this->meta[ $key ] ?? '';
	}
	public function update_meta_data( string $key, mixed $value ): void {
		$this->meta[ $key ] = $value;
	}
}

// A „nincs beállítva” log ne szemetelje a kimenetet.
ini_set( 'error_log', sys_get_temp_dir() . '/kg-headless-guards-test.log' );

// Repóból (CI, `docker run php:8.2-cli`) a `wordpress/plugins`, a wpcli-konténerben a wp-content alatti példány.
$plugin_file = file_exists( __DIR__ . '/../plugins/kg-headless/kg-headless.php' )
	? __DIR__ . '/../plugins/kg-headless/kg-headless.php'
	: '/var/www/html/wp-content/plugins/kg-headless/kg-headless.php';
require_once $plugin_file;

$failures = 0;

function assert_same( mixed $expected, mixed $actual, string $label ): void {
	global $failures;
	if ( $expected !== $actual ) {
		echo "[FAIL] {$label} -> Várt: " . var_export( $expected, true ) . ', Kapott: ' . var_export( $actual, true ) . "\n";
		$failures++;
	} else {
		echo "[PASS] {$label}\n";
	}
}

function reset_state(): void {
	global $kg_test_options, $kg_test_env_type, $kg_test_notices;
	$kg_test_options  = array();
	$kg_test_env_type = 'production';
	$kg_test_notices  = array();
	putenv( 'KG_FRONTEND_URL' );
	putenv( 'KG_ALLOW_LOCAL_WEBHOOKS' );
}

echo "=== 1. Frontend URL feloldása ===\n";
reset_state();
putenv( 'KG_FRONTEND_URL= https://shop.example.com/ ' );
assert_same( 'https://shop.example.com', kg_headless_get_frontend_url(), 'Env-érték, trimelve, perjel nélkül' );

reset_state();
$kg_test_options['kg_headless_frontend_url'] = 'https://opt.example.com/';
assert_same( 'https://opt.example.com', kg_headless_get_frontend_url(), 'Opció, ha nincs env' );

reset_state();
assert_same( '', kg_headless_get_frontend_url(), 'Konfiguráció nélkül üres, nincs localhost fallback' );

echo "\n=== 2. Woo-linkek: frontend URL nélkül a WordPress saját URL-je marad ===\n";
$order_url = kg_test_hook( 'woocommerce_get_checkout_order_received_url' );
$lost_url  = kg_test_hook( 'lostpassword_url' );

reset_state();
assert_same( 'https://wp.example/rendeles', $order_url( 'https://wp.example/rendeles', new WC_Order() ), 'Rendelés-visszaigazolás: nincs localhost' );
assert_same( 'https://wp.example/lost', $lost_url( 'https://wp.example/lost' ), 'Jelszó-visszaállítás: nincs localhost' );

reset_state();
putenv( 'KG_FRONTEND_URL=https://shop.example.com' );
assert_same( 'https://shop.example.com/rendeles-visszaigazolas/42?key=wc_order_abc', $order_url( 'x', new WC_Order() ), 'Rendelés-visszaigazolás a storefrontra' );
assert_same( 'https://shop.example.com/elfelejtett-jelszo', $lost_url( 'x' ), 'Jelszó-visszaállítás a storefrontra' );

echo "\n=== 3. Lokális webhook-lazítás környezeti kapuja ===\n";
reset_state();
$kg_test_options['kg_headless_allow_local_webhooks'] = 'yes';
assert_same( false, kg_headless_allows_local_webhooks(), 'production + ottmaradt opció: nincs lazítás' );

reset_state();
$kg_test_env_type = 'staging';
putenv( 'KG_ALLOW_LOCAL_WEBHOOKS=1' );
assert_same( false, kg_headless_allows_local_webhooks(), 'staging + env: nincs lazítás' );

reset_state();
$kg_test_env_type                                    = 'local';
$kg_test_options['kg_headless_allow_local_webhooks'] = 'yes';
assert_same( true, kg_headless_allows_local_webhooks(), 'local + opció: lazítás' );

reset_state();
$kg_test_env_type = 'local';
assert_same( false, kg_headless_allows_local_webhooks(), 'local, opt-in nélkül: nincs lazítás' );

reset_state();
assert_same( true, kg_headless_is_local_webhook_host( ' Host.Docker.Internal ' ), 'host.docker.internal lokális host' );
assert_same( false, kg_headless_is_local_webhook_host( 'example.com' ), 'Külső host nem lokális' );

echo "\n=== 4. allowed_redirect_hosts és fizetési hiba-notice továbbítás (ADR-0017) ===\n";
$allowed_hosts_filter = kg_test_hook( 'allowed_redirect_hosts' );

reset_state();
assert_same( array( 'example.com' ), $allowed_hosts_filter( array( 'example.com' ) ), 'Konfig nélkül a lista változatlan' );

reset_state();
putenv( 'KG_FRONTEND_URL=https://Shop.Example.com:3000/' );
assert_same( array( 'example.com', 'shop.example.com' ), $allowed_hosts_filter( array( 'example.com' ) ), 'Storefront host hozzáadva kisbetűsen' );
assert_same( array( 'shop.example.com' ), $allowed_hosts_filter( array( 'shop.example.com' ) ), 'Nem duplikálja a már meglévő hostot' );

reset_state();
assert_same( 'https://shop.example.com/penztar', kg_headless_append_payment_notices_to_redirect( 'https://shop.example.com/penztar' ), 'Notice nélkül a redirect URL változatlan' );

reset_state();
$kg_test_notices['error'] = array(
	array( 'notice' => '<strong>Hiba:</strong> Sikertelen fizetés (transactionId: sp_tx_98765).' ),
);
$redirected = kg_headless_append_payment_notices_to_redirect( 'https://shop.example.com/penztar', array() );
assert_same( 'https://shop.example.com/penztar?payment_error=declined&transactionId=sp_tx_98765', $redirected, 'Zárt hibakód + SimplePay transactionId, nyers szöveg nélkül' );
assert_same( array(), $kg_test_notices, 'Notice-ok törölve a továbbítás után' );

reset_state();
// SimplePay v2.1 base64 `r` paraméter (`{"e":"CANCEL","t":554433}`)
$sp_r_b64   = base64_encode( '{"e":"CANCEL","t":554433}' );
$sp_url     = kg_headless_append_payment_notices_to_redirect( 'https://shop.example.com/penztar', array( 'r' => $sp_r_b64 ) );
assert_same( 'https://shop.example.com/penztar?payment_error=cancelled&transactionId=554433', $sp_url, 'SimplePay base64 r paraméterből cancelled + transactionId' );

reset_state();
// Belső WP cancel URL (`?wc-api=...` fázisban `wp_redirect`-en át) -> Next.js `/penztar?payment_error=cancelled`
putenv( 'KG_FRONTEND_URL=https://shop.example.com' );
$_GET = array( 'wc-api' => 'wc_gateway_barion_return_from_payment' );
$wp_redirect_filter = kg_test_hook( 'wp_redirect' );
assert_same(
	'https://shop.example.com/penztar?payment_error=cancelled',
	$wp_redirect_filter( 'https://wp.example.com/kosar/?cancel_order=true&order=wc_order_abc&order_id=42' ),
	'wp_redirect átírja a belső WP cancel_order URL-t a Next.js /penztar oldalra'
);
$_GET = array();

reset_state();
// Pretty permalink `/wc-api/...` útvonalon érkező SimplePay return + `r` paraméter
putenv( 'KG_FRONTEND_URL=https://shop.example.com' );
$_SERVER['REQUEST_URI'] = '/wc-api/wc_simplepay_return/?r=' . rawurlencode( $sp_r_b64 );
$_GET                   = array( 'r' => $sp_r_b64 );
assert_same(
	'https://shop.example.com/penztar?payment_error=cancelled&transactionId=554433',
	$wp_redirect_filter( 'https://wp.example.com/penztar/' ),
	'wp_redirect pretty /wc-api/ REQUEST_URI mellett is átírja és átviszi a SimplePay paramétert'
);
unset( $_SERVER['REQUEST_URI'] );
$_GET = array();

reset_state();
// Nagybetűs magyar ékezetes notice szöveg (`ELUTASÍTVA` / `IDŐTÚLLÉPÉS`)
$kg_test_notices['error'] = array( array( 'notice' => 'A tranzakció IDŐTÚLLÉPÉS miatt megszakadt.' ) );
assert_same(
	'https://shop.example.com/penztar?payment_error=timeout',
	kg_headless_append_payment_notices_to_redirect( 'https://shop.example.com/penztar', array() ),
	'UTF-8 nagybetűs ékezetes szöveg (IDŐTÚLLÉPÉS) helyesen felismerve'
);

echo "\n=== 5. Store API kosárürítés kifizetett order_awaiting_payment után (M1) ===\n";
if ( ! defined( 'REST_REQUEST' ) ) {
	define( 'REST_REQUEST', true );
}
$kg_mock_session_data = array();
$kg_mock_orders       = array();

class KG_Test_Session {
	public function get( string $key ): mixed {
		global $kg_mock_session_data;
		return $kg_mock_session_data[ $key ] ?? null;
	}
	public function set( string $key, mixed $val ): void {
		global $kg_mock_session_data;
		$kg_mock_session_data[ $key ] = $val;
	}
}
class KG_Test_Cart {
	public bool $emptied = false;
	public string $hash  = 'hash_abc';
	public function is_empty(): bool {
		return $this->emptied;
	}
	public function get_cart_hash(): string {
		return $this->hash;
	}
	public function empty_cart(): void {
		$this->emptied = true;
	}
}
class KG_Test_Await_Order {
	public function __construct( private string $status, private string $hash ) {}
	public function get_status(): string {
		return $this->status;
	}
	public function has_cart_hash( string $h ): bool {
		return $this->hash === $h;
	}
}
function WC(): object {
	static $wc = null;
	if ( null === $wc ) {
		$wc = (object) array(
			'session' => new KG_Test_Session(),
			'cart'    => null,
		);
	}
	return $wc;
}
function wc_get_order( int $id ): mixed {
	global $kg_mock_orders;
	return $kg_mock_orders[ $id ] ?? false;
}

// 5a. Pending rendelésnél a kosár NEM ürül
$kg_mock_session_data['order_awaiting_payment'] = 77;
$kg_mock_orders[77]                             = new KG_Test_Await_Order( 'pending', 'hash_abc' );
$cart_pending                                   = new KG_Test_Cart();
kg_headless_maybe_clear_paid_cart_in_store_api( $cart_pending );
assert_same( false, $cart_pending->emptied, 'Pending rendelésnél a kosár megmarad' );

// 5b. Eltérő cart_hash (új kosár) esetén a kosár NEM ürül, de a régi order_awaiting_payment törlődik
$kg_mock_session_data['order_awaiting_payment'] = 78;
$kg_mock_orders[78]                             = new KG_Test_Await_Order( 'processing', 'old_hash' );
$cart_newer                                     = new KG_Test_Cart();
kg_headless_maybe_clear_paid_cart_in_store_api( $cart_newer );
assert_same( false, $cart_newer->emptied, 'Új kosár (eltérő cart_hash) nem törlődik' );
assert_same( null, $kg_mock_session_data['order_awaiting_payment'], 'order_awaiting_payment törölve eltérő hash mellett is' );

// 5c. Kifizetett (processing) rendelésnél egyező cart_hash mellett a kosár kiürül
$kg_mock_session_data['order_awaiting_payment'] = 79;
$kg_mock_orders[79]                             = new KG_Test_Await_Order( 'processing', 'hash_abc' );
$cart_paid                                      = new KG_Test_Cart();
kg_headless_maybe_clear_paid_cart_in_store_api( $cart_paid );
assert_same( true, $cart_paid->emptied, 'Processing rendelésnél egyező cart_hash mellett a kosár kiürül' );
assert_same( null, $kg_mock_session_data['order_awaiting_payment'], 'order_awaiting_payment törölve kosárürítés után' );

// 5d. Store API draft order (`store_api_draft_order`) kifizetése után is ürül a kosár
$kg_mock_session_data['store_api_draft_order'] = 80;
$kg_mock_orders[80]                            = new KG_Test_Await_Order( 'processing', 'hash_abc' );
$cart_draft_paid                               = new KG_Test_Cart();
kg_headless_maybe_clear_paid_cart_in_store_api( $cart_draft_paid );
assert_same( true, $cart_draft_paid->emptied, 'store_api_draft_order kifizetése után egyező hashnél a kosár kiürül' );
assert_same( null, $kg_mock_session_data['store_api_draft_order'], 'store_api_draft_order törölve kosárürítés után' );

// 5e. `checkout-draft` státuszú `store_api_draft_order` megmarad (nem törli a draft kulcsot)
$kg_mock_session_data['store_api_draft_order'] = 81;
$kg_mock_orders[81]                            = new KG_Test_Await_Order( 'checkout-draft', 'hash_abc' );
$cart_draft_open                               = new KG_Test_Cart();
kg_headless_maybe_clear_paid_cart_in_store_api( $cart_draft_open );
assert_same( false, $cart_draft_open->emptied, 'checkout-draft rendelésnél a kosár megmarad' );
assert_same( 81, $kg_mock_session_data['store_api_draft_order'], 'checkout-draft session kulcs megmarad' );

echo "\n=== 6. is_wc_api (?wc-api=...) külső host és \$is_order_repay ágak ===\n";
reset_state();
putenv( 'KG_FRONTEND_URL=https://shop.example.com' );
$_GET = array( 'wc-api' => 'WC_Gateway_SimplePay', 'r' => $sp_r_b64 );
assert_same( true, kg_headless_is_wc_api_request(), '?wc-api=... query paraméter felismerve' );
assert_same(
	'https://secure.barion.com/Pay?Id=123',
	$wp_redirect_filter( 'https://secure.barion.com/Pay?Id=123' ),
	'wp_redirect külső fizetési hostot ?wc-api= mellett sem módosít'
);
assert_same(
	'https://shop.example.com/penztar?payment_error=cancelled&transactionId=554433',
	$wp_redirect_filter( 'https://wp.example.com/penztar/' ),
	'wp_redirect ?wc-api= mellett átírja a belső WP redirectet'
);
$_GET = array();

$fields_file = file_exists( __DIR__ . '/../plugins/kg-headless/includes/class-kg-checkout-fields.php' )
	? __DIR__ . '/../plugins/kg-headless/includes/class-kg-checkout-fields.php'
	: '/var/www/html/wp-content/plugins/kg-headless/includes/class-kg-checkout-fields.php';
require_once $fields_file;

// 6a. Új checkoutnál accept_terms nélkül hibát dob
$new_order_thrown = false;
try {
	\KG_Headless\Checkout_Fields::validate_and_save_store_api_checkout(
		new WC_Order(),
		new WP_REST_Request( 'POST', '/wc/store/v1/checkout', array() )
	);
} catch ( \Throwable $e ) {
	$new_order_thrown = true;
}
assert_same( true, $new_order_thrown, 'Új checkoutnál accept_terms nélkül hibát dob' );

// 6b. Repay (/wc/store/v1/checkout/42) már elfogadott nyilatkozattal accept_terms és company payload nélkül is átmegy
$repay_order = new WC_Order(
	array(
		'_hu_accepted_terms_privacy'      => 'yes',
		'_hu_accepted_payment_obligation' => 'yes',
		'_billing_is_company'             => 'yes',
		'_billing_company_name'           => 'Minta Kft.',
		'_billing_tax_number'             => '12345678-2-42',
	)
);
\KG_Headless\Checkout_Fields::validate_and_save_store_api_checkout(
	$repay_order,
	new WP_REST_Request( 'POST', '/wc/store/v1/checkout/42', array() )
);
assert_same( 'Minta Kft.', $repay_order->get_meta( '_billing_company_name', true ), 'Repay megőrzi a mentett cégnevet' );

echo "\n=== Szállítási módok ingyenes házhozszállításnál ===\n";
$init_plugin = kg_test_hook( 'plugins_loaded' );
$init_plugin();
$package_rates = $kg_test_hooks['woocommerce_package_rates'][0] ?? null;
assert_same( true, is_callable( $package_rates ), 'Szállítási díjak Woo-szűrője regisztrálva' );

if ( is_callable( $package_rates ) ) {
	$flat_rate     = new WC_Shipping_Rate( 'flat_rate' );
	$pickup_rate   = new WC_Shipping_Rate( 'local_pickup' );
	$free_rate     = new WC_Shipping_Rate( 'free_shipping' );
	$express_rate  = new WC_Shipping_Rate( 'express' );
	$without_free  = array(
		'flat_rate:1'    => $flat_rate,
		'local_pickup:2' => $pickup_rate,
		'express:4'      => $express_rate,
	);
	$free_shipping = array( 'free_shipping:3' => $free_rate );

	assert_same( array(), $package_rates( array() ), 'Üres csomaghoz nincs szállítási mód' );
	assert_same( $without_free, $package_rates( $without_free ), 'Ingyenes mód nélkül a kínálat változatlan' );
	assert_same(
		$free_shipping + array( 'local_pickup:2' => $pickup_rate, 'express:4' => $express_rate ),
		$package_rates( $without_free + $free_shipping ),
		'Az ingyenes mód az első, a fizetős futár eltűnik, az átvétel és az egyéb mód megmarad'
	);
}

if ( $failures > 0 ) {
	echo "\nÖSSZESÍTÉS: {$failures} teszt ELBUKOTT!\n";
	exit( 1 );
}

echo "\nÖSSZESÍTÉS: Minden kg-headless őr-teszt SIKERES (0 hiba)!\n";
