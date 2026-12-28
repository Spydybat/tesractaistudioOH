-- TESRACT isolated test database schema & grants (generated via drizzle-kit export; NO DB connection used)
-- Paste into Google Cloud SQL Studio while connected to: tesract_test
-- SAFETY: Immediately aborts if current_database() is NOT tesract_test.

BEGIN;

DO $$
BEGIN
  IF current_database() <> 'tesract_test' THEN
    RAISE EXCEPTION 'ABORTED: Expected database tesract_test, got %', current_database();
  END IF;
END
$$;

CREATE TABLE "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_id" integer,
	"actor_email" text DEFAULT 'system' NOT NULL,
	"actor_role" text DEFAULT 'system' NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text DEFAULT '' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "campaign_applications" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"clipper_id" integer NOT NULL,
	"status" text DEFAULT 'joined' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"joined_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "campaign_assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"asset_type" text NOT NULL,
	"asset_category" text DEFAULT 'source_footage' NOT NULL,
	"label" text NOT NULL,
	"provider" text DEFAULT 'TESRACT Storage' NOT NULL,
	"external_url" text DEFAULT '' NOT NULL,
	"storage_key" text DEFAULT '' NOT NULL,
	"original_filename" text DEFAULT '' NOT NULL,
	"mime_type" text DEFAULT '' NOT NULL,
	"file_size_bytes" integer DEFAULT 0 NOT NULL,
	"download_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "campaign_change_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"requested_by_id" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"changes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"review_notes" text DEFAULT '' NOT NULL,
	"reviewed_by_id" integer,
	"reviewed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "campaigns" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"brand_id" integer NOT NULL,
	"title" text NOT NULL,
	"brand_display_name" text DEFAULT '' NOT NULL,
	"category" text NOT NULL,
	"summary" text NOT NULL,
	"description" text NOT NULL,
	"rules" text NOT NULL,
	"prohibited_rules" text DEFAULT '' NOT NULL,
	"allowed_platforms" jsonb DEFAULT '["instagram","youtube"]'::jsonb NOT NULL,
	"campaign_type" text DEFAULT 'view_pay' NOT NULL,
	"view_rate_unit" integer DEFAULT 1000 NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"cpm_rate" numeric(12, 2) DEFAULT '0' NOT NULL,
	"total_budget" numeric(14, 2) NOT NULL,
	"spent_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"min_views_threshold" integer DEFAULT 1000 NOT NULL,
	"max_payout_per_clip" numeric(12, 2),
	"pool_allocation_method" text DEFAULT 'unconfigured' NOT NULL,
	"pool_reward_tiers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pool_individual_cap" numeric(12, 2),
	"pool_min_views_per_clipper" integer DEFAULT 0 NOT NULL,
	"pool_distributed_at" timestamp,
	"pool_distributed_by_id" integer,
	"pool_distribution_status" text DEFAULT 'open' NOT NULL,
	"payment_type_needs_review" boolean DEFAULT false NOT NULL,
	"payment_type_review_note" text DEFAULT '' NOT NULL,
	"verification_window_days" integer DEFAULT 7 NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"admin_review_notes" text DEFAULT '' NOT NULL,
	"cover_image_key" text DEFAULT 'podcast' NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"deletion_requested" boolean DEFAULT false NOT NULL,
	"deletion_reason" text DEFAULT '' NOT NULL,
	"deletion_requested_at" timestamp,
	"archived_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "campaigns_slug_unique" UNIQUE("slug")
);

CREATE TABLE "faqs" (
	"id" serial PRIMARY KEY NOT NULL,
	"group_name" text NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"published" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"category" text DEFAULT 'system' NOT NULL,
	"link_route" text DEFAULT '' NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "payment_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"withdrawal_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"currency" text NOT NULL,
	"paid_amount" numeric(12, 2) NOT NULL,
	"payout_method" text NOT NULL,
	"utr_reference" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"confirmed_by_id" integer,
	"paid_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "payment_records_withdrawal_id_unique" UNIQUE("withdrawal_id")
);

CREATE TABLE "platform_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text DEFAULT 'default' NOT NULL,
	"usd_to_inr_rate" double precision DEFAULT 84 NOT NULL,
	"verification_window_days" integer DEFAULT 7 NOT NULL,
	"min_withdrawal_inr" numeric(12, 2) DEFAULT '500.00' NOT NULL,
	"min_withdrawal_usd" numeric(12, 2) DEFAULT '10.00' NOT NULL,
	"allow_brand_registration" boolean DEFAULT true NOT NULL,
	"allow_clipper_registration" boolean DEFAULT true NOT NULL,
	"platform_announcement" text DEFAULT '' NOT NULL,
	"support_email" text DEFAULT 'ops@tesract.in' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "platform_settings_key_unique" UNIQUE("key")
);

