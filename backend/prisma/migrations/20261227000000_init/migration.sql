CREATE TABLE "User" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "role" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "tokenVersion" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'Active',
  "phone" TEXT NOT NULL DEFAULT '',
  "cnic" TEXT NOT NULL DEFAULT '',
  "joined" TEXT NOT NULL DEFAULT '',
  "address" TEXT NOT NULL DEFAULT '',
  "city" TEXT NOT NULL DEFAULT '',
  "language" TEXT NOT NULL DEFAULT '',
  "avatar" TEXT,
  "plan" TEXT NOT NULL DEFAULT 'Basic',
  "monthlyFee" INTEGER NOT NULL DEFAULT 0,
  "feeStatus" TEXT NOT NULL DEFAULT 'Unpaid',
  "expiryDate" TEXT NOT NULL DEFAULT '',
  "purchasedOn" TEXT NOT NULL DEFAULT '',
  "paymentMethod" TEXT NOT NULL DEFAULT '',
  "lockedPages" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Product" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "cat" TEXT NOT NULL DEFAULT 'Other',
  "purchase" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "selling" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "wholesale" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "stock" INTEGER NOT NULL DEFAULT 0,
  "threshold" INTEGER NOT NULL DEFAULT 10,
  "ctn" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Shop" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "owner" TEXT NOT NULL DEFAULT '',
  "phone" TEXT NOT NULL DEFAULT '',
  "cnic" TEXT NOT NULL DEFAULT '',
  "address" TEXT NOT NULL DEFAULT '',
  "city" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Shop_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Order" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "code" TEXT NOT NULL,
  "customer" TEXT NOT NULL DEFAULT '',
  "shop" TEXT NOT NULL DEFAULT '',
  "shopId" TEXT,
  "phone" TEXT NOT NULL DEFAULT '',
  "salesman" TEXT NOT NULL DEFAULT '',
  "salesmanId" TEXT,
  "payment" TEXT NOT NULL DEFAULT 'Paid',
  "advance" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "priceMode" TEXT NOT NULL DEFAULT 'retail',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrderItem" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "productId" TEXT,
  "name" TEXT NOT NULL,
  "qty" INTEGER NOT NULL,
  "price" DECIMAL(14,2) NOT NULL,
  "cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "ctn" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UdharEntry" (
  "tenantId" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "shopId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "desc" TEXT NOT NULL DEFAULT '',
  "products" JSONB NOT NULL DEFAULT '[]',
  "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "advance" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "udharAmt" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "relatedEntryId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UdharEntry_pkey" PRIMARY KEY ("tenantId", "id")
);

CREATE TABLE "BusinessSettings" (
  "tenantId" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  CONSTRAINT "BusinessSettings_pkey" PRIMARY KEY ("tenantId")
);

CREATE TABLE "PlatformSettings" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "data" JSONB NOT NULL,
  CONSTRAINT "PlatformSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Category" (
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  CONSTRAINT "Category_pkey" PRIMARY KEY ("tenantId", "name")
);

CREATE TABLE "Supplier" (
  "tenantId" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "contactPerson" TEXT NOT NULL DEFAULT '',
  "phone" TEXT NOT NULL DEFAULT '',
  "email" TEXT NOT NULL DEFAULT '',
  "address" TEXT NOT NULL DEFAULT '',
  "category" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT '',
  "openingBalance" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "Supplier_pkey" PRIMARY KEY ("tenantId", "id")
);

CREATE TABLE "Purchase" (
  "tenantId" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL DEFAULT '',
  "billNo" TEXT NOT NULL DEFAULT '',
  "date" TEXT NOT NULL,
  "items" JSONB NOT NULL DEFAULT '[]',
  "totalAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "Purchase_pkey" PRIMARY KEY ("tenantId", "id")
);

CREATE TABLE "SupplierPayment" (
  "tenantId" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL DEFAULT '',
  "amount" DECIMAL(14,2) NOT NULL,
  "date" TEXT NOT NULL,
  "method" TEXT NOT NULL DEFAULT '',
  "note" TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("tenantId", "id")
);

CREATE TABLE "Expense" (
  "tenantId" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT '',
  "amount" DECIMAL(14,2) NOT NULL,
  "date" TEXT NOT NULL,
  "notes" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "Expense_pkey" PRIMARY KEY ("tenantId", "id")
);

CREATE TABLE "StockReturn" (
  "tenantId" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "qty" INTEGER NOT NULL,
  "date" TEXT NOT NULL,
  "time" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "StockReturn_pkey" PRIMARY KEY ("tenantId", "id")
);

CREATE TABLE "StockLoss" (
  "tenantId" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "qty" INTEGER NOT NULL,
  "reason" TEXT NOT NULL DEFAULT '',
  "note" TEXT NOT NULL DEFAULT '',
  "unitCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "lossValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "date" TEXT NOT NULL,
  "time" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "StockLoss_pkey" PRIMARY KEY ("tenantId", "id")
);

CREATE TABLE "Payment" (
  "id" SERIAL NOT NULL,
  "adminId" TEXT,
  "shop" TEXT NOT NULL,
  "email" TEXT NOT NULL DEFAULT '',
  "plan" TEXT NOT NULL DEFAULT 'Basic',
  "amount" INTEGER NOT NULL,
  "method" TEXT NOT NULL DEFAULT '',
  "month" TEXT NOT NULL DEFAULT '',
  "date" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'Pending',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Booking" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "business" TEXT NOT NULL DEFAULT '',
  "phone" TEXT NOT NULL,
  "city" TEXT NOT NULL DEFAULT '',
  "plan" TEXT NOT NULL DEFAULT '',
  "message" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'new',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

CREATE INDEX "User_tenantId_role_idx" ON "User"("tenantId", "role");

CREATE UNIQUE INDEX "Product_tenantId_name_key" ON "Product"("tenantId", "name");

CREATE INDEX "Shop_tenantId_name_idx" ON "Shop"("tenantId", "name");

CREATE UNIQUE INDEX "Order_tenantId_seq_key" ON "Order"("tenantId", "seq");

CREATE UNIQUE INDEX "Order_tenantId_code_key" ON "Order"("tenantId", "code");

CREATE INDEX "Order_tenantId_createdAt_idx" ON "Order"("tenantId", "createdAt");

CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");

ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Product" ADD CONSTRAINT "Product_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Shop" ADD CONSTRAINT "Shop_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Order" ADD CONSTRAINT "Order_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UdharEntry" ADD CONSTRAINT "UdharEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UdharEntry" ADD CONSTRAINT "UdharEntry_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BusinessSettings" ADD CONSTRAINT "BusinessSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Category" ADD CONSTRAINT "Category_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Expense" ADD CONSTRAINT "Expense_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StockReturn" ADD CONSTRAINT "StockReturn_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StockLoss" ADD CONSTRAINT "StockLoss_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
