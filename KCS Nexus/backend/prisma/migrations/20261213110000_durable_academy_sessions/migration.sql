CREATE TABLE "NexusAcademyLaunchTicket" ("tokenHash" TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,"workspace" TEXT,"credentialStamp" TEXT NOT NULL,"expiresAt" TIMESTAMP(3) NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "NexusAcademyLaunchTicket_expiresAt_idx" ON "NexusAcademyLaunchTicket"("expiresAt");
CREATE TABLE "NexusAcademySession" ("tokenHash" TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,"workspace" TEXT,"credentialStamp" TEXT NOT NULL,"expiresAt" TIMESTAMP(3) NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "NexusAcademySession_userId_expiresAt_idx" ON "NexusAcademySession"("userId","expiresAt");
