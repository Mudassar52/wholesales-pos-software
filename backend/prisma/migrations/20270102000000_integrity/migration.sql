BEGIN;
SET LOCAL TIME ZONE 'UTC';
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['Supplier','Purchase','SupplierPayment'] LOOP
 EXECUTE format('ALTER TABLE %I ALTER COLUMN "createdAt" DROP DEFAULT, ALTER COLUMN "createdAt" DROP NOT NULL, ALTER COLUMN "createdAt" TYPE timestamptz(3) USING nullif(trim("createdAt"),'''')::timestamptz',t);
 END LOOP;
END $$;
CREATE TABLE "RevokedLogin" (id text PRIMARY KEY, expiry timestamp(3) NOT NULL);
CREATE INDEX "RevokedLogin_expiry_idx" ON "RevokedLogin"(expiry);
CREATE INDEX "Shop_tenantId_latitude_idx" ON "Shop"("tenantId",latitude);
CREATE INDEX "Journal_tenantId_date_idx" ON "Journal"("tenantId",date);
ALTER TABLE "Journal" ADD CHECK (dr IN ('cash','receivable','inventory','payable','equity','sales','cogs','expenses','losses') AND cr IN ('cash','receivable','inventory','payable','equity','sales','cogs','expenses','losses'));
COMMIT;
