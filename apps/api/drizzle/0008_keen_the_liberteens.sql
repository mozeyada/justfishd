CREATE TYPE "public"."case_status" AS ENUM('open', 'resolved');--> statement-breakpoint
CREATE TYPE "public"."case_type" AS ENUM('buyer_issue', 'seller_no_show', 'buyer_no_show', 'stripe_dispute');--> statement-breakpoint
CREATE TYPE "public"."order_event_kind" AS ENUM('status_changed', 'cancelled', 'no_show_reported', 'handover');--> statement-breakpoint
CREATE TABLE "cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"type" "case_type" NOT NULL,
	"status" "case_status" DEFAULT 'open' NOT NULL,
	"opened_by_user_id" uuid,
	"statement" text,
	"photo_key" text,
	"resolution" text,
	"resolved_by_user_id" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cases_resolution_check" CHECK (("cases"."status" = 'open' AND "cases"."resolution" IS NULL AND "cases"."resolved_by_user_id" IS NULL AND "cases"."resolved_at" IS NULL) OR ("cases"."status" = 'resolved' AND "cases"."resolution" IS NOT NULL AND "cases"."resolved_by_user_id" IS NOT NULL AND "cases"."resolved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "order_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"kind" "order_event_kind" NOT NULL,
	"from_status" "order_status",
	"to_status" "order_status",
	"actor_user_id" uuid,
	"actor_role" text,
	"pickup_point_id" uuid,
	"reason" text,
	"statement" text,
	"photo_key" text,
	"penalty_cents" bigint,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_events_penalty_bounds" CHECK ("order_events"."penalty_cents" IS NULL OR ("order_events"."penalty_cents" >= 0 AND "order_events"."penalty_cents" <= 5000)),
	CONSTRAINT "order_events_status_change_check" CHECK (("order_events"."kind" = 'status_changed' AND "order_events"."from_status" IS NOT NULL AND "order_events"."to_status" IS NOT NULL) OR ("order_events"."kind" <> 'status_changed'))
);
--> statement-breakpoint
ALTER TABLE "cases" ADD CONSTRAINT "cases_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cases" ADD CONSTRAINT "cases_opened_by_user_id_users_id_fk" FOREIGN KEY ("opened_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cases" ADD CONSTRAINT "cases_resolved_by_user_id_users_id_fk" FOREIGN KEY ("resolved_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_pickup_point_id_pickup_points_id_fk" FOREIGN KEY ("pickup_point_id") REFERENCES "public"."pickup_points"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cases_order_id_idx" ON "cases" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "cases_status_idx" ON "cases" USING btree ("status");--> statement-breakpoint
CREATE INDEX "order_events_order_id_idx" ON "order_events" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_events_kind_idx" ON "order_events" USING btree ("kind");