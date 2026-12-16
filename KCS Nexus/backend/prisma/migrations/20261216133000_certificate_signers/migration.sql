CREATE TABLE "CertificateSigners" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "settings" JSONB NOT NULL
);
