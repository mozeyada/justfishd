CREATE TYPE "public"."delivery_method" AS ENUM('pickup');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('payment_pending', 'expired', 'paid', 'ready', 'collected', 'transfer_pending', 'transferred', 'cancelled', 'refunded');--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"buyer_user_id" uuid NOT NULL,
	"listing_id" uuid NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"status" "order_status" DEFAULT 'payment_pending' NOT NULL,
	"grams" integer NOT NULL,
	"item_total_cents" bigint NOT NULL,
	"commission_cents" bigint NOT NULL,
	"total_cents" bigint NOT NULL,
	"delivery_method" "delivery_method" DEFAULT 'pickup' NOT NULL,
	"delivery_fee_cents" bigint DEFAULT 0 NOT NULL,
	"delivery_address" jsonb,
	"reservation_expires_at" timestamp with time zone NOT NULL,
	"cancel_cutoff_hours" integer NOT NULL,
	"cancel_penalty_cents" bigint NOT NULL,
	"cancel_reason" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"no_show_at" timestamp with time zone,
	"no_show_reason" text,
	"handover_accepted_at" timestamp with time zone,
	"collected_at" timestamp with time zone,
	"collected_by" text,
	"issue_window_end" timestamp with time zone,
	"on_hold" boolean DEFAULT false NOT NULL,
	"hold_reason" text,
	"refunded_cents" bigint,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_grams_bounds" CHECK ("orders"."grams" >= 100 AND "orders"."grams" % 100 = 0),
	CONSTRAINT "orders_item_total_bounds" CHECK ("orders"."item_total_cents" >= 0),
	CONSTRAINT "orders_commission_bounds" CHECK ("orders"."commission_cents" >= 0 AND "orders"."commission_cents" <= "orders"."item_total_cents"),
	CONSTRAINT "orders_total_bounds" CHECK ("orders"."total_cents" = "orders"."item_total_cents" + "orders"."delivery_fee_cents"),
	CONSTRAINT "orders_delivery_fee_bounds" CHECK ("orders"."delivery_fee_cents" >= 0),
	CONSTRAINT "orders_cancel_cutoff_bounds" CHECK ("orders"."cancel_cutoff_hours" >= 0 AND "orders"."cancel_cutoff_hours" <= 72),
	CONSTRAINT "orders_cancel_penalty_bounds" CHECK ("orders"."cancel_penalty_cents" >= 0 AND "orders"."cancel_penalty_cents" <= 5000)
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"commission_bps" integer NOT NULL,
	"buyer_fee_cents" bigint DEFAULT 0 NOT NULL,
	"reservation_minutes" integer NOT NULL,
	"kill_switch" boolean DEFAULT false NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_settings_commission_bounds" CHECK ("platform_settings"."commission_bps" >= 0 AND "platform_settings"."commission_bps" <= 10000),
	CONSTRAINT "platform_settings_reservation_minutes_bounds" CHECK ("platform_settings"."reservation_minutes" >= 1 AND "platform_settings"."reservation_minutes" <= 60),
	CONSTRAINT "platform_settings_buyer_fee_bounds" CHECK ("platform_settings"."buyer_fee_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_user_id_users_id_fk" FOREIGN KEY ("buyer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_seller_account_id_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "public"."seller_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_buyer_idempotency_key_idx" ON "orders" USING btree ("buyer_user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "orders_buyer_user_id_idx" ON "orders" USING btree ("buyer_user_id");--> statement-breakpoint
CREATE INDEX "orders_seller_account_id_idx" ON "orders" USING btree ("seller_account_id");--> statement-breakpoint
CREATE INDEX "orders_status_expiry_idx" ON "orders" USING btree ("status","reservation_expires_at");--> statement-breakpoint
-- Pilot platform settings (§5.1): 1000 bps commission, A$0 buyer fee,
-- 10-minute reservations, no kill switch. Founder edits arrive with the
-- admin settings routes in Stage C.
INSERT INTO "platform_settings" ("commission_bps", "buyer_fee_cents", "reservation_minutes", "kill_switch")
VALUES (1000, 0, 10, false);