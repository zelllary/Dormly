import { pool, seed } from './index.ts';
const url = process.env.DATABASE_URL;
if (!url || process.env.NODE_ENV === 'production') throw new Error('Seed is only available in development and test');
const db = pool(url);
try { await seed(db); console.log('Локальные справочники готовы'); } finally { await db.end(); }
