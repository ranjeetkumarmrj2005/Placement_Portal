import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { ApiError } from '@placemd/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

/**
 * Structured domain access-control error serialized safely without leaking
 * stack traces, SQL errors, or existence of unauthorized resources.
 */
export class AccessError extends HttpException {
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super({ code, message }, statusCode);
    this.code = code;
  }
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest>();
    const requestId =
      typeof request.id === 'string'
        ? request.id
        : typeof request.headers['x-request-id'] === 'string'
          ? request.headers['x-request-id']
          : undefined;

    if (exception instanceof AccessError) {
      const body: ApiError = {
        code: exception.code,
        message: exception.message,
        requestId,
      };
      reply.code(exception.getStatus()).send(body);
      return;
    }

    if (exception instanceof ZodError) {
      const body: ApiError = {
        code: 'VALIDATION_ERROR',
        message: 'Request payload failed validation.',
        requestId,
      };
      reply.code(HttpStatus.BAD_REQUEST).send(body);
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();
      const body: ApiError = {
        code:
          typeof raw === 'object' && raw !== null && 'code' in raw
            ? String((raw as { code: unknown }).code)
            : `HTTP_${status}`,
        message:
          status >= 500
            ? 'An unexpected error occurred.'
            : exception.message || 'Request could not be completed.',
        requestId,
      };
      reply.code(status).send(body);
      return;
    }

    // Never expose internal exception messages, stack traces, or SQL details to clients
    request.log?.error({ err: exception, requestId }, 'Unhandled API error');
    const body: ApiError = {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
      requestId,
    };
    reply.code(HttpStatus.INTERNAL_SERVER_ERROR).send(body);
  }
}
