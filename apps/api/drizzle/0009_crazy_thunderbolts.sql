ALTER TABLE "order_events" DROP CONSTRAINT "order_events_actor_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "order_events" ALTER COLUMN "actor_user_id" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "order_events" ADD COLUMN "actor_email" text;