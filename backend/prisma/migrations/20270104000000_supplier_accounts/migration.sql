BEGIN;
ALTER TABLE "Purchase" ADD COLUMN "advanceUsed" numeric(14,2) NOT NULL DEFAULT 0 CHECK ("advanceUsed">=0);
ALTER TABLE "SupplierPayment"
 ADD COLUMN kind text NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment','advance','return','opening')),
 ADD COLUMN "purchaseId" text,
 ADD COLUMN line integer,
 ADD COLUMN qty integer,
 ADD COLUMN credit numeric(14,2) NOT NULL DEFAULT 0 CHECK(credit>=0),
 ADD COLUMN splits jsonb NOT NULL DEFAULT '[]';
CREATE INDEX "SupplierPayment_tenantId_supplierId_idx" ON "SupplierPayment"("tenantId","supplierId");
CREATE INDEX "Purchase_tenantId_supplierId_idx" ON "Purchase"("tenantId","supplierId");
COMMIT;
