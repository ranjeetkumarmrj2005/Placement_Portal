import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Res,
} from '@nestjs/common';
import type {
  LivenessResponse,
  ReadinessResponse,
} from '@placemd/contracts';
import { checkDatabaseHealth, type DatabaseClient } from '@placemd/db';
import type { FastifyReply } from 'fastify';
import { Public } from './auth/decorators.js';
import type { ApiEnv } from './env.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from './tokens.js';

export { API_ENV_TOKEN, DB_CLIENT_TOKEN };

@Controller('health')
export class HealthController {
  constructor(
    @Inject(API_ENV_TOKEN) private readonly env: ApiEnv,
    @Inject(DB_CLIENT_TOKEN) private readonly dbClient: DatabaseClient | null,
  ) {}

  @Public()
  @Get('live')
  @HttpCode(HttpStatus.OK)
  getLive(): LivenessResponse {
    return {
      status: 'ok',
      service: 'api',
      mode: this.env.APP_MODE,
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  async getReady(
    @Res({ passthrough: true }) reply: Pick<FastifyReply, 'code'>,
  ): Promise<ReadinessResponse> {
    if (!this.dbClient) {
      reply.code(HttpStatus.SERVICE_UNAVAILABLE);
      return {
        status: 'degraded',
        service: 'api',
        mode: this.env.APP_MODE,
        checks: {
          database: {
            status: 'unavailable',
            detail: 'APP_DATABASE_URL is not configured.',
          },
        },
        timestamp: new Date().toISOString(),
      };
    }

    const dbHealth = await checkDatabaseHealth(this.dbClient.db);
    reply.code(dbHealth.ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return {
      status: dbHealth.ok ? 'ready' : 'degraded',
      service: 'api',
      mode: this.env.APP_MODE,
      checks: {
        database: {
          status: dbHealth.ok ? 'ok' : 'unavailable',
          latencyMs: dbHealth.latencyMs,
          serverTime: dbHealth.serverTime,
          detail: dbHealth.detail,
        },
      },
      timestamp: new Date().toISOString(),
    };
  }
}
