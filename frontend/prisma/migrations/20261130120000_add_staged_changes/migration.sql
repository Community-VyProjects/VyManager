-- Config changes staged for a router and not committed yet (#1067). One row is
-- one save. The rows belong to the router (deviceKey), not to the instance row
-- they were staged from, so every row on that router shares one candidate and
-- deleting an instance keeps it. The operations carry config values, so they
-- are stored encrypted (payload, nonce).
CREATE TABLE "staged_changes" (
    "id" TEXT NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "deviceKey" TEXT NOT NULL,
    "instanceId" TEXT,
    "authorId" TEXT,
    "authorName" TEXT,
    "authorOrgId" TEXT,
    "feature" TEXT,
    "train" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staged_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staged_changes_instanceId_fkey"
        FOREIGN KEY ("instanceId") REFERENCES "instances"("id")
        ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "staged_changes_seq_key" ON "staged_changes"("seq");
CREATE INDEX "staged_changes_deviceKey_seq_idx" ON "staged_changes"("deviceKey", "seq");

-- The RLS foundation granted the runtime role the tables that existed then.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vym_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "staged_changes" TO vym_runtime';
        EXECUTE 'GRANT USAGE, SELECT ON SEQUENCE "staged_changes_seq_seq" TO vym_runtime';
    END IF;
END
$$;
