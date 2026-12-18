ALTER TABLE "invoices" ADD COLUMN "paid_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "invoices" SET "paid_amount" = "total" WHERE "paid_at" IS NOT NULL;