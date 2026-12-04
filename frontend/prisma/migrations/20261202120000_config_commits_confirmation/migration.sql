-- A commit made with commit-confirm arms the router's rollback timer (#1067).
-- Its history row says when that timer runs out and, once someone confirmed it
-- through VyManager before then, when and who: a commit whose timer ran out
-- unconfirmed was undone by the router, and the history must not show it as
-- one that stayed.
ALTER TABLE "config_commits"
    ADD COLUMN "confirmUntil" TIMESTAMP(3),
    ADD COLUMN "confirmedAt" TIMESTAMP(3),
    ADD COLUMN "confirmerId" TEXT,
    ADD COLUMN "confirmerName" TEXT,
    ADD COLUMN "confirmerOrgId" TEXT;