CREATE TABLE "social_accounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"platform" text NOT NULL,
	"handle" text NOT NULL,
	"profile_url" text NOT NULL,
	"followers_count" integer DEFAULT 0 NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "submissions" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"clipper_id" integer NOT NULL,
	"social_account_id" integer,
	"platform" text NOT NULL,
	"video_url" text NOT NULL,
	"video_title" text DEFAULT '' NOT NULL,
	"caption_notes" text DEFAULT '' NOT NULL,
	"published_date" text NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"reported_views" integer DEFAULT 0 NOT NULL,
	"current_tracked_views" integer DEFAULT 0 NOT NULL,
	"final_eligible_views" integer DEFAULT 0 NOT NULL,
	"calculated_earnings" numeric(12, 2) DEFAULT '0' NOT NULL,
	"payout_model" text DEFAULT 'view_pay' NOT NULL,
	"pool_rank" integer,
	"pool_share_percent" numeric(8, 4),
	"verification_day" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"fraud_reason" text DEFAULT '' NOT NULL,
	"review_notes" text DEFAULT '' NOT NULL,
	"finalized_at" timestamp,
	"finalized_by_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "support_tickets" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"subject" text NOT NULL,
	"category" text DEFAULT 'general' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "ticket_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"ticket_id" integer NOT NULL,
	"sender_id" integer NOT NULL,
	"sender_role" text NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text DEFAULT '' NOT NULL,
	"avatar_url" text DEFAULT '' NOT NULL,
	"role" text DEFAULT 'clipper' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"onboarding_complete" boolean DEFAULT false NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"company_name" text DEFAULT '' NOT NULL,
	"company_website" text DEFAULT '' NOT NULL,
	"company_category" text DEFAULT '' NOT NULL,
	"preferred_currency" text DEFAULT 'INR' NOT NULL,
	"payout_method" text DEFAULT 'upi' NOT NULL,
	"upi_id" text DEFAULT '' NOT NULL,
	"bank_account_name" text DEFAULT '' NOT NULL,
	"bank_account_number" text DEFAULT '' NOT NULL,
	"bank_ifsc" text DEFAULT '' NOT NULL,
	"bank_name" text DEFAULT '' NOT NULL,
	"is_seeded" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);

CREATE TABLE "verification_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"submission_id" integer NOT NULL,
	"day_number" integer NOT NULL,
	"recorded_views" integer NOT NULL,
	"delta_views" integer DEFAULT 0 NOT NULL,
	"proof_url" text DEFAULT '' NOT NULL,
	"verifier_note" text DEFAULT '' NOT NULL,
	"suspicious_flag" boolean DEFAULT false NOT NULL,
	"recorded_by_id" integer,
	"recorded_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "wallet_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"currency" text NOT NULL,
	"tx_type" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"balance_after" numeric(14, 2) NOT NULL,
	"submission_id" integer,
	"withdrawal_id" integer,
	"reference_note" text DEFAULT '' NOT NULL,
	"created_by_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "withdrawal_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"currency" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"payout_method" text NOT NULL,
	"destination_details" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"admin_notes" text DEFAULT '' NOT NULL,
	"reviewed_by_id" integer,
	"reviewed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "campaign_applications" ADD CONSTRAINT "campaign_applications_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "campaign_applications" ADD CONSTRAINT "campaign_applications_clipper_id_users_id_fk" FOREIGN KEY ("clipper_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "campaign_assets" ADD CONSTRAINT "campaign_assets_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "campaign_change_requests" ADD CONSTRAINT "campaign_change_requests_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "campaign_change_requests" ADD CONSTRAINT "campaign_change_requests_requested_by_id_users_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "campaign_change_requests" ADD CONSTRAINT "campaign_change_requests_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_brand_id_users_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_pool_distributed_by_id_users_id_fk" FOREIGN KEY ("pool_distributed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "payment_records" ADD CONSTRAINT "payment_records_withdrawal_id_withdrawal_requests_id_fk" FOREIGN KEY ("withdrawal_id") REFERENCES "public"."withdrawal_requests"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "payment_records" ADD CONSTRAINT "payment_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "payment_records" ADD CONSTRAINT "payment_records_confirmed_by_id_users_id_fk" FOREIGN KEY ("confirmed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_clipper_id_users_id_fk" FOREIGN KEY ("clipper_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_social_account_id_social_accounts_id_fk" FOREIGN KEY ("social_account_id") REFERENCES "public"."social_accounts"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_finalized_by_id_users_id_fk" FOREIGN KEY ("finalized_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "ticket_messages" ADD CONSTRAINT "ticket_messages_ticket_id_support_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."support_tickets"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "ticket_messages" ADD CONSTRAINT "ticket_messages_sender_id_users_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "verification_snapshots" ADD CONSTRAINT "verification_snapshots_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "verification_snapshots" ADD CONSTRAINT "verification_snapshots_recorded_by_id_users_id_fk" FOREIGN KEY ("recorded_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_withdrawal_id_withdrawal_requests_id_fk" FOREIGN KEY ("withdrawal_id") REFERENCES "public"."withdrawal_requests"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
CREATE UNIQUE INDEX "campaign_applications_unique_idx" ON "campaign_applications" USING btree ("campaign_id","clipper_id");
CREATE UNIQUE INDEX "submissions_campaign_url_unique_idx" ON "submissions" USING btree ("campaign_id","video_url");
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email");

-- Grants for runtime app user (ai_studio_app_user)
GRANT CONNECT ON DATABASE tesract_test TO ai_studio_app_user;
GRANT USAGE ON SCHEMA public TO ai_studio_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ai_studio_app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ai_studio_app_user;

-- Ensure future tables/sequences created in this schema also inherit runtime privileges
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ai_studio_app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO ai_studio_app_user;

COMMIT;

-- Sanity check
SELECT current_database() AS database_name, count(*) AS table_count
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
