-- The commits of staged changes that were sent to a router (#1067): who
-- committed, when, how it ended, and which staged changes went with it. One
-- row is one commit. The rows belong to the router (deviceKey), like the
-- staged changes themselves. "changes" holds each change's author, page and
-- operations with everything after a secret node replaced by a mask: the row
-- is for showing, and holds no config secret.
CREATE TABLE "config_commits" (
    "id" TEXT NOT NULL,
    "deviceKey" TEXT NOT NULL,
    "instanceId" TEXT,
    "actorId" TEXT,
    "actorName" TEXT,
    "actorOrgId" TEXT,
    "scope" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "config_commits_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "config_commits_instanceId_fkey"
        FOREIGN KEY ("instanceId") REFERENCES "instances"("id")
        ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "config_commits_deviceKey_createdAt_idx" ON "config_commits"("deviceKey", "createdAt");

-- The RLS foundation granted the runtime role the tables that existed then.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vym_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "config_commits" TO vym_runtime';
    END IF;
END
$$;
