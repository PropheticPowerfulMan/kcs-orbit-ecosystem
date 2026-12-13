-- Additive database invariants. No existing records are deleted.
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='stock_balance_nonnegative') THEN ALTER TABLE "StockItem" ADD CONSTRAINT stock_balance_nonnegative CHECK (balance>=0 AND minimum>=0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='asset_amounts_nonnegative') THEN ALTER TABLE "Asset" ADD CONSTRAINT asset_amounts_nonnegative CHECK (("purchaseCost" IS NULL OR "purchaseCost">=0) AND ("recurringCost" IS NULL OR "recurringCost">=0) AND "licenseQuantity">=0 AND version>0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='identifier_exact_target') THEN ALTER TABLE "Identifier" ADD CONSTRAINT identifier_exact_target CHECK (("assetId" IS NOT NULL)::int + ("locationId" IS NOT NULL)::int = 1); END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS "LicenseSeat_active_recipient_key" ON "LicenseSeat"("assetId","recipientRef") WHERE "releasedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "Asset_organization_imei_key" ON "Asset"("organizationId","imei");
