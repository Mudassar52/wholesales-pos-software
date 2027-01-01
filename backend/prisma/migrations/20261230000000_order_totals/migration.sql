-- Cost and profit are kept on each order by the database, so reports never have to re-read every item.
ALTER TABLE "Order" ADD COLUMN "cost" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "profit" DECIMAL(14,2) NOT NULL DEFAULT 0;

CREATE FUNCTION refresh_order_totals() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "Order" o SET
    "cost"   = COALESCE((SELECT SUM(i."cost" * i."qty") FROM "OrderItem" i WHERE i."orderId" = o."id"), 0),
    "profit" = COALESCE((SELECT SUM((i."price" - i."cost") * i."qty") FROM "OrderItem" i
                         WHERE i."orderId" = o."id" AND i."cost" > 0), 0)
  WHERE o."id" IN (SELECT DISTINCT "orderId" FROM changed);
  RETURN NULL;
END $$;

-- Statement-level: one recalculation per write, however many items it touches.
CREATE TRIGGER "OrderItem_totals_insert" AFTER INSERT ON "OrderItem"
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION refresh_order_totals();
CREATE TRIGGER "OrderItem_totals_update" AFTER UPDATE ON "OrderItem"
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION refresh_order_totals();
CREATE TRIGGER "OrderItem_totals_delete" AFTER DELETE ON "OrderItem"
  REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION refresh_order_totals();

-- Existing orders
UPDATE "Order" o SET "cost" = s.cost, "profit" = s.profit FROM (
  SELECT "orderId", SUM("cost" * "qty") AS cost,
         SUM(CASE WHEN "cost" > 0 THEN ("price" - "cost") * "qty" ELSE 0 END) AS profit
  FROM "OrderItem" GROUP BY "orderId"
) s WHERE s."orderId" = o."id";

CREATE INDEX "Order_report_idx" ON "Order"("tenantId", "createdAt")
  INCLUDE ("status", "total", "advance", "payment", "cost", "profit");
