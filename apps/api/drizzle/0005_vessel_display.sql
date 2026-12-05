ALTER TABLE "listings" ADD COLUMN "display_vessel_name" text;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "display_boat_mark" text;--> statement-breakpoint
UPDATE "listings"
SET
  "display_vessel_name" = "vessels"."name",
  "display_boat_mark" = "vessels"."boat_mark"
FROM "vessels"
WHERE "vessels"."id" = "listings"."vessel_id";--> statement-breakpoint
ALTER TABLE "listings" ALTER COLUMN "display_vessel_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ALTER COLUMN "display_boat_mark" SET NOT NULL;
