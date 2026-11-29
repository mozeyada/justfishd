CREATE TYPE "public"."pickup_point_status" AS ENUM('proposed', 'approved', 'inactive');--> statement-breakpoint
CREATE TABLE "pickup_points" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"address" text NOT NULL,
	"status" "pickup_point_status" DEFAULT 'proposed' NOT NULL,
	"proposed_by_seller_account_id" uuid NOT NULL,
	"permission_evidence" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pickup_points_name_bounds" CHECK (char_length("pickup_points"."name") BETWEEN 1 AND 120),
	CONSTRAINT "pickup_points_address_bounds" CHECK (char_length("pickup_points"."address") BETWEEN 1 AND 240),
	CONSTRAINT "pickup_points_permission_evidence_bounds" CHECK ("pickup_points"."permission_evidence" IS NULL OR char_length("pickup_points"."permission_evidence") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "seller_pickup_points" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"pickup_point_id" uuid NOT NULL,
	"permission_confirmed_at" timestamp with time zone NOT NULL,
	"confirmed_by" text NOT NULL,
	"evidence_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seller_pickup_points_evidence_note_bounds" CHECK ("seller_pickup_points"."evidence_note" IS NULL OR char_length("seller_pickup_points"."evidence_note") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "pickup_points" ADD CONSTRAINT "pickup_points_proposed_by_seller_account_id_seller_accounts_id_fk" FOREIGN KEY ("proposed_by_seller_account_id") REFERENCES "public"."seller_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_pickup_points" ADD CONSTRAINT "seller_pickup_points_seller_account_id_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "public"."seller_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_pickup_points" ADD CONSTRAINT "seller_pickup_points_pickup_point_id_pickup_points_id_fk" FOREIGN KEY ("pickup_point_id") REFERENCES "public"."pickup_points"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pickup_points_proposed_by_seller_account_id_idx" ON "pickup_points" USING btree ("proposed_by_seller_account_id");--> statement-breakpoint
CREATE INDEX "seller_pickup_points_seller_account_id_idx" ON "seller_pickup_points" USING btree ("seller_account_id");--> statement-breakpoint
CREATE INDEX "seller_pickup_points_pickup_point_id_idx" ON "seller_pickup_points" USING btree ("pickup_point_id");--> statement-breakpoint
CREATE UNIQUE INDEX "seller_pickup_points_seller_point_unique" ON "seller_pickup_points" USING btree ("seller_account_id","pickup_point_id");