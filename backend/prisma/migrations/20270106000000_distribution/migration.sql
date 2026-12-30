-- CreateTable
CREATE TABLE "Operation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "qty" INTEGER NOT NULL DEFAULT 0,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "stamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Operation_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "StockMove" (
    "id" SERIAL NOT NULL,
    "tenantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "warehouse" TEXT NOT NULL DEFAULT 'main',
    "previous" INTEGER NOT NULL,
    "current" INTEGER NOT NULL,
    "actor" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "stamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMove_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lot" (
    "tenantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "warehouse" TEXT NOT NULL,
    "batch" TEXT NOT NULL,
    "expiry" DATE,
    "warn" INTEGER NOT NULL DEFAULT 30,
    "qty" INTEGER NOT NULL,

    CONSTRAINT "Lot_pkey" PRIMARY KEY ("tenantId","productId","warehouse","batch")
);

-- CreateTable
CREATE TABLE "Barcode" (
    "tenantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "size" INTEGER NOT NULL,

    CONSTRAINT "Barcode_pkey" PRIMARY KEY ("tenantId","code")
);

-- CreateTable
CREATE TABLE "CreditPolicy" (
    "tenantId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "ceiling" DECIMAL(14,2) NOT NULL,
    "days" INTEGER NOT NULL,

    CONSTRAINT "CreditPolicy_pkey" PRIMARY KEY ("tenantId","shopId")
);

-- CreateTable
CREATE TABLE "ChangeLog" (
    "id" SERIAL NOT NULL,
    "tenantId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "stamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Operation_tenantId_kind_ref_idx" ON "Operation"("tenantId", "kind", "ref");

-- CreateIndex
CREATE INDEX "Operation_tenantId_subject_stamp_idx" ON "Operation"("tenantId", "subject", "stamp");

-- CreateIndex
CREATE INDEX "Operation_tenantId_stamp_idx" ON "Operation"("tenantId", "stamp");

-- CreateIndex
CREATE INDEX "StockMove_tenantId_productId_id_idx" ON "StockMove"("tenantId", "productId", "id");

-- CreateIndex
CREATE INDEX "StockMove_tenantId_id_idx" ON "StockMove"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Lot_tenantId_expiry_idx" ON "Lot"("tenantId", "expiry");

-- CreateIndex
CREATE UNIQUE INDEX "Barcode_tenantId_productId_unit_key" ON "Barcode"("tenantId", "productId", "unit");

-- CreateIndex
CREATE INDEX "ChangeLog_tenantId_id_idx" ON "ChangeLog"("tenantId", "id");


ALTER TABLE "Lot" ADD CHECK(qty >= 0);
ALTER TABLE "Barcode" ADD CHECK(size > 0);
CREATE UNIQUE INDEX single_issue ON "Operation" ("tenantId",ref) WHERE kind='Issue';
CREATE UNIQUE INDEX one_close ON "Operation" ("tenantId",ref) WHERE kind='Close';
CREATE UNIQUE INDEX unique_name ON "Operation" ("tenantId",kind,lower(ref)) WHERE kind IN ('Warehouse','Bank');
CREATE INDEX shop_debt ON "UdharEntry" ("tenantId","shopId","date");
INSERT INTO "Lot" ("tenantId","productId",warehouse,batch,qty)
SELECT "tenantId",id,'main','',stock FROM "Product" WHERE stock>0;
INSERT INTO "StockMove" ("tenantId","productId",name,previous,current,actor,reason,ref)
SELECT "tenantId",id,name,0,stock,'Migration','Opening at upgrade',id FROM "Product";
CREATE FUNCTION pos_stock_post() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 p "Product"%ROWTYPE; initial int:=0; change int; remaining int; used int; r record;
 source text:=coalesce(nullif(current_setting('pos.reason',true),''),'Manual adjustment');
 doc text:=nullif(current_setting('pos.ref',true),'');
 mainqty int;
BEGIN
 IF TG_OP='DELETE' THEN p:=OLD; initial:=OLD.stock; p.stock:=0; source:='Product removed';
 ELSE p:=NEW;
 IF TG_OP='INSERT' THEN source:='Opening stock'; ELSE initial:=OLD.stock; END IF;
 END IF;
 change:=p.stock-initial;
 IF change=0 AND TG_OP='UPDATE' THEN RETURN NULL; END IF;
 SELECT coalesce(sum(qty),0) INTO mainqty FROM "Lot" WHERE "tenantId"=p."tenantId" AND "productId"=p.id AND warehouse='main';
 IF change>0 THEN
 INSERT INTO "Lot" ("tenantId","productId",warehouse,batch,qty) VALUES(p."tenantId",p.id,'main','',change)
 ON CONFLICT ("tenantId","productId",warehouse,batch) DO UPDATE SET qty="Lot".qty+excluded.qty;
 ELSIF change<0 THEN
 remaining:=-change;
 FOR r IN SELECT * FROM "Lot" WHERE "tenantId"=p."tenantId" AND "productId"=p.id AND warehouse='main' AND qty>0
 ORDER BY expiry NULLS LAST,batch FOR UPDATE LOOP
 used:=least(r.qty,remaining);
 UPDATE "Lot" SET qty=qty-used WHERE "tenantId"=p."tenantId" AND "productId"=p.id AND warehouse='main' AND batch=r.batch;
 remaining:=remaining-used; EXIT WHEN remaining=0;
 END LOOP;
 IF remaining>0 THEN RAISE EXCEPTION 'Insufficient main warehouse stock'; END IF;
 END IF;
 INSERT INTO "StockMove" ("tenantId","productId",name,previous,current,actor,reason,ref)
 VALUES(p."tenantId",p.id,p.name,mainqty,mainqty+change,coalesce(nullif(current_setting('pos.actor',true),''),'System'),source,coalesce(doc,p.id));
 IF TG_OP='DELETE' THEN
 DELETE FROM "Lot" WHERE "tenantId"=p."tenantId" AND "productId"=p.id;
 DELETE FROM "Barcode" WHERE "tenantId"=p."tenantId" AND "productId"=p.id;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER stock_ledger AFTER INSERT OR DELETE OR UPDATE OF stock ON "Product" FOR EACH ROW EXECUTE FUNCTION pos_stock_post();

CREATE FUNCTION pos_credit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cap numeric; debt numeric;
BEGIN
 IF NEW.type <> 'udhar' OR NEW."udharAmt"<=0 OR left(NEW.id,8)='opening_' OR NEW.products->0->>'ctn'='OLD_UDHAR' THEN RETURN NULL; END IF;
 SELECT ceiling INTO cap FROM "CreditPolicy" WHERE "tenantId"=NEW."tenantId" AND "shopId"=NEW."shopId" FOR UPDATE;
 IF FOUND AND (TG_OP='INSERT' OR NEW."udharAmt">OLD."udharAmt" OR NEW."shopId"<>OLD."shopId") THEN
 SELECT sum("udharAmt") INTO debt FROM "UdharEntry" WHERE "tenantId"=NEW."tenantId" AND "shopId"=NEW."shopId";
 IF debt>cap AND coalesce(current_setting('pos.override',true),'')='' THEN RAISE EXCEPTION 'Customer credit limit exceeded'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER enforce_credit AFTER INSERT OR UPDATE ON "UdharEntry" FOR EACH ROW EXECUTE FUNCTION pos_credit();

CREATE FUNCTION pos_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 excluded_fields text[]:=ARRAY['passwordHash','avatar','tokenVersion','cnic','latitude','longitude','locationAccuracy'];
 a jsonb:=to_jsonb(OLD)-excluded_fields; b jsonb:=to_jsonb(NEW)-excluded_fields; x jsonb:=coalesce(b,a);
 k text:=x->>'tenantId';
BEGIN
 IF a IS NOT DISTINCT FROM b THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='User' THEN k:=coalesce(k,x->>'id'); END IF;
 IF TG_TABLE_NAME='OrderItem' THEN SELECT "tenantId" INTO k FROM "Order" WHERE id=x->>'orderId'; END IF;
 IF k IS NULL THEN RETURN NULL; END IF;
 INSERT INTO "ChangeLog" ("tenantId",actor,entity,action,ref,before,after)
 VALUES(k,coalesce(nullif(current_setting('pos.actor',true),''),'System'),TG_TABLE_NAME,TG_OP,coalesce(x->>'id',x->>'shopId',x->>'code',''),a,b);
 RETURN NULL;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['User','Order','OrderItem','Product','Shop','Supplier','Purchase','SupplierPayment','Expense','CustomerFund','StockLoss','StockReturn','SalesReturn','Journal','UdharEntry','Operation','Barcode','CreditPolicy'] LOOP
 EXECUTE format('CREATE TRIGGER pos_audit AFTER INSERT OR DELETE OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION pos_snapshot()',t);
 END LOOP;
END $$;
CREATE FUNCTION pos_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Immutable history'; END $$;
CREATE TRIGGER keep_changes BEFORE UPDATE OR DELETE ON "ChangeLog" FOR EACH ROW EXECUTE FUNCTION pos_immutable();
CREATE TRIGGER keep_moves BEFORE UPDATE OR DELETE ON "StockMove" FOR EACH ROW EXECUTE FUNCTION pos_immutable();
CREATE TRIGGER keep_ops BEFORE UPDATE OR DELETE ON "Operation" FOR EACH ROW EXECUTE FUNCTION pos_immutable();

-- Cash legs of the same source records used by AccountingService.
CREATE VIEW pos_cash AS
SELECT "tenantId",id AS ref,'Sale' AS kind,"createdAt" AS stamp,
 CASE WHEN payment='Udaar' THEN advance ELSE total END AS value FROM "Order" WHERE status<>'cancelled'
UNION ALL SELECT "tenantId",id,'Customer '||kind,"createdAt",CASE WHEN kind='refund' THEN -amount ELSE amount END
 FROM "CustomerFund" WHERE kind IN ('deposit','refund','payment')
UNION ALL SELECT "tenantId",id,'Credit '||type,"createdAt",CASE WHEN type='payment' THEN -"udharAmt" ELSE advance END
 FROM "UdharEntry" WHERE left(id,5) NOT IN ('sync_','fund_') AND left(id,4)<>'ret_'
UNION ALL SELECT "tenantId",id,'Sales return',"createdAt",-"cashRefund" FROM "SalesReturn"
UNION ALL SELECT "tenantId",id,'Purchase',date::timestamp-interval '5 hours',-"paidAmount" FROM "Purchase"
UNION ALL SELECT "tenantId",id,'Supplier '||kind,date::timestamp-interval '5 hours',-amount FROM "SupplierPayment" WHERE kind IN ('payment','advance')
UNION ALL SELECT "tenantId",id,'Expense',date::timestamp-interval '5 hours',-amount FROM "Expense"
UNION ALL SELECT "tenantId",id,'Journal',date::timestamp-interval '5 hours',CASE WHEN dr='cash' THEN amount ELSE -amount END
 FROM "Journal" WHERE dr='cash' OR cr='cash';
