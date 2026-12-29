-- One row per accepted form submit: a repeated key (double click, retry after a lost response) is rejected.
-- Additive and idempotent. The running app ignores it until the new build is deployed.
CREATE TABLE IF NOT EXISTS "SubmitKey" (
  "key" uuid PRIMARY KEY,
  "createdAt" timestamp(3) NOT NULL DEFAULT now()
);
