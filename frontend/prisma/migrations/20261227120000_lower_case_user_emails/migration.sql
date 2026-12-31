-- Better Auth looks emails up in lower case, so a user whose email was saved
-- with capitals could not sign in (#2296). Emails that differ only in case are
-- left alone: which of those users should have the address is not known here.
UPDATE "users" u
SET "email" = lower(u."email"), "updatedAt" = NOW()
WHERE u."email" <> lower(u."email")
  AND NOT EXISTS (
      SELECT 1 FROM "users" o
      WHERE o."id" <> u."id" AND lower(o."email") = lower(u."email")
  );
