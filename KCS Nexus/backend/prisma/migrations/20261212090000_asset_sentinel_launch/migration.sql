CREATE TABLE "AssetLaunchTicket" (
 "tokenHash" TEXT NOT NULL PRIMARY KEY,
 "userId" TEXT NOT NULL,
 "workspace" TEXT NOT NULL,
 "expiresAt" TIMESTAMPTZ(3) NOT NULL,
 "usedAt" TIMESTAMPTZ(3),
 "consumeKeyHash" TEXT,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "AssetLaunchTicket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AssetLaunchTicket_userId_expiresAt_idx" ON "AssetLaunchTicket"("userId","expiresAt");
