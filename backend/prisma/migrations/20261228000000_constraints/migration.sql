-- Rules the database enforces even if application code is wrong.
ALTER TABLE "Product" ADD CONSTRAINT "Product_stock_check" CHECK ("stock" >= 0);
ALTER TABLE "Product" ADD CONSTRAINT "Product_price_check" CHECK ("purchase" >= 0 AND "selling" >= 0 AND "wholesale" >= 0);
ALTER TABLE "Order" ADD CONSTRAINT "Order_amount_check" CHECK ("total" >= 0 AND "advance" >= 0 AND "advance" <= "total");
ALTER TABLE "Order" ADD CONSTRAINT "Order_status_check" CHECK ("status" IN ('pending','approved','dispatched','completed','cancelled'));
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_check" CHECK ("qty" > 0 AND "price" >= 0);
ALTER TABLE "User" ADD CONSTRAINT "User_role_check" CHECK ("role" IN ('super-admin','admin','salesman'));
CREATE INDEX "Order_tenantId_salesmanId_idx" ON "Order"("tenantId", "salesmanId");
CREATE INDEX "Payment_adminId_month_idx" ON "Payment"("adminId", "month");
CREATE INDEX "Booking_createdAt_idx" ON "Booking"("createdAt");
