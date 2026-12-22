import 'reflect-metadata';
import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { registerPrivateCachePolicy } from './auth/cache-policy.js';
import { registerPdfBodyParser } from './drives/pdf-storage.service.js';
import { loadApiEnv } from './env.js';
import { registerXlsxBodyParser } from './excel/excel-limits.js';

async function bootstrap(): Promise<void> {
  const env = loadApiEnv(process.env);

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      bodyLimit: 1024 * 1024, // 1 MiB default JSON cap; multipart limits configured per route in Task 5.2
      trustProxy: false,
    }),
    { bufferLogs: true },
  );

  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();

  await app.register(fastifyHelmet, {
    contentSecurityPolicy: false,
  });
  await app.register(fastifyCookie);
  await app.register(fastifyCors, {
    origin: [...env.allowedOrigins],
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'X-CSRF-Token',
      'X-Request-Id',
      'X-Document-Meta',
      'X-Eligibility-Meta',
    ],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  registerPdfBodyParser(app.getHttpAdapter().getInstance());
  registerXlsxBodyParser(app.getHttpAdapter().getInstance(), env.excelUploadLimits.maxFileBytes);
  registerPrivateCachePolicy(app.getHttpAdapter().getInstance());

  await app.listen(env.API_PORT, env.API_HOST);
  const logger = app.get(Logger);
  logger.log(
    `API listening on http://${env.API_HOST}:${env.API_PORT}/api (mode=${env.APP_MODE}, devAuth=${env.ENABLE_DEV_AUTH}, cookieSecure=${env.cookieSecure})`,
  );
  if (env.APP_MODE === 'demo' && !env.cookieSecure) {
    logger.warn('Loopback demo mode running without Secure cookie flag — forbidden in staging/production.');
  }
}

void bootstrap();
