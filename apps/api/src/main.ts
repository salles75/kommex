import 'reflect-metadata';
import helmet from '@fastify/helmet';
import { Logger, RequestMethod } from '@nestjs/common';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { AppModule } from './app.module';
import { ProblemDetailsFilter } from './common/http';
import { environment } from './config/environment';

export async function createApplication(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: true, bodyLimit: 8 * 1024 * 1024 }),
  );
  const config = environment();
  await app.register(helmet);
  app.setGlobalPrefix('api/v1', {
    exclude: [{ path: 'actuator/health', method: RequestMethod.GET }],
  });
  app.enableCors({
    origin: config.APP_CORS_ALLOWED_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    methods: ['GET', 'POST', 'PATCH', 'PUT'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
  });
  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook('preParsing', async (request, _reply, payload) => {
    const path = (request.url ?? '').split('?')[0] ?? '';
    if (!path.endsWith('/sync/inbox') && !path.endsWith('/sync/feed')) return payload;
    const chunks: Buffer[] = [];
    for await (const chunk of payload as AsyncIterable<Buffer | string>) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    const raw = Buffer.concat(chunks);
    (request as { rawBody?: string }).rawBody = raw.toString('utf8');
    return Readable.from(raw);
  });
  fastify.addHook('onRequest', async (request, reply) => {
    const header = request.headers['x-request-id'];
    const requestId =
      typeof header === 'string' && header.trim() && header.length <= 128
        ? header.trim()
        : randomUUID();
    (request as unknown as { requestId: string }).requestId = requestId;
    reply.header('x-request-id', requestId);
  });
  fastify.addHook('onResponse', async (request, reply) => {
    if (request.url === '/actuator/health') return;
    const requestId = (request as unknown as { requestId?: string }).requestId;
    Logger.log(
      `${request.method} ${request.url} ${reply.statusCode} request_id=${requestId}`,
      'Http',
    );
  });
  app.useGlobalFilters(new ProblemDetailsFilter(app.get(HttpAdapterHost)));
  await app.init();
  return app;
}

async function bootstrap(): Promise<void> {
  const config = environment();
  const host = process.env.HOST?.trim() || '0.0.0.0';
  const app = await createApplication();
  await app.listen(config.PORT, host);
  Logger.log(`Kommex API listening on ${host}:${config.PORT}`, 'Bootstrap');
}

if (require.main === module) {
  void bootstrap();
}
