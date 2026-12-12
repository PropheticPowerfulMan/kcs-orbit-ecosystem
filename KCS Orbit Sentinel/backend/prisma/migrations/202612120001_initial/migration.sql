-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Policy" (
    "id" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "auditHead" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleGrant" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "subjectRef" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "departmentIds" TEXT[],
    "grantedByRef" TEXT NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoleGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "subjectRef" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "identityToken" TEXT NOT NULL,
    "csrfHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LaunchTicket" (
    "tokenHash" TEXT NOT NULL,
    "identityToken" TEXT NOT NULL,
    "workspace" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "deviceHash" TEXT,
    "sessionToken" TEXT,

    CONSTRAINT "LaunchTicket_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "Catalogue" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "parentId" UUID,
    "properties" JSONB NOT NULL DEFAULT '{}',
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Catalogue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sequence" SERIAL NOT NULL,
    "assetCode" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "categoryId" UUID NOT NULL,
    "departmentId" UUID,
    "locationId" UUID,
    "parentAssetId" UUID,
    "manufacturer" TEXT,
    "brand" TEXT,
    "model" TEXT,
    "serialNumber" TEXT,
    "serialKey" TEXT,
    "imei" TEXT,
    "condition" TEXT NOT NULL DEFAULT 'GOOD',
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "custodianRef" TEXT,
    "purchaseDate" TIMESTAMPTZ(3),
    "purchaseCost" DECIMAL(18,2),
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "supplierRef" TEXT,
    "warrantyExpiresAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "renewalAt" TIMESTAMPTZ(3),
    "recurringCost" DECIMAL(18,2),
    "billingFrequency" TEXT,
    "licenseQuantity" INTEGER NOT NULL DEFAULT 0,
    "replacementCost" DECIMAL(18,2),
    "valuationPolicy" JSONB NOT NULL DEFAULT '{}',
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "offCampus" BOOLEAN NOT NULL DEFAULT false,
    "lastVerifiedAt" TIMESTAMPTZ(3),
    "nextVerificationAt" TIMESTAMPTZ(3),
    "archivedAt" TIMESTAMPTZ(3),
    "createdByRef" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Identifier" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'QR',
    "value" TEXT,
    "assetId" UUID,
    "locationId" UUID,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Identifier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Workflow" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "requestedByRef" TEXT NOT NULL,
    "recipientRef" TEXT,
    "assignedToRef" TEXT,
    "approvedByRef" TEXT,
    "approvedAt" TIMESTAMPTZ(3),
    "expectedReturnAt" TIMESTAMPTZ(3),
    "validFrom" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "exitedAt" TIMESTAMPTZ(3),
    "returnedAt" TIMESTAMPTZ(3),
    "gateToken" UUID,
    "data" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Workflow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowItem" (
    "id" UUID NOT NULL,
    "workflowId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "initialCondition" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL DEFAULT '{}',
    "expectedLocationId" TEXT,

    CONSTRAINT "WorkflowItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryCampaign" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cadence" TEXT NOT NULL,
    "scope" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdByRef" TEXT NOT NULL,
    "approvedByRef" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "InventoryCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryLine" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "expected" BOOLEAN NOT NULL DEFAULT true,
    "expectedLocationId" TEXT,
    "observedLocationId" TEXT,
    "result" TEXT NOT NULL DEFAULT 'PENDING',
    "condition" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "verifiedByRef" TEXT,
    "verifiedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "InventoryLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LicenseSeat" (
    "id" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recipientRef" TEXT NOT NULL,
    "assignedByRef" TEXT NOT NULL,
    "assignedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LicenseSeat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockItem" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "balance" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "minimum" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "departmentId" TEXT,
    "locationId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "delta" DECIMAL(18,3) NOT NULL,
    "unit" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "recipientRef" TEXT,
    "lot" TEXT,
    "expiresAt" TIMESTAMPTZ(3),
    "recordedByRef" TEXT NOT NULL,
    "balanceAfter" DECIMAL(18,3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetId" UUID,
    "workflowId" UUID,
    "originalName" TEXT NOT NULL,
    "storageName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "uploadedByRef" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "sequence" SERIAL NOT NULL,
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actorRef" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "correlationId" TEXT NOT NULL,
    "previousHash" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Operation" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actorRef" TEXT NOT NULL,
    "key" UUID NOT NULL,
    "inputHash" TEXT NOT NULL,
    "authorizationHash" TEXT NOT NULL DEFAULT '',
    "response" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Operation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recipientRef" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Alert" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "assetId" TEXT,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assignedToRef" TEXT,
    "source" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "acknowledgedByRef" TEXT,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdByRef" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PREVIEW',
    "kind" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "report" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ValuationRecord" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetId" UUID NOT NULL,
    "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
    "policy" JSONB NOT NULL,
    "approvedByRef" TEXT NOT NULL,
    "workflowId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ValuationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportJob" (
    "id" UUID NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actorRef" TEXT NOT NULL,
    "reportType" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "confidentiality" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ExportJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RoleGrant_organizationId_subjectRef_revokedAt_idx" ON "RoleGrant"("organizationId", "subjectRef", "revokedAt");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "Catalogue_organizationId_kind_archivedAt_idx" ON "Catalogue"("organizationId", "kind", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Catalogue_organizationId_kind_code_key" ON "Catalogue"("organizationId", "kind", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_sequence_key" ON "Asset"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_assetCode_key" ON "Asset"("assetCode");

-- CreateIndex
CREATE INDEX "Asset_organizationId_kind_status_idx" ON "Asset"("organizationId", "kind", "status");

-- CreateIndex
CREATE INDEX "Asset_organizationId_departmentId_locationId_idx" ON "Asset"("organizationId", "departmentId", "locationId");

-- CreateIndex
CREATE INDEX "Asset_organizationId_custodianRef_idx" ON "Asset"("organizationId", "custodianRef");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_organizationId_categoryId_serialKey_key" ON "Asset"("organizationId", "categoryId", "serialKey");

-- CreateIndex
CREATE UNIQUE INDEX "Identifier_value_key" ON "Identifier"("value");

-- CreateIndex
CREATE UNIQUE INDEX "Workflow_reference_key" ON "Workflow"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "Workflow_gateToken_key" ON "Workflow"("gateToken");

-- CreateIndex
CREATE INDEX "Workflow_organizationId_type_status_idx" ON "Workflow"("organizationId", "type", "status");

-- CreateIndex
CREATE INDEX "Workflow_organizationId_requestedByRef_recipientRef_idx" ON "Workflow"("organizationId", "requestedByRef", "recipientRef");

-- CreateIndex
CREATE INDEX "Workflow_expectedReturnAt_status_idx" ON "Workflow"("expectedReturnAt", "status");

-- CreateIndex
CREATE INDEX "WorkflowItem_assetId_idx" ON "WorkflowItem"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowItem_workflowId_assetId_key" ON "WorkflowItem"("workflowId", "assetId");

-- CreateIndex
CREATE INDEX "InventoryCampaign_organizationId_status_idx" ON "InventoryCampaign"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryLine_campaignId_assetId_key" ON "InventoryLine"("campaignId", "assetId");

-- CreateIndex
CREATE INDEX "LicenseSeat_organizationId_assetId_releasedAt_idx" ON "LicenseSeat"("organizationId", "assetId", "releasedAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockItem_organizationId_code_key" ON "StockItem"("organizationId", "code");

-- CreateIndex
CREATE INDEX "StockMovement_organizationId_itemId_createdAt_idx" ON "StockMovement"("organizationId", "itemId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Attachment_storageName_key" ON "Attachment"("storageName");

-- CreateIndex
CREATE UNIQUE INDEX "AuditEvent_sequence_key" ON "AuditEvent"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "AuditEvent_hash_key" ON "AuditEvent"("hash");

-- CreateIndex
CREATE INDEX "AuditEvent_organizationId_createdAt_idx" ON "AuditEvent"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_organizationId_resourceType_resourceId_idx" ON "AuditEvent"("organizationId", "resourceType", "resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "Operation_organizationId_actorRef_key_key" ON "Operation"("organizationId", "actorRef", "key");

-- CreateIndex
CREATE INDEX "Notification_organizationId_recipientRef_readAt_idx" ON "Notification"("organizationId", "recipientRef", "readAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_deliveredAt_nextAttemptAt_idx" ON "OutboxEvent"("deliveredAt", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "Alert_fingerprint_key" ON "Alert"("fingerprint");

-- CreateIndex
CREATE INDEX "Alert_organizationId_status_type_idx" ON "Alert"("organizationId", "status", "type");

-- CreateIndex
CREATE INDEX "ValuationRecord_organizationId_assetId_effectiveAt_idx" ON "ValuationRecord"("organizationId", "assetId", "effectiveAt");

-- CreateIndex
CREATE INDEX "ExportJob_organizationId_actorRef_createdAt_idx" ON "ExportJob"("organizationId", "actorRef", "createdAt");

-- AddForeignKey
ALTER TABLE "Catalogue" ADD CONSTRAINT "Catalogue_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Catalogue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Catalogue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Catalogue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Catalogue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_parentAssetId_fkey" FOREIGN KEY ("parentAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Identifier" ADD CONSTRAINT "Identifier_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Identifier" ADD CONSTRAINT "Identifier_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Catalogue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowItem" ADD CONSTRAINT "WorkflowItem_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "Workflow"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowItem" ADD CONSTRAINT "WorkflowItem_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryLine" ADD CONSTRAINT "InventoryLine_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "InventoryCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryLine" ADD CONSTRAINT "InventoryLine_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LicenseSeat" ADD CONSTRAINT "LicenseSeat_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "StockItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "Workflow"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValuationRecord" ADD CONSTRAINT "ValuationRecord_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
