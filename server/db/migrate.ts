import { migrate, pool } from './index.ts';
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const db = pool(url);
try { await migrate(db); console.log('Миграции применены'); } finally { await db.end(); }
