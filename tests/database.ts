import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { migrate, pool, seed } from '../server/db/index.ts';

export async function testDatabase() {
  const base=process.env.TEST_DATABASE_URL;
  assert.ok(base,'Configure the dedicated TEST_DATABASE_URL');
  assert.notEqual(base,process.env.DATABASE_URL);
  const schema='test_'+randomBytes(8).toString('hex');
  const admin=pool(base);
  await admin.query('CREATE SCHEMA '+schema);
  const url=new URL(base);
  url.searchParams.set('options','-csearch_path='+schema);
  const db=pool(url.href);
  await migrate(db);
  await seed(db);
  return {
    db,url:url.href,
    async close() {
      await db.end();
      try { await admin.query('DROP SCHEMA '+schema+' CASCADE'); } finally { await admin.end(); }
    }
  };
}
