CREATE SCHEMA IF NOT EXISTS shop;
CREATE TABLE IF NOT EXISTS shop.users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email varchar(254) NOT NULL UNIQUE,
 password_hash varchar(60) NOT NULL, full_name varchar(200) NOT NULL, phone varchar(13) NOT NULL,
 role varchar(10) NOT NULL CHECK(role IN ('CLIENT','FLORIST','ADMIN')), is_verified integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS shop.email_verifications (
 user_id uuid PRIMARY KEY REFERENCES shop.users(id), code_hash varchar(64) NOT NULL,
 expires_at timestamptz(3) NOT NULL, attempts int NOT NULL DEFAULT 0, is_used integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS shop.refresh_tokens (
 token_hash varchar(64) PRIMARY KEY, user_id uuid NOT NULL REFERENCES shop.users(id), expires_at timestamptz(3) NOT NULL
);
CREATE TABLE IF NOT EXISTS shop.flowers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(150) NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS shop.products (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(150) NOT NULL UNIQUE,
 description varchar(1000) NOT NULL, assembly_cents int NOT NULL CHECK(assembly_cents>=0), is_active integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS shop.flower_batches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), flower_id uuid NOT NULL REFERENCES shop.flowers(id),
 unit_cents int NOT NULL CHECK(unit_cents>0), qty_available int NOT NULL CHECK(qty_available>=0),
 qty_reserved int NOT NULL DEFAULT 0 CHECK(qty_reserved>=0), expires_at timestamptz(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS batches_fefo ON shop.flower_batches(flower_id,expires_at,id);
CREATE TABLE IF NOT EXISTS shop.product_compositions (
 product_id uuid NOT NULL REFERENCES shop.products(id), flower_id uuid NOT NULL REFERENCES shop.flowers(id),
 stem_count int NOT NULL CHECK(stem_count>0), PRIMARY KEY(product_id,flower_id)
);
CREATE TABLE IF NOT EXISTS shop.promo_codes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(32) NOT NULL UNIQUE,
 discount_pct int NOT NULL CHECK(discount_pct BETWEEN 1 AND 100), valid_until timestamptz(3) NOT NULL,
 max_uses int NOT NULL CHECK(max_uses>0), used_count int NOT NULL DEFAULT 0,
 CONSTRAINT CK_promo_codes_usage CHECK (used_count >= 0 AND used_count <= max_uses)
);
CREATE TABLE IF NOT EXISTS shop.orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES shop.users(id),
 promo_id uuid REFERENCES shop.promo_codes(id),
 status varchar(16) NOT NULL DEFAULT 'NEW' CHECK(status IN ('NEW','PAID','IN_ASSEMBLY','READY','DELIVERED')),
 delivery_type varchar(8) NOT NULL CHECK(delivery_type IN ('PICKUP','COURIER')), address varchar(300),
 total_cents bigint NOT NULL CHECK(total_cents>=0), florist_comment varchar(500),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK((delivery_type='COURIER' AND address IS NOT NULL) OR (delivery_type='PICKUP' AND address IS NULL))
);
CREATE TABLE IF NOT EXISTS shop.order_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES shop.orders(id),
 product_id uuid NOT NULL REFERENCES shop.products(id),qty int NOT NULL CHECK(qty>0),
 line_cents bigint NOT NULL CHECK(line_cents>=0),greeting_card varchar(300)
);
CREATE TABLE IF NOT EXISTS shop.order_allocations (
 item_id uuid NOT NULL REFERENCES shop.order_items(id), batch_id uuid NOT NULL REFERENCES shop.flower_batches(id),
 stems int NOT NULL CHECK(stems>0), discounted_unit_cents int NOT NULL CHECK(discounted_unit_cents>=0), PRIMARY KEY(item_id,batch_id)
);
