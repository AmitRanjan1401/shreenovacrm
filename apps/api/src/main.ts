import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { Request, Response, NextFunction } from 'express';
import { CrmController } from './crm.js';

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: Number(process.env.API_REQUEST_LIMIT ?? 120) }])],
  controllers: [CrmController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const { json } = await import('express');
  app.use(helmet({ contentSecurityPolicy: process.env.SWAGGER_ENABLED === 'true' ? false : undefined }));
  app.use(cookieParser());
  app.use(json({ limit: '64kb' }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
        (req.get('x-nova-request') !== 'workspace' || req.get('origin') !== process.env.WEB_ORIGIN)) {
      return res.status(403).json({ message: 'Request origin rejected' });
    }
    next();
  });
  app.setGlobalPrefix('api');
  if (process.env.SWAGGER_ENABLED === 'true') {
    const config = new DocumentBuilder().setTitle('ShreeNovaTech CRM').setVersion('0.1').addCookieAuth('nova_session').build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));
  }
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 4000), process.env.API_HOST ?? '127.0.0.1');
}

void bootstrap();
