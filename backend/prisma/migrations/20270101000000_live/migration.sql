BEGIN;
SET LOCAL DateStyle='ISO, DMY';
ALTER TABLE "Shop" ADD latitude float8, ADD longitude float8, ADD "locationAccuracy" float8,
 ADD "locationSavedAt" timestamp(3), ADD "locationSource" text, ADD "locationStatus" text NOT NULL DEFAULT 'missing',
 ADD radius integer NOT NULL DEFAULT 100 CHECK(radius BETWEEN 25 AND 2000),
 ADD CHECK ((num_nonnulls(latitude,longitude,"locationAccuracy","locationSavedAt","locationSource")=0 AND "locationStatus"='missing')
 OR (num_nonnulls(latitude,longitude,"locationAccuracy","locationSavedAt","locationSource")=5 AND "locationStatus"='saved'
 AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 AND "locationAccuracy">0 AND "locationAccuracy"<=25));
CREATE FUNCTION lock_pin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.latitude IS NOT NULL AND (NEW.latitude,NEW.longitude,NEW."locationAccuracy",NEW."locationSavedAt",NEW."locationSource",NEW."locationStatus")
 IS DISTINCT FROM (OLD.latitude,OLD.longitude,OLD."locationAccuracy",OLD."locationSavedAt",OLD."locationSource",OLD."locationStatus") THEN
 RAISE EXCEPTION 'Customer Location Already Saved'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_pin BEFORE UPDATE ON "Shop" FOR EACH ROW EXECUTE FUNCTION lock_pin();
ALTER TABLE "StockReturn" ADD "unitCost" numeric(14,2);
CREATE TABLE "Audit" (id serial PRIMARY KEY, tenant text NOT NULL, actor text NOT NULL, action text NOT NULL, details text NOT NULL, stamp timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL);
CREATE INDEX "Audit_tenant_id_idx" ON "Audit"(tenant,id);
CREATE TABLE "Journal" ("tenantId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE, id text NOT NULL, date date NOT NULL, dr text NOT NULL, cr text NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount>0 AND dr<>cr), memo text NOT NULL, actor text NOT NULL, PRIMARY KEY("tenantId",id));
CREATE TABLE "Closing" ("tenantId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE, date date NOT NULL, actor text NOT NULL, PRIMARY KEY("tenantId",date));
CREATE FUNCTION business_date(v text) RETURNS date LANGUAGE plpgsql AS $$
BEGIN
 IF trim(v)='' THEN RETURN NULL; END IF;
 IF v !~ '^(\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{4}|\d{1,2} [A-Za-z]+ \d{4})$' THEN RAISE EXCEPTION 'Review invalid business date %',v; END IF;
 RETURN v::date;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['UdharEntry','Purchase','SupplierPayment','Expense','StockReturn','StockLoss','Payment'] LOOP
 EXECUTE format('ALTER TABLE %I ALTER COLUMN date TYPE date USING business_date(date)',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['expiryDate','joined','purchasedOn'] LOOP
 EXECUTE format('ALTER TABLE "User" ALTER COLUMN %1$I DROP DEFAULT, ALTER COLUMN %1$I DROP NOT NULL, ALTER COLUMN %1$I TYPE date USING business_date(%1$I)',t);
 END LOOP;
END $$;
DROP FUNCTION business_date(text);
CREATE FUNCTION protect_books() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE tenant text; cutoff date; rowdata jsonb; d date;
BEGIN
 tenant:=coalesce(NEW."tenantId",OLD."tenantId");
 PERFORM pg_advisory_xact_lock(hashtext(tenant));
 SELECT max(date) INTO cutoff FROM "Closing" WHERE "tenantId"=tenant;
 IF cutoff IS NOT NULL AND EXISTS(SELECT 1 FROM "User" WHERE id=tenant) THEN
 FOREACH rowdata IN ARRAY ARRAY[to_jsonb(OLD),to_jsonb(NEW)] LOOP
 IF rowdata IS NULL THEN CONTINUE; END IF;
 IF TG_TABLE_NAME='Supplier' THEN
 IF coalesce(OLD."openingBalance",0)=coalesce(NEW."openingBalance",0) THEN CONTINUE; END IF;
 ELSIF TG_TABLE_NAME='BusinessSettings' THEN
 IF (coalesce(OLD.data->>'openingCash','0'),coalesce(OLD.data->>'openingStock','0')) IS NOT DISTINCT FROM (coalesce(NEW.data->>'openingCash','0'),coalesce(NEW.data->>'openingStock','0')) THEN CONTINUE; END IF;
 ELSE
 d:=coalesce((rowdata->>'date')::date,((rowdata->>'createdAt')::timestamp AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Karachi')::date);
 IF d>cutoff THEN CONTINUE; END IF;
 END IF;
 RAISE EXCEPTION 'Closed financial period' USING ERRCODE='23514';
 END LOOP;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['Order','UdharEntry','Purchase','SupplierPayment','Expense','StockReturn','StockLoss','SalesReturn','Journal','Supplier','BusinessSettings'] LOOP
 EXECUTE format('CREATE TRIGGER protect_books BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION protect_books()',t);
 END LOOP;
END $$;
COMMIT;
