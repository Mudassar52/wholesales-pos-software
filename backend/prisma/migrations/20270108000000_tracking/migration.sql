-- CreateTable
CREATE TABLE "TrackingSession" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "salesmanId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "lastUpdateAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'active',

    CONSTRAINT "TrackingSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrackingLocation" (
    "id" SERIAL NOT NULL,
    "tenantId" TEXT NOT NULL,
    "salesmanId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION NOT NULL,
    "speed" DOUBLE PRECISION,
    "heading" DOUBLE PRECISION,
    "clientAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "meters" DOUBLE PRECISION NOT NULL,
    "segment" INTEGER NOT NULL,
    "shops" TEXT[],

    CONSTRAINT "TrackingLocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TrackingSession_tenantId_salesmanId_startedAt_idx" ON "TrackingSession"("tenantId", "salesmanId", "startedAt");

-- CreateIndex
CREATE INDEX "TrackingSession_status_lastUpdateAt_idx" ON "TrackingSession"("status", "lastUpdateAt");

-- CreateIndex
CREATE UNIQUE INDEX "TrackingSession_tenantId_salesmanId_id_key" ON "TrackingSession"("tenantId", "salesmanId", "id");

-- CreateIndex
CREATE INDEX "TrackingLocation_tenantId_salesmanId_clientAt_id_idx" ON "TrackingLocation"("tenantId", "salesmanId", "clientAt", "id");

-- CreateIndex
CREATE INDEX "TrackingLocation_tenantId_clientAt_idx" ON "TrackingLocation"("tenantId", "clientAt");

-- CreateIndex
CREATE INDEX "TrackingLocation_receivedAt_idx" ON "TrackingLocation"("receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TrackingLocation_sessionId_clientAt_key" ON "TrackingLocation"("sessionId", "clientAt");

-- AddForeignKey
ALTER TABLE "TrackingLocation" ADD CONSTRAINT "TrackingLocation_tenantId_salesmanId_sessionId_fkey" FOREIGN KEY ("tenantId", "salesmanId", "sessionId") REFERENCES "TrackingSession"("tenantId", "salesmanId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TrackingLocation" ADD CONSTRAINT valid_fix CHECK(lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180 AND accuracy > 0 AND accuracy<=50 AND meters>=0 AND (speed IS NULL OR speed BETWEEN 0 AND 70) AND (heading IS NULL OR heading>=0 AND heading<360));
CREATE UNIQUE INDEX one_open_shift ON "TrackingSession" ("tenantId","salesmanId") WHERE status='active';
