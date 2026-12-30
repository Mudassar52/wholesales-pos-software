BEGIN;
CREATE TABLE "CustomerFund" (
 id text NOT NULL, "tenantId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
 "shopId" text NOT NULL REFERENCES "Shop"(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
 kind text NOT NULL CHECK(kind IN ('deposit','refund','use','payment','credit')),
 amount numeric(14,2) NOT NULL CHECK(amount>0), memo text NOT NULL DEFAULT '',
 allocations jsonb NOT NULL DEFAULT '[]', actor text NOT NULL,
 date date NOT NULL, "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("tenantId",id));
CREATE INDEX "CustomerFund_tenantId_shopId_createdAt_idx" ON "CustomerFund"("tenantId","shopId","createdAt");
CREATE TRIGGER protect_books BEFORE INSERT OR UPDATE OR DELETE ON "CustomerFund" FOR EACH ROW EXECUTE FUNCTION protect_books();
CREATE INDEX "UdharEntry_tenantId_relatedEntryId_idx" ON "UdharEntry"("tenantId","relatedEntryId");
CREATE FUNCTION protect_allocated_bill() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.type='udhar' AND EXISTS(SELECT 1 FROM "User" WHERE id=OLD."tenantId")
 AND EXISTS(SELECT 1 FROM "UdharEntry" WHERE "tenantId"=OLD."tenantId" AND "relatedEntryId"=OLD.id AND left(id,5)='fund_')
 AND (TG_OP='DELETE' OR (OLD."shopId",OLD."udharAmt",OLD.advance,OLD.total,OLD.date,OLD.type) IS DISTINCT FROM
 (NEW."shopId",NEW."udharAmt",NEW.advance,NEW.total,NEW.date,NEW.type))
 THEN RAISE EXCEPTION 'Bill has customer allocations' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_allocated_bill BEFORE UPDATE OR DELETE ON "UdharEntry" FOR EACH ROW EXECUTE FUNCTION protect_allocated_bill();
COMMIT;
