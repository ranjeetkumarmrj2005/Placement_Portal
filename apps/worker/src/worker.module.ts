import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LOG_REDACTION_PATHS } from '@placemd/contracts';
import { LoggerModule } from 'nestjs-pino';
import { loadWorkerEnv } from './env.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '.env'],
      validate: (raw) => loadWorkerEnv(raw as NodeJS.ProcessEnv),
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        redact: {
          paths: [...LOG_REDACTION_PATHS],
          censor: '[REDACTED]',
        },
      },
    }),
  ],
})
export class WorkerModule {}
