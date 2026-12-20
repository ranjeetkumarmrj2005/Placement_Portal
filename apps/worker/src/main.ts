import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  buildSafePgBossConfig,
  checkDatabaseHealth,
  createDatabaseClient,
} from '@placemd/db';
import { Logger } from 'nestjs-pino';
import { loadWorkerEnv } from './env.js';
import { WorkerModule } from './worker.module.js';

/**
 * Worker shell (Task 3.2).
 * Queue consumers, pg-boss migration under `portal_migrator`, and email/reconciliation
 * workers are intentionally deferred to Stages 3.3, 5.4, and 7.3.
 */
async function bootstrap(): Promise<void> {
  const env = loadWorkerEnv(process.env);
  const isCheckOnly = process.argv.includes('--check');

  const app = await NestFactory.createApplicationContext(WorkerModule, {
    bufferLogs: true,
  });
  const logger = app.get(Logger);
  app.useLogger(logger);
  app.enableShutdownHooks();

  if (env.WORKER_DATABASE_URL) {
    const dbClient = createDatabaseClient(env.WORKER_DATABASE_URL);
    const dbHealth = await checkDatabaseHealth(dbClient.db);
    const bossConfig = buildSafePgBossConfig(
      'portal_worker',
      env.WORKER_DATABASE_URL,
      env.PGBOSS_SCHEMA,
    );
    logger.log(
      `Worker DB probe ok=${dbHealth.ok} latencyMs=${dbHealth.latencyMs} pgBossMigrate=${bossConfig.migrate} pgBossSupervise=${bossConfig.supervise}`,
    );
    await dbClient.pool.end();
  } else {
    logger.warn(
      'WORKER_DATABASE_URL is not configured; worker shell booted in idle check mode.',
    );
  }

  logger.log(`Worker shell initialized (mode=${env.APP_MODE})`);

  if (isCheckOnly) {
    await app.close();
  }
}

void bootstrap();
