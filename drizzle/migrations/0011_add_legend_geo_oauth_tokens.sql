CREATE TABLE IF NOT EXISTS "legend_geo_oauth_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "clerk_user_id" text NOT NULL,
  "generation" text NOT NULL,
  "tokens" text,
  "code_verifier" text,
  "state" text,
  "client_information" text,
  "client_redirect_uri" text,
  "discovery_state" jsonb,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
