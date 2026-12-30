import 'dotenv/config';
import {TrackingModule} from './modules/tracking/tracking.module';
import { DistributionController } from './modules/distribution/distribution.controller';
import { AuditInterceptor, origins } from './auth/browser';
import { PrismaService } from './common/prisma.service';
process.env.TZ ||= 'Asia/Karachi';

import { BadRequestException, Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';
import { CacheService } from './common/cache.service';
import { AllExceptionsFilter, requestContext } from './common/http';
import { rateLimit } from './common/rate-limit';
import { HealthModule } from './modules/health/health.module';
import { AccountingModule } from './modules/accounting/accounting.module';
import { SalesReturnsModule } from './modules/sales-returns/sales-returns.module';
import { AuthModule } from './auth/auth.module';
import { CoreModule } from './common/core.module';
import { RealtimeModule } from './common/realtime';
import { ProductsModule } from './modules/products/products.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { ShopsModule } from './modules/shops/shops.module';
import { SalesmanModule } from './modules/salesmen/salesmen.module';
import { UdharModule } from './modules/udhar/udhar.module';
import { InsightsModule } from './modules/insights/insights.module';
import { SuperAdminModule } from './modules/super-admin/super-admin.module';
import { BookingsModule } from './modules/bookings/bookings.module';
import { SettingsModule } from './modules/settings/settings.module';
import { OrdersModule } from './modules/orders/orders.module';
import { RecordsModule } from './modules/records/records.module';

@Module({
  controllers:[DistributionController],
  imports: [
    CoreModule,
    TrackingModule,
    AuthModule,
    RealtimeModule,
    ProductsModule,
    CategoriesModule,
    ShopsModule,
    SalesmanModule,
    UdharModule,
    InsightsModule,
    SuperAdminModule,
    BookingsModule,
    SettingsModule,
    OrdersModule,
    RecordsModule,
    HealthModule,
    AccountingModule,
    SalesReturnsModule,
  ],
})
class AppModule {}

async function bootstrap() {
  if ((process.env.JWT_SECRET?.length ?? 0) < 32)
    throw new Error('JWT_SECRET must be at least 32 characters.');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing.');

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Real client IP behind a proxy: Nginx on the same machine, or TRUST_PROXY hops (Render).
  app.set('trust proxy', process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : 'loopback');
  app.use(requestContext);
  app.use((req: any, res: any, next: any) => {
    res.setHeader('Cache-Control', 'no-store');
    if(process.env.NODE_ENV==='production' && /^\/tracking(?:\/|$)/i.test(req.path) && !req.secure)
      return res.status(403).json({message:'HTTPS required'});
    const origin = req.headers.origin;
    if (
      (origin && !origins.includes(origin)) ||
      (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
        (origin || req.headers.cookie) &&
        req.headers['x-pos'] !== '1')
    )
      return res.status(403).json({ message: 'Invalid request origin or CSRF header' });
    next();
  });
  app.useGlobalInterceptors(new AuditInterceptor(app.get(PrismaService)));
  app.use(compression()); // large ledgers shrink by about 90%
  // Swagger needs inline scripts, so the CSP is left off only while it is enabled.
  app.use(helmet({ contentSecurityPolicy: process.env.SWAGGER_ENABLED === 'true' ? false : undefined }));
  app.use(rateLimit(app.get(CacheService), Number(process.env.RATE_LIMIT_PER_MINUTE) || 1200));
  app.useBodyParser('json', { limit: '5mb' }); // logos and avatars are data URLs
  app.enableCors({ credentials: true, origin: origins, exposedHeaders: ['X-Request-Id'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      exceptionFactory: (errors) => {
        const flat = (list: typeof errors): string[] =>
          list.flatMap((e) => [...Object.values(e.constraints ?? {}), ...flat(e.children ?? [])]);
        return new BadRequestException(flat(errors).join(', '));
      },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();

  if (process.env.SWAGGER_ENABLED === 'true') {
    const config = new DocumentBuilder()
      .setTitle('Wholesale POS API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  }
  await app.listen(Number(process.env.PORT) || 3000, process.env.HOST || '127.0.0.1');
}
bootstrap();
