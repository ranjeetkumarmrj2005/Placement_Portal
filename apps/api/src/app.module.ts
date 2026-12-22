import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { LOG_REDACTION_PATHS } from '@placemd/contracts';
import { createDatabaseClient, type DatabaseClient } from '@placemd/db';
import { LoggerModule } from 'nestjs-pino';
import { AccessGuard } from './auth/access.guard.js';
import { AuthModule } from './auth/auth.module.js';
import { DrivesModule } from './drives/drives.module.js';
import { EligibilityModule } from './eligibility/eligibility.module.js';
import { ApiExceptionFilter } from './auth/errors.js';
import { loadApiEnv } from './env.js';
import { HealthController } from './health.controller.js';
import { RecordsModule } from './records/records.module.js';
import { RegisterSyncModule } from './register-sync/register-sync.module.js';
import { RegistrationsModule } from './registrations/registrations.module.js';
import { ResumesModule } from './resumes/resumes.module.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from './tokens.js';

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '.env'],
      validate: (raw) => loadApiEnv(raw as NodeJS.ProcessEnv),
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
    AuthModule,
    RegistrationsModule,
    RecordsModule,
    ResumesModule,
    DrivesModule,
    EligibilityModule,
    RegisterSyncModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: API_ENV_TOKEN,
      useFactory: () => loadApiEnv(process.env),
    },
    {
      provide: DB_CLIENT_TOKEN,
      useFactory: () => {
        const env = loadApiEnv(process.env);
        if (!env.APP_DATABASE_URL) return null;
        return createDatabaseClient(env.APP_DATABASE_URL);
      },
    },
    {
      provide: APP_GUARD,
      useClass: AccessGuard,
    },
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
  ],
  exports: [API_ENV_TOKEN, DB_CLIENT_TOKEN],
})
export class AppModule implements OnApplicationShutdown {
  constructor(
    @Inject(DB_CLIENT_TOKEN) private readonly dbClient: DatabaseClient | null,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.dbClient) {
      await this.dbClient.pool.end();
    }
  }
}
