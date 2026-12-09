import { createCipheriv, randomBytes } from 'node:crypto';
import { hash, verify, argon2id } from 'argon2';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { conflict, data, digest, forbidden, HttpError, matches, parse, title, token, uuid, type Config } from '../core.ts';
import { transaction, type Database } from '../db/index.ts';

const reserved = new Set(['admin','moderator','support','dormly','api','root','system']);
export const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/).refine(value => !reserved.has(value));
const email = z.string().trim().toLowerCase().max(254).email();
const password = z.string().max(256).refine(value => value.isWellFormed() && [...value].length >= 15 && [...value].length <= 128);
const suppliedPassword = z.string().min(1).max(256);
const accountToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const options = { type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
let runningHashes = 0;

async function withHashSlot<T>(run: () => Promise<T>) {
  if (runningHashes >= 4) throw new HttpError(503, 'AUTH_BUSY', 'Повторите попытку чуть позже');
  runningHashes++;
  try { return await run(); } finally { runningHashes--; }
}

export type Actor = { id: string; name: string; username: string; email_verified_at: Date | null; platform_role: string; token_hash: string };
const summary = (actor: Omit<Actor, 'token_hash' | 'platform_role'>) => ({
  id: actor.id, name: actor.name, username: actor.username,
  status: actor.email_verified_at ? 'active' : 'pending', emailVerified: !!actor.email_verified_at
});

const unauthorized = () => new HttpError(401, 'UNAUTHENTICATED', 'Войдите в аккаунт');

export function identity(db: pg.Pool, config: Config) {
  const sessionCookie = config.secure ? '__Host-dormly_session' : 'dormly_dev_session';
  const csrfCookie = config.secure ? '__Host-dormly_csrf' : 'dormly_dev_csrf';
  const cookie = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: config.secure };
  async function lookup(request: FastifyRequest, sql: Database = db) {
    return lookupCookies(request.cookies, sql);
  }
  async function lookupCookies(cookies: Record<string, string | undefined>, sql: Database = db) {
    const raw = cookies[sessionCookie];
    if (!raw || !accountToken.safeParse(raw).success) return undefined;
    const result = await sql.query<Actor>(
      `SELECT u.id,u.name,u.username,u.email_verified_at,u.platform_role,s.token_hash
       FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL
       AND s.absolute_expires_at>now() AND s.last_seen_at>now()-interval '7 days'`, [digest(raw)]
    );
    return result.rows[0];
  }
  async function requireActor(request: FastifyRequest, verified = true) {
    const actor = await lookup(request);
    if (!actor) throw unauthorized();
    if (verified && !actor.email_verified_at) throw new HttpError(403, 'EMAIL_UNVERIFIED', 'Подтвердите почту');
    await db.query("UPDATE sessions SET last_seen_at=now() WHERE token_hash=$1 AND revoked_at IS NULL AND last_seen_at<now()-interval '1 minute'", [actor.token_hash]);
    return actor;
  }
  function csrf(request: FastifyRequest) {
    if (request.headers.origin !== config.origin || !matches(request.cookies[csrfCookie], request.headers['x-csrf-token'])) {
      throw new HttpError(403, 'CSRF', 'Обновите форму и повторите действие');
    }
  }
  function issueCsrf(reply: FastifyReply) {
    const raw = token();
    reply.setCookie(csrfCookie, raw, { ...cookie, maxAge: 30 * 86400 });
    return raw;
  }
  async function newSession(tx: Database, userId: string, old?: Actor) {
    if (old) await tx.query('UPDATE sessions SET revoked_at=now() WHERE token_hash=$1', [old.token_hash]);
    const raw = token();
    await tx.query('INSERT INTO sessions(token_hash,user_id) VALUES($1,$2)', [digest(raw),userId]);
    return raw;
  }
  function setSession(reply: FastifyReply, raw: string) {
    reply.setCookie(sessionCookie, raw, { ...cookie, maxAge: 30 * 86400 });
    issueCsrf(reply);
  }
  function clearSession(reply: FastifyReply) {
    reply.clearCookie(sessionCookie, cookie);
    issueCsrf(reply);
  }
  return { lookup, lookupCookies, requireActor, csrf, csrfCookie, issueCsrf, newSession, setSession, clearSession };
}
export type Identity = ReturnType<typeof identity>;

