-- Indexes for years of history.
CREATE INDEX "Order_tenantId_shopId_createdAt_idx" ON "Order"("tenantId", "shopId", "createdAt");
CREATE INDEX "Shop_tenantId_createdAt_idx" ON "Shop"("tenantId", "createdAt");
CREATE INDEX "UdharEntry_tenantId_createdAt_idx" ON "UdharEntry"("tenantId", "createdAt");
CREATE INDEX "UdharEntry_shopId_idx" ON "UdharEntry"("shopId");
