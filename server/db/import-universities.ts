import {readFile} from 'node:fs/promises';
import {pool} from './index.ts';
import {importUniversities} from './university-import.ts';

const url=process.env.DATABASE_URL;
if(!url) throw new Error('DATABASE_URL не задан');
const path=process.argv[2]??new URL('./data/russian-universities.json',import.meta.url);
const input:unknown=JSON.parse(await readFile(path,'utf8'));
const db=pool(url);
try {
  const result=await importUniversities(db,input);
  console.log(JSON.stringify(result));
} finally {await db.end();}
