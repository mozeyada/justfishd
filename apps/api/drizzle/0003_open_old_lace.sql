CREATE TYPE "public"."listing_status" AS ENUM('draft', 'published', 'closed', 'cancelled');--> statement-breakpoint
CREATE TABLE "listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"vessel_id" uuid NOT NULL,
	"species_id" uuid NOT NULL,
	"pickup_point_id" uuid NOT NULL,
	"status" "listing_status" DEFAULT 'draft' NOT NULL,
	"total_grams" integer NOT NULL,
	"available_grams" integer NOT NULL,
	"min_grams" integer NOT NULL,
	"price_per_kg_cents" bigint NOT NULL,
	"caught_at" timestamp with time zone NOT NULL,
	"method" "seller_primary_method" NOT NULL,
	"port" text,
	"area" text NOT NULL,
	"size_note" text,
	"photo_key" text NOT NULL,
	"pickup_window_start" timestamp with time zone NOT NULL,
	"pickup_window_end" timestamp with time zone NOT NULL,
	"display_seller_name" text NOT NULL,
	"display_boat_name" text,
	"display_species_name" text NOT NULL,
	"display_pickup_point_name" text NOT NULL,
	"display_pickup_point_address" text NOT NULL,
	"is_share" boolean DEFAULT false NOT NULL,
	"delivery_zone_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "listings_total_grams_bounds" CHECK ("listings"."total_grams" >= 100 AND "listings"."total_grams" % 100 = 0),
	CONSTRAINT "listings_available_grams_bounds" CHECK ("listings"."available_grams" >= 0 AND "listings"."available_grams" <= "listings"."total_grams"),
	CONSTRAINT "listings_min_grams_bounds" CHECK ("listings"."min_grams" >= 100 AND "listings"."min_grams" % 100 = 0 AND "listings"."min_grams" <= "listings"."total_grams"),
	CONSTRAINT "listings_price_bounds" CHECK ("listings"."price_per_kg_cents" > 0),
	CONSTRAINT "listings_size_note_bounds" CHECK ("listings"."size_note" IS NULL OR char_length("listings"."size_note") <= 60),
	CONSTRAINT "listings_area_bounds" CHECK (char_length("listings"."area") BETWEEN 1 AND 120),
	CONSTRAINT "listings_port_bounds" CHECK ("listings"."port" IS NULL OR char_length("listings"."port") BETWEEN 1 AND 120),
	CONSTRAINT "listings_photo_key_bounds" CHECK (char_length("listings"."photo_key") BETWEEN 1 AND 200),
	CONSTRAINT "listings_pickup_window_bounds" CHECK ("listings"."pickup_window_end" > "listings"."pickup_window_start"),
	CONSTRAINT "listings_species_or_share" CHECK ("listings"."species_id" IS NOT NULL OR "listings"."is_share")
);
--> statement-breakpoint
CREATE TABLE "species" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"active" boolean NOT NULL,
	"handling_note" text,
	"cooking_tip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "species_name_bounds" CHECK (char_length("species"."name") BETWEEN 1 AND 120),
	CONSTRAINT "species_handling_note_bounds" CHECK ("species"."handling_note" IS NULL OR char_length("species"."handling_note") <= 280),
	CONSTRAINT "species_cooking_tip_bounds" CHECK ("species"."cooking_tip" IS NULL OR char_length("species"."cooking_tip") <= 280)
);
--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_seller_account_id_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "public"."seller_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_vessel_id_vessels_id_fk" FOREIGN KEY ("vessel_id") REFERENCES "public"."vessels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_species_id_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."species"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_pickup_point_id_pickup_points_id_fk" FOREIGN KEY ("pickup_point_id") REFERENCES "public"."pickup_points"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "listings_seller_account_id_idx" ON "listings" USING btree ("seller_account_id");--> statement-breakpoint
CREATE INDEX "listings_public_feed_idx" ON "listings" USING btree ("status","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "species_name_unique" ON "species" USING btree ("name");