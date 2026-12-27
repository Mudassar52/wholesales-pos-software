import 'dotenv/config';
process.env.TZ ||= 'Asia/Karachi';

import { ArgumentsHost, BadRequestException, Catch, Module, ValidationPipe } from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { AuthModule } from './auth/auth.module';
import { CoreModule } from './common/core';
import { RealtimeModule } from './common/realtime';
import { CatalogModule } from './modules/catalog';
import { InsightsModule } from './modules/insights';
import { OrdersModule } from './modules/orders';
import { PlatformModule } from './modules/platform';
import { RecordsModule } from './modules/records';

@Module({
  imports: [
    CoreModule, AuthModule, RealtimeModule, CatalogModule, OrdersModule,
    RecordsModule, InsightsModule, PlatformModule,
  ],
})
class AppModule {}

@Catch(Prisma.PrismaClientKnownRequestError)
class DatabaseErrorFilter extends BaseExceptionFilter {
  catch(e: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const known: Record<string, [number, string]> = {
      P2002: [409, 'Yeh record (email ya naam) pehle se maujood hai.'],
      P2025: [404, 'Record nahi mila.'],
      P2003: [400, 'Related record nahi mila.'],
    };
    const hit = known[e.code];
    if (!hit) return super.catch(e, host);
    host.switchToHttp().getResponse().status(hit[0]).json({ statusCode: hit[0], message: hit[1] });
  }
}

async function bootstrap() {
  if ((process.env.JWT_SECRET?.length ?? 0) < 32) throw new Error('JWT_SECRET must be at least 32 characters.');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing.');

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Real client IP behind a proxy: Nginx on the same machine, or TRUST_PROXY hops (Render).
  app.set('trust proxy', process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : 'loopback');
  app.useBodyParser('json', { limit: '5mb' }); // logos and avatars are data URLs
  app.enableCors({ origin: (process.env.CORS_ORIGIN || '').split(',') });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
    exceptionFactory: (errors) => {
      const flat = (list: typeof errors): string[] =>
        list.flatMap((e) => [...Object.values(e.constraints ?? {}), ...flat(e.children ?? [])]);
      return new BadRequestException(flat(errors).join(', '));
    },
  }));
  app.useGlobalFilters(new DatabaseErrorFilter(app.get(HttpAdapterHost).httpAdapter));
  app.enableShutdownHooks();

  if (process.env.SWAGGER_ENABLED === 'true') {
    const config = new DocumentBuilder().setTitle('Wholesale POS API').setVersion('1.0').addBearerAuth().build();
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  }
  await app.listen(Number(process.env.PORT) || 3000, process.env.HOST || '127.0.0.1');
}
bootstrap();
