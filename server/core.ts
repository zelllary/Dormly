import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fields?: Record<string, string>, readonly retryAfter?: number) {
    super(message);
  }
}

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields = Object.fromEntries(result.error.issues.map(issue => [issue.path.join('.') || 'form', 'Проверьте значение']));
  throw new HttpError(422, 'VALIDATION_ERROR', 'Проверьте поля', fields);
}

export const uuid = z.uuid();
export const title = z.string().trim().min(1).max(80);
export const version = z.number().int().positive().max(2147483646);
export const day = z.iso.date();
export const token = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const data = <T>(value: T) => ({ data: value });

export function matches(a: unknown, b: unknown) {
  return typeof a === 'string' && typeof b === 'string' && /^[\w-]{43}$/.test(a) && /^[\w-]{43}$/.test(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export const missing = () => new HttpError(404, 'NOT_FOUND', 'Запись недоступна');
export const forbidden = () => new HttpError(403, 'FORBIDDEN', 'Недостаточно прав');
export const conflict = (message = 'Данные изменились, обновите страницу') => new HttpError(409, 'CONFLICT', message);
export function idParam(request: FastifyRequest, key = 'id') {
  return parse(uuid, (request.params as Record<string, unknown>)[key]);
}

export function config(env = process.env) {
  const origin = new URL(env.APP_ORIGIN ?? 'http://127.0.0.1:3000');
  const production = env.NODE_ENV === 'production';
  if (production && origin.protocol !== 'https:') throw new Error('Production origin requires HTTPS');
  if (!env.DATABASE_URL || !/^[0-9a-f]{64}$/i.test(env.MAIL_JOB_KEY ?? '')) {
    throw new Error('Configure DATABASE_URL and MAIL_JOB_KEY');
  }
  return {
    origin: origin.origin, port: Number(env.PORT ?? 3000), secure: origin.protocol === 'https:',
    host: env.BIND_HOST ?? '127.0.0.1', databaseUrl: env.DATABASE_URL,
    mailKey: Buffer.from(env.MAIL_JOB_KEY!, 'hex'), production,
    smtpHost: env.SMTP_HOST ?? '127.0.0.1', smtpPort: Number(env.SMTP_PORT ?? 1025),
    smtpUser: env.SMTP_USER, smtpPassword: env.SMTP_PASSWORD,
    mailFrom: env.MAIL_FROM ?? 'Dormly <dormly@example.test>',
  };
}
export type Config = ReturnType<typeof config>;
