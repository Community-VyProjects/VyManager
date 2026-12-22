-- The certificate each instance's API presented on the first connection to an
-- address, as its SHA-256 fingerprint (#2168). A later connection that presents
-- another certificate is refused until a site admin resets the pin. Keyed like
-- ssh_host_keys: an instance moved to another address is pinned there anew.
CREATE TABLE "api_certificate_pins" (
    "instanceId" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_certificate_pins_pkey" PRIMARY KEY ("instanceId", "host", "port"),
    CONSTRAINT "api_certificate_pins_instanceId_fkey"
        FOREIGN KEY ("instanceId") REFERENCES "instances"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- The RLS foundation granted the runtime role the tables that existed then.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vym_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "api_certificate_pins" TO vym_runtime';
    END IF;
END
$$;
