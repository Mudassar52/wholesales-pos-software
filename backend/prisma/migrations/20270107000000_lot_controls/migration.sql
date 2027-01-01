-- Keep existing batch balances. Restrict sales and targeted expiry postings.
CREATE OR REPLACE FUNCTION pos_stock_post() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 p "Product"%ROWTYPE; initial int:=0; change int; remaining int; used int; r record;
 source text:=coalesce(nullif(current_setting('pos.reason',true),''),'Manual adjustment');
 doc text:=nullif(current_setting('pos.ref',true),'');
 mainqty int;
 wh text:=coalesce(nullif(current_setting('pos.dispose_wh',true),''),'main');
 waste text:=nullif(current_setting('pos.dispose_batch',true),'');
 selling boolean:=coalesce(current_setting('pos.sale',true),'')='yes';
BEGIN
 IF TG_OP='DELETE' THEN p:=OLD; initial:=OLD.stock; p.stock:=0; source:='Product removed';
 ELSE p:=NEW;
 IF TG_OP='INSERT' THEN source:='Opening stock'; ELSE initial:=OLD.stock; END IF;
 END IF;
 change:=p.stock-initial;
 IF change=0 AND TG_OP='UPDATE' THEN RETURN NULL; END IF;
 SELECT coalesce(sum(qty),0) INTO mainqty FROM "Lot" WHERE "tenantId"=p."tenantId" AND "productId"=p.id AND warehouse=wh;
 IF change>0 THEN
 INSERT INTO "Lot" ("tenantId","productId",warehouse,batch,qty) VALUES(p."tenantId",p.id,'main','',change)
 ON CONFLICT ("tenantId","productId",warehouse,batch) DO UPDATE SET qty="Lot".qty+excluded.qty;
 ELSIF change<0 THEN
 remaining:=-change;
 FOR r IN SELECT * FROM "Lot" WHERE "tenantId"=p."tenantId" AND "productId"=p.id AND warehouse=wh AND qty>0
 AND (waste IS NULL OR (batch=waste AND expiry < (now() AT TIME ZONE 'Asia/Karachi')::date))
 AND (NOT coalesce(current_setting('pos.return_loss',true)='yes',false) OR batch='')
 AND (NOT selling OR expiry IS NULL OR expiry >= (now() AT TIME ZONE 'Asia/Karachi')::date)
 ORDER BY expiry NULLS LAST,batch FOR UPDATE LOOP
 used:=least(r.qty,remaining);
 UPDATE "Lot" SET qty=qty-used WHERE "tenantId"=p."tenantId" AND "productId"=p.id AND warehouse=wh AND batch=r.batch;
 remaining:=remaining-used; EXIT WHEN remaining=0;
 END LOOP;
 IF remaining>0 THEN RAISE EXCEPTION 'Insufficient main warehouse stock'; END IF;
 END IF;
 INSERT INTO "StockMove" ("tenantId","productId",name,previous,current,actor,reason,ref,warehouse)
 VALUES(p."tenantId",p.id,p.name,mainqty,mainqty+change,coalesce(nullif(current_setting('pos.actor',true),''),'System'),source,coalesce(doc,p.id),wh);
 IF TG_OP='DELETE' THEN
 DELETE FROM "Lot" WHERE "tenantId"=p."tenantId" AND "productId"=p.id;
 DELETE FROM "Barcode" WHERE "tenantId"=p."tenantId" AND "productId"=p.id;
 END IF;
 RETURN NULL;
END $$;

CREATE INDEX "Lot_available" ON "Lot" ("productId",warehouse,expiry) WHERE qty>0;
CREATE INDEX "Operation_reference" ON "Operation" ("tenantId",subject,kind,stamp);
