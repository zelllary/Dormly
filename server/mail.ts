import { createDecipheriv } from 'node:crypto';
import nodemailer from 'nodemailer';
import type pg from 'pg';
import { digest, type Config } from './core.ts';

export function mailWorker(db: pg.Pool, config: Config) {
  const transport = nodemailer.createTransport({
    host: config.smtpHost, port: config.smtpPort, secure: config.smtpPort === 465,
    requireTLS: config.production && config.smtpPort !== 465,
    connectionTimeout: 8_000, greetingTimeout: 8_000, socketTimeout: 15_000,
    ...(config.smtpUser ? { auth:{ user: config.smtpUser, pass:config.smtpPassword } } : {})
  });
  return async function deliver() {
    const { rows:[job] } = await db.query(
      `WITH next AS (
         SELECT id FROM jobs WHERE status='pending' AND available_at<=now() AND (lease_until IS NULL OR lease_until<=now())
         ORDER BY available_at FOR UPDATE SKIP LOCKED LIMIT 1
       ) UPDATE jobs j SET lease_until=now()+interval '1 minute',attempts=attempts+1
       FROM next,users u WHERE j.id=next.id AND u.id=j.recipient_id RETURNING j.*,u.email`
    );
    if (!job) return;
    try {
      const bytes = Buffer.from(job.secret,'base64url');
      const decipher = createDecipheriv('aes-256-gcm',config.mailKey,bytes.subarray(0,12));
      decipher.setAuthTag(bytes.subarray(12,28));
      const raw = Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString();
      const active = await db.query('SELECT 1 FROM account_tokens WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>now()',[digest(raw)]);
      if (!active.rowCount) {
        await db.query("UPDATE jobs SET status='cancelled',secret=NULL WHERE id=$1 AND status='pending'",[job.id]);
        return;
      }
      const verify = job.kind === 'verify';
      const url = new URL(verify?'/verify-email':'/reset-password',config.origin);
      url.hash = 'token='+encodeURIComponent(raw);
      await transport.sendMail({ from:config.mailFrom,to:job.email,messageId:`<${job.id}@dormly.local>`,
        subject:verify?'Dormly — подтверждение почты':'Dormly — восстановление пароля',text:`Откройте ссылку и подтвердите действие: ${url.href}` });
      await db.query("UPDATE jobs SET status='sent',secret=NULL,lease_until=NULL WHERE id=$1 AND status='pending'",[job.id]);
    } catch(error) {
      const smtp=error as {code?:unknown;command?:unknown}|null|undefined;
      const safe=(value:unknown)=>typeof value==='string'&&/^[A-Z0-9_-]{1,24}$/.test(value)?value:'UNKNOWN';
      console.warn('Не удалось доставить письмо', {code:safe(smtp?.code),command:safe(smtp?.command),attempt:job.attempts});
      await db.query(`UPDATE jobs SET status=CASE WHEN attempts>=6 THEN 'failed' ELSE 'pending' END,
        secret=CASE WHEN attempts>=6 THEN NULL ELSE secret END,lease_until=NULL,available_at=now()+least(300,power(2,attempts))*interval '1 second'
        WHERE id=$1 AND status='pending'`,[job.id]);
    }
  };
}
