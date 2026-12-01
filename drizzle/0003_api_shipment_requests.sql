CREATE TABLE "vector"."api_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tool" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"source_ref" text NOT NULL,
	"request_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_calls_request_id_unique" UNIQUE("request_id"),
	CONSTRAINT "api_calls_key_unique" UNIQUE("tool","idempotency_key"),
	CONSTRAINT "api_calls_source_unique" UNIQUE("tool","source_ref"),
	CONSTRAINT "api_calls_tool_check" CHECK ("vector"."api_calls"."tool" in ('modulus')),
	CONSTRAINT "api_calls_key_check" CHECK ("vector"."api_calls"."idempotency_key" ~ '^[A-Za-z0-9:._-]{8,120}$'),
	CONSTRAINT "api_calls_source_check" CHECK ("vector"."api_calls"."source_ref" ~ '^[a-z]+:[A-Z0-9][A-Z0-9-]{2,39}$' and starts_with("vector"."api_calls"."source_ref", "vector"."api_calls"."tool" || ':')),
	CONSTRAINT "api_calls_payload_check" CHECK (jsonb_typeof("vector"."api_calls"."payload") = 'object')
);
--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD COLUMN "source_tool" text;--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD COLUMN "source_ref" text;--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD COLUMN "customer_code" text;--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD COLUMN "customer_name" text;--> statement-breakpoint
ALTER TABLE "vector"."api_calls" ADD CONSTRAINT "api_calls_request_id_shipment_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "vector"."shipment_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD CONSTRAINT "requests_source_unique" UNIQUE("source_tool","source_ref");--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD CONSTRAINT "requests_source_check" CHECK (("vector"."shipment_requests"."source_tool" is null) = ("vector"."shipment_requests"."source_ref" is null) and ("vector"."shipment_requests"."source_tool" is null or ("vector"."shipment_requests"."source_tool" in ('modulus')
    and "vector"."shipment_requests"."source_ref" ~ '^[a-z]+:[A-Z0-9][A-Z0-9-]{2,39}$' and starts_with("vector"."shipment_requests"."source_ref", "vector"."shipment_requests"."source_tool" || ':'))));--> statement-breakpoint
ALTER TABLE "vector"."shipment_requests" ADD CONSTRAINT "requests_customer_check" CHECK (("vector"."shipment_requests"."customer_code" is null or "vector"."shipment_requests"."customer_code" ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$')
    and ("vector"."shipment_requests"."customer_name" is null or btrim("vector"."shipment_requests"."customer_name") <> '') and ("vector"."shipment_requests"."customer_code" is null or "vector"."shipment_requests"."customer_name" is not null));