ALTER TABLE "legend_geo_oauth_tokens" ADD COLUMN IF NOT EXISTS "clerk_user_id" text;

-- Existing grants cannot be safely attributed to a Clerk principal. Force a fresh OAuth grant.
DELETE FROM "legend_geo_oauth_tokens" WHERE "clerk_user_id" IS NULL;

ALTER TABLE "legend_geo_oauth_tokens" ALTER COLUMN "clerk_user_id" SET NOT NULL;
