CREATE TABLE "SalesReturn" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "code" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "orderCode" TEXT NOT NULL,
  "shopId" TEXT,
  "shop" TEXT NOT NULL DEFAULT '',
  "total" DECIMAL(14,2) NOT NULL,
  "cashRefund" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "profit" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "items" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SalesReturn_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SalesReturn_amount_check" CHECK ("total" > 0 AND "cashRefund" >= 0 AND "cashRefund" <= "total")
);
CREATE UNIQUE INDEX "SalesReturn_tenantId_seq_key" ON "SalesReturn"("tenantId", "seq");
CREATE INDEX "SalesReturn_tenantId_orderId_idx" ON "SalesReturn"("tenantId", "orderId");
CREATE INDEX "SalesReturn_tenantId_createdAt_idx" ON "SalesReturn"("tenantId", "createdAt");
ALTER TABLE "SalesReturn" ADD CONSTRAINT "SalesReturn_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
