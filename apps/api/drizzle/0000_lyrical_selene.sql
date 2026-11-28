CREATE TYPE "public"."seller_document_kind" AS ENUM('fishing_authority', 'fisher_licence', 'safe_food_accreditation', 'pickup_permission');--> statement-breakpoint
CREATE TYPE "public"."seller_primary_method" AS ENUM('line', 'net', 'other');--> statement-breakpoint
CREATE TYPE "public"."seller_status" AS ENUM('draft', 'pending', 'approved', 'rejected', 'paused');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('active', 'paused');--> statement-breakpoint
CREATE TABLE "seller_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"abn" text NOT NULL,
	"legal_name" text NOT NULL,
	"trading_name" text,
	"display_name" text NOT NULL,
	"boat_name" text,
	"port" text,
	"primary_method" "seller_primary_method" NOT NULL,
	"bio" text,
	"status" "seller_status" DEFAULT 'draft' NOT NULL,
	"stripe_account_id" text,
	"payout_enabled" boolean DEFAULT false NOT NULL,
	"approved_at" timestamp with time zone,
	"approved_by" text,
	"cancel_cutoff_hours" integer DEFAULT 24 NOT NULL,
	"cancel_penalty_cents" bigint DEFAULT 1000 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seller_accounts_abn_unique" UNIQUE("abn"),
	CONSTRAINT "seller_accounts_cancel_cutoff_hours_bounds" CHECK ("seller_accounts"."cancel_cutoff_hours" >= 0 AND "seller_accounts"."cancel_cutoff_hours" <= 72),
	CONSTRAINT "seller_accounts_cancel_penalty_cents_bounds" CHECK ("seller_accounts"."cancel_penalty_cents" >= 0 AND "seller_accounts"."cancel_penalty_cents" <= 5000)
);
--> statement-breakpoint
CREATE TABLE "seller_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"vessel_id" uuid,
	"kind" "seller_document_kind" NOT NULL,
	"storage_key" text NOT NULL,
	"mime" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"checksum" text NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"uploaded_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seller_documents_size_bytes_non_negative" CHECK ("seller_documents"."size_bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "seller_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auth_subject" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"status" "user_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_auth_subject_unique" UNIQUE("auth_subject")
);
--> statement-breakpoint
CREATE TABLE "vessels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_account_id" uuid NOT NULL,
	"name" text NOT NULL,
	"boat_mark" text NOT NULL,
	"licence" text NOT NULL,
	"permitted_symbols" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vessels_permitted_symbols_not_empty" CHECK (cardinality("vessels"."permitted_symbols") > 0)
);
--> statement-breakpoint
ALTER TABLE "seller_documents" ADD CONSTRAINT "seller_documents_seller_account_id_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "public"."seller_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_documents" ADD CONSTRAINT "seller_documents_vessel_id_vessels_id_fk" FOREIGN KEY ("vessel_id") REFERENCES "public"."vessels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_members" ADD CONSTRAINT "seller_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_members" ADD CONSTRAINT "seller_members_seller_account_id_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "public"."seller_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vessels" ADD CONSTRAINT "vessels_seller_account_id_seller_accounts_id_fk" FOREIGN KEY ("seller_account_id") REFERENCES "public"."seller_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "seller_documents_seller_account_id_idx" ON "seller_documents" USING btree ("seller_account_id");--> statement-breakpoint
CREATE INDEX "seller_documents_vessel_id_idx" ON "seller_documents" USING btree ("vessel_id");--> statement-breakpoint
CREATE INDEX "seller_members_user_id_idx" ON "seller_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "seller_members_seller_account_id_idx" ON "seller_members" USING btree ("seller_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "seller_members_user_seller_unique" ON "seller_members" USING btree ("user_id","seller_account_id");--> statement-breakpoint
CREATE INDEX "vessels_seller_account_id_idx" ON "vessels" USING btree ("seller_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vessels_seller_boat_mark_unique" ON "vessels" USING btree ("seller_account_id","boat_mark");