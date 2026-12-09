import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

export type Database = pg.Pool | pg.PoolClient;

export function pool(connectionString: string) {
  return new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 5_000 });
}

export async function transaction<T>(db: pg.Pool, action: (tx: pg.PoolClient) => Promise<T>) {
  const tx = await db.connect();
  try {
    await tx.query('BEGIN');
    const result = await action(tx);
    await tx.query('COMMIT');
    return result;
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }
}

const directory = new URL('./migrations/', import.meta.url);

export async function migrations() {
  return (await readdir(directory)).filter(file => /^\d+_.*\.sql$/.test(file)).sort();
}

export async function migrate(db: pg.Pool) {
  await transaction(db, async tx => {
    await tx.query('SELECT pg_advisory_xact_lock(725923)');
    await tx.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const applied = new Set((await tx.query('SELECT name FROM schema_migrations')).rows.map(row => row.name));
    for (const name of await migrations()) {
      if (applied.has(name)) continue;
      await tx.query(await readFile(new URL(name, directory), 'utf8'));
      await tx.query('INSERT INTO schema_migrations(name) VALUES($1)', [name]);
    }
  });
}

export async function seed(db: pg.Pool) {
  await transaction(db, async tx => {
    await tx.query("INSERT INTO universities(id,name,city) VALUES('10000000-0000-4000-8000-000000000001','Учебный университет','Москва') ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO dormitories(id,university_id,name,timezone) VALUES('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Учебное общежитие','Europe/Moscow') ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO floors(id,dormitory_id,label) VALUES('10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','3') ON CONFLICT DO NOTHING");
  });
}
