import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  PipeTransform,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import { ZodError, ZodType } from 'zod';

export class DomainError extends Error {
  constructor(
    message: string,
    readonly status = HttpStatus.BAD_REQUEST,
    readonly code = 'about:blank',
    readonly errorCode?: string,
  ) {
    super(message);
  }
}

export function domainProblem(errorCode: string, message: string, status: number): DomainError {
  return new DomainError(
    message,
    status,
    `https://kommex.local/problems/${errorCode.toLowerCase().replaceAll('_', '-')}`,
    errorCode,
  );
}

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodType) {}

  transform(value: unknown): unknown {
    return this.schema.parse(value);
  }
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.adapterHost;
    const context = host.switchToHttp();
    const request = context.getRequest<{
      url: string;
      requestId?: string;
      headers?: { 'x-request-id'?: string };
    }>();
    const requestId =
      request.requestId ??
      (typeof request.headers?.['x-request-id'] === 'string'
        ? request.headers['x-request-id']
        : undefined) ??
      randomUUID();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let title = 'Internal Server Error';
    let detail = 'An unexpected error occurred';
    let type = 'about:blank';
    let errorCode: string | undefined;
    let errors: Record<string, string[]> | undefined;

    if (exception instanceof ZodError) {
      status = HttpStatus.BAD_REQUEST;
      title = 'Validation failed';
      detail = 'One or more fields are invalid';
      type = 'https://kommex.local/problems/validation';
      errors = {};
      for (const issue of exception.issues) {
        const key = issue.path.join('.') || 'request';
        (errors[key] ??= []).push(issue.message);
      }
    } else if (exception instanceof DomainError) {
      status = exception.status;
      title = HttpStatus[status] || 'Request failed';
      detail = exception.message;
      type = exception.code;
      errorCode = exception.errorCode;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      title = HttpStatus[status] || 'Request failed';
      const response = exception.getResponse();
      detail =
        typeof response === 'string'
          ? response
          : String((response as { message?: string | string[] }).message ?? exception.message);
    } else if (
      typeof exception === 'object' &&
      exception !== null &&
      (('code' in exception && (exception as { code: string }).code === '23505') ||
        ('cause' in exception &&
          typeof exception.cause === 'object' &&
          exception.cause !== null &&
          'code' in exception.cause &&
          (exception.cause as { code: string }).code === '23505'))
    ) {
      status = HttpStatus.CONFLICT;
      title = 'Conflict';
      detail = 'A record with the same unique value already exists';
      type = 'https://kommex.local/problems/conflict';
    }

    if (status === HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error({ request_id: requestId, err: exception });
    } else {
      this.logger.warn(`${status} ${request.url} request_id=${requestId ?? 'none'} ${detail}`);
    }
    const response = context.getResponse();
    httpAdapter.setHeader(response, 'Content-Type', 'application/problem+json');
    httpAdapter.setHeader(response, 'x-request-id', requestId);
    httpAdapter.reply(
      response,
      {
        type,
        title,
        status,
        detail,
        instance: request.url,
        ...(errorCode ? { code: errorCode } : {}),
        request_id: requestId,
        ...(errors ? { errors } : {}),
      },
      status,
    );
  }
}
