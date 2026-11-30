ALTER TABLE "vector"."sites" DROP CONSTRAINT "sites_kind_check";--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD COLUMN "project_source" text;--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD COLUMN "modulus_deal_ref" text;--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD COLUMN "modulus_offer_letter" text;--> statement-breakpoint
-- Requests saved before D-3: a project code is a Keystone project, except a spare part, which never names one (its code
-- becomes its cost code unless it already is a chrono number).
UPDATE "vector"."shipment_requests" SET "cost_code" = coalesce("cost_code", "project_code"), "project_code" = NULL
  WHERE "origin" = 'spare_part' AND "project_code" IS NOT NULL AND "project_code" !~ '^[A-Z]{3}-[0-9]{3,4}$';--> statement-breakpoint
UPDATE "vector"."shipment_requests" SET "project_source" = CASE WHEN "origin" = 'spare_part' THEN 'chrono' ELSE 'keystone' END
  WHERE "project_code" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD CONSTRAINT "requests_project_source_check" CHECK (("vector"."shipment_requests"."project_code" is null) = ("vector"."shipment_requests"."project_source" is null) and ("vector"."shipment_requests"."project_source" is null or "vector"."shipment_requests"."project_source" in ('keystone', 'chrono')));--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD CONSTRAINT "requests_chrono_check" CHECK ("vector"."shipment_requests"."project_source" is distinct from 'chrono' or ("vector"."shipment_requests"."origin" = 'spare_part' and "vector"."shipment_requests"."project_code" ~ '^[A-Z]{3}-[0-9]{3,4}$'));--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD CONSTRAINT "requests_spare_part_project_check" CHECK ("vector"."shipment_requests"."origin" <> 'spare_part' or "vector"."shipment_requests"."project_source" is distinct from 'keystone');--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD CONSTRAINT "requests_modulus_check" CHECK (("vector"."shipment_requests"."modulus_deal_ref" is null or ("vector"."shipment_requests"."origin" = 'spare_part' and "vector"."shipment_requests"."modulus_deal_ref" ~ '^AF-[0-9]{4}-[0-9]{4}$'))
    and ("vector"."shipment_requests"."modulus_offer_letter" is null or ("vector"."shipment_requests"."modulus_deal_ref" is not null and "vector"."shipment_requests"."modulus_offer_letter" ~ '^[A-Z]$')));--> statement-breakpoint
ALTER TABLE "vector"."sites" ADD CONSTRAINT "sites_kind_check" CHECK ("vector"."sites"."kind" in ('workshop', 'warehouse', 'supplier', 'mine', 'port', 'office', 'customer_site'));