export async function limit(db: pg.Pool, key: string, max: number, seconds: number) {
  const { rows: [row] } = await db.query(
    `INSERT INTO rate_limits(key,hits,expires_at) VALUES($1,1,now()+$2*interval '1 second')
     ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN rate_limits.expires_at<=now() THEN 1 ELSE rate_limits.hits+1 END,
     expires_at=CASE WHEN rate_limits.expires_at<=now() THEN excluded.expires_at ELSE rate_limits.expires_at END
     RETURNING hits,GREATEST(1,ceil(extract(epoch FROM expires_at-now()))) AS retry`, [key,seconds]
  );
  if (row.hits > max) throw new HttpError(429,'RATE_LIMIT','Слишком много попыток',undefined,Number(row.retry));
}

async function queueMail(db: Database, config: Config, userId: string, purpose: 'verify' | 'reset') {
  const raw = token();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', config.mailKey, iv);
  const encrypted = Buffer.concat([cipher.update(raw),cipher.final()]);
  const secret = Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64url');
  await db.query('UPDATE account_tokens SET consumed_at=now() WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL', [userId,purpose]);
  await db.query("UPDATE jobs SET status='cancelled',secret=NULL WHERE recipient_id=$1 AND kind=$2 AND status='pending'", [userId,purpose]);
  await db.query("INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES($1,$2,$3,now()+$4*interval '1 minute')", [digest(raw),userId,purpose,purpose==='verify'?1440:30]);
  await db.query('INSERT INTO jobs(kind,recipient_id,secret) VALUES($1,$2,$3)', [purpose,userId,secret]);
}

async function consume(db: Database, raw: string, purpose: string) {
  const args = [digest(raw),purpose];
  const initial = await db.query('SELECT user_id FROM account_tokens WHERE token_hash=$1 AND purpose=$2', args);
  const id = initial.rows[0]?.user_id;
  const invalid = () => new HttpError(422,'TOKEN_INVALID','Ссылка истекла или уже использована');
  if (!id) throw invalid();
  await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
  const result = await db.query('UPDATE account_tokens SET consumed_at=now() WHERE token_hash=$1 AND purpose=$2 AND consumed_at IS NULL AND expires_at>now() RETURNING user_id', args);
  if (!result.rowCount) throw invalid();
  return id as string;
}

