CREATE TABLE "InternalMessageAttachment" (
 "id" TEXT NOT NULL, "messageId" TEXT NOT NULL, "attachmentId" TEXT NOT NULL, "position" INTEGER NOT NULL,
 CONSTRAINT "InternalMessageAttachment_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "InternalMessageAttachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "InternalMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "InternalMessageAttachment_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "MessageAttachment"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InternalMessageAttachment_messageId_attachmentId_key" ON "InternalMessageAttachment"("messageId", "attachmentId");
CREATE UNIQUE INDEX "InternalMessageAttachment_messageId_position_key" ON "InternalMessageAttachment"("messageId", "position");
CREATE INDEX "InternalMessageAttachment_attachmentId_idx" ON "InternalMessageAttachment"("attachmentId");
