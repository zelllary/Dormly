import {readFile} from 'node:fs/promises';
import {pool} from './index.ts';
import {importDormitories} from './dormitory-import.ts';

const url=process.env.DATABASE_URL;
if(!url) throw new Error('DATABASE_URL не задан');
const path=process.argv[2]??new URL('./data/mai-dormitories.json',import.meta.url);
const input:unknown=JSON.parse(await readFile(path,'utf8'));
const db=pool(url);
try {
  console.log(JSON.stringify(await importDormitories(db,input)));
} finally { await db.end(); }