export async function authRoutes(app: FastifyInstance, db: pg.Pool, config: Config, auth: Identity) {
  const dummy = await hash(token(), options);
  app.get('/auth/csrf', (req, reply) => {
    const existing = req.cookies[auth.csrfCookie];
    return data({ token: accountToken.safeParse(existing).success ? existing : auth.issueCsrf(reply) });
  });
  app.get('/auth/session', async req => data(summary(await auth.requireActor(req, false))));
  app.post('/auth/register', async (req, reply) => {
    await limit(db, 'register:'+req.ip, 15, 3600);
    const body = parse(z.strictObject({ name:title, email, username, password, universityId:uuid.optional() }), req.body);
    const passwordHash = await withHashSlot(() => hash(body.password, options));
    const old = await auth.lookup(req);
    try {
      const result = await transaction(db, async tx => {
        if(body.universityId && !(await tx.query('SELECT 1 FROM universities WHERE id=$1',[body.universityId])).rowCount) {
          throw new HttpError(422,'INVALID_UNIVERSITY','Выберите вуз из справочника',{universityId:'Вуз не найден'});
        }
        const { rows: [user] } = await tx.query(
          'INSERT INTO users(name,email,email_key,username,username_key,password_hash) VALUES($1,$2,$2,$3,$3,$4) RETURNING id,name,username,email_verified_at',
          [body.name,body.email,body.username,passwordHash]);
        await tx.query('INSERT INTO user_profiles(user_id,university_id) VALUES($1,$2)', [user.id,body.universityId??null]);
        await queueMail(tx,config,user.id,'verify');
        return { user, raw:await auth.newSession(tx,user.id,old) };
      });
      auth.setSession(reply,result.raw);
      return reply.code(201).send(data(summary(result.user)));
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflict('Почта или имя пользователя уже заняты');
      throw error;
    }
  });
  app.post('/auth/login', async (req, reply) => {
    const body = parse(z.strictObject({ email,password:suppliedPassword }), req.body);
    await limit(db,'login-ip:'+req.ip,60,60);
    await limit(db,'login:'+req.ip+':'+digest(body.email),5,60);
    const { rows:[user] } = await db.query('SELECT id,name,username,email_verified_at,password_hash FROM users WHERE email_key=$1',[body.email]);
    const valid = await withHashSlot(() => verify(user?.password_hash ?? dummy,body.password));
    if (!valid || !user) throw new HttpError(401,'INVALID_CREDENTIALS','Проверьте почту и пароль');
    const previous = await auth.lookup(req);
    const result = await transaction(db, async tx => {
      const { rows:[current] } = await tx.query('SELECT id,name,username,email_verified_at,password_hash FROM users WHERE id=$1 FOR UPDATE',[user.id]);
      if (current.password_hash !== user.password_hash) throw new HttpError(401,'INVALID_CREDENTIALS','Проверьте почту и пароль');
      return { current, raw:await auth.newSession(tx,user.id,previous) };
    });
    auth.setSession(reply,result.raw);
    return data(summary(result.current));
  });
  app.post('/auth/logout', async (req, reply) => {
    const actor = await auth.lookup(req);
    if (actor) await db.query('UPDATE sessions SET revoked_at=now() WHERE token_hash=$1',[actor.token_hash]);
    auth.clearSession(reply);
    return reply.code(204).send();
  });
  app.post('/auth/email/verify', async (req,reply) => {
    await limit(db,'verify:'+req.ip,25,60);
    const { token:raw } = parse(z.strictObject({ token:accountToken }),req.body);
    const actor = await auth.lookup(req);
    await transaction(db, async tx => {
      const id = await consume(tx,raw,'verify');
      await tx.query('UPDATE users SET email_verified_at=COALESCE(email_verified_at,now()) WHERE id=$1',[id]);
      await tx.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[id]);
    });
    if (!actor || !await auth.lookup(req)) auth.clearSession(reply);
    return reply.code(204).send();
  });
  app.post('/auth/email/resend', async (req,reply) => {
    const actor = await auth.requireActor(req,false);
    await limit(db,'resend:'+actor.id,3,3600);
    await transaction(db, async tx => {
      const { rows:[user] } = await tx.query('SELECT email_verified_at FROM users WHERE id=$1 FOR UPDATE',[actor.id]);
      if (!user.email_verified_at) await queueMail(tx,config,actor.id,'verify');
    });
    return reply.code(202).send(data(null));
  });
  app.post('/auth/password/forgot', async (req,reply) => {
    const body = parse(z.strictObject({ email }),req.body);
    await limit(db,'forgot-ip:'+req.ip,20,3600);
    await limit(db,'forgot:'+digest(body.email),3,3600);
    await transaction(db, async tx => {
      const { rows:[user] } = await tx.query('SELECT id FROM users WHERE email_key=$1 FOR UPDATE',[body.email]);
      if (user) await queueMail(tx,config,user.id,'reset');
    });
    return reply.code(202).send(data(null));
  });
  app.post('/auth/password/reset', async (req,reply) => {
    await limit(db,'reset:'+req.ip,10,60);
    const body = parse(z.strictObject({ token:accountToken,newPassword:password }),req.body);
    const passwordHash = await withHashSlot(() => hash(body.newPassword,options));
    const actor = await auth.lookup(req);
    await transaction(db, async tx => {
      const id = await consume(tx,body.token,'reset');
      await tx.query('UPDATE users SET password_hash=$2 WHERE id=$1',[id,passwordHash]);
      await tx.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[id]);
    });
    if (!actor || !await auth.lookup(req)) auth.clearSession(reply);
    return reply.code(204).send();
  });
  app.post('/auth/password/change', async (req,reply) => {
    const actor = await auth.requireActor(req,false);
    await limit(db,'change:'+actor.id,5,60);
    const body = parse(z.strictObject({ currentPassword:suppliedPassword,newPassword:password }),req.body);
    const before = (await db.query('SELECT password_hash FROM users WHERE id=$1',[actor.id])).rows[0].password_hash;
    if (!await withHashSlot(() => verify(before,body.currentPassword))) throw forbidden();
    const next = await withHashSlot(() => hash(body.newPassword,options));
    const raw = await transaction(db, async tx => {
      const updated = await tx.query('UPDATE users SET password_hash=$2 WHERE id=$1 AND password_hash=$3',[actor.id,next,before]);
      if (!updated.rowCount) throw conflict();
      await tx.query('UPDATE account_tokens SET consumed_at=now() WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL',[actor.id,'reset']);
      await tx.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[actor.id]);
      return auth.newSession(tx,actor.id);
    });
    auth.setSession(reply,raw);
    return reply.code(204).send();
  });
}
