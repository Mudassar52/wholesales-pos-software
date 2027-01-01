BEGIN;
-- Revision metadata only. Order item changes already update their parent via
-- refresh_order_totals. Explicitly cover the old parent on moves as well.
CREATE TABLE "AccountRevision" (
 "tenantId" text NOT NULL, kind text NOT NULL, account text NOT NULL,
 revision bigint NOT NULL, PRIMARY KEY ("tenantId",kind,account)
);
CREATE FUNCTION pos_account_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 source text;
 projection text;
BEGIN
 IF TG_TABLE_NAME='OrderItem' THEN
   projection := 'SELECT o."tenantId", o."shopId" account FROM %I c JOIN "Order" o ON o.id=c."orderId"';
 ELSE
   projection := 'SELECT "tenantId", '||quote_ident(TG_ARGV[1])||' account FROM %I';
 END IF;
 source := CASE TG_OP
   WHEN 'DELETE' THEN format(projection,'previous_rows')
   WHEN 'INSERT' THEN format(projection,'current_rows')
   ELSE format(projection,'previous_rows')||' UNION ALL '||format(projection,'current_rows')
 END;
 EXECUTE 'INSERT INTO "AccountRevision" ("tenantId",kind,account,revision)
   SELECT DISTINCT "tenantId",$1::text,account,txid_current() FROM ('||source||') changed
   WHERE account IS NOT NULL ORDER BY 1,3
   ON CONFLICT ("tenantId",kind,account) DO UPDATE SET revision=excluded.revision
   WHERE "AccountRevision".revision<>excluded.revision' USING TG_ARGV[0];
 RETURN NULL;
END $$;
DO $$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('Order','customer','shopId'),('UdharEntry','customer','shopId'),
 ('CustomerFund','customer','shopId'),('SalesReturn','customer','shopId'),
 ('Supplier','supplier','id'),('Purchase','supplier','supplierId'),
 ('SupplierPayment','supplier','supplierId')
 ) AS x(tbl,kind,col)
 LOOP
   EXECUTE format('CREATE TRIGGER account_insert AFTER INSERT ON %I REFERENCING NEW TABLE AS current_rows FOR EACH STATEMENT EXECUTE FUNCTION pos_account_change(%L,%L)',r.tbl,r.kind,r.col);
   EXECUTE format('CREATE TRIGGER account_delete AFTER DELETE ON %I REFERENCING OLD TABLE AS previous_rows FOR EACH STATEMENT EXECUTE FUNCTION pos_account_change(%L,%L)',r.tbl,r.kind,r.col);
   EXECUTE format('CREATE TRIGGER account_update AFTER UPDATE ON %I REFERENCING NEW TABLE AS current_rows OLD TABLE AS previous_rows FOR EACH STATEMENT EXECUTE FUNCTION pos_account_change(%L,%L)',r.tbl,r.kind,r.col);
 END LOOP;
END $$;
CREATE TRIGGER account_old_order AFTER UPDATE ON "OrderItem" REFERENCING OLD TABLE AS previous_rows NEW TABLE AS current_rows FOR EACH STATEMENT EXECUTE FUNCTION pos_account_change('customer','shopId');
COMMIT;
