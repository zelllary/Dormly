import type pg from 'pg';
import {z} from 'zod';
import {transaction} from './index.ts';

const cleanText=(max:number)=>z.string().transform(value=>value.normalize('NFC').replace(/\s+/gu,' ').trim())
  .pipe(z.string().min(1).max(max));
const record=z.strictObject({
  key:z.string().regex(/^[a-z][a-z0-9-]{1,30}:[a-z0-9-]{1,80}$/),
  name:cleanText(500),shortName:cleanText(500),city:cleanText(120)
});
const snapshot=z.strictObject({
  sources:z.array(z.url()).min(1),
  records:z.array(record).min(1).max(10_000)
});
export const unicodeKey=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();

export async function importUniversities(db:pg.Pool,input:unknown) {
  const {records}=snapshot.parse(input);
  const keys=new Set<string>(), names=new Set<string>();
  for(const row of records) {
    const name=unicodeKey(row.name)+'\u0000'+unicodeKey(row.city);
    if(keys.has(row.key)||names.has(name)) throw new Error('В справочнике повторяется идентификатор или название с городом');
    keys.add(row.key);
    names.add(name);
  }
  return transaction(db,async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(725925)');
    const result={total:records.length,inserted:0,updated:0,unchanged:0};
    for(const row of records) {
      // Prefer the stable source key. Adopt a matching local record in place to preserve its foreign keys.
      const {rows:existing}=await tx.query<{id:string;source_key:string|null;name:string;city:string;short_name:string|null}>(
        `SELECT id,source_key,name,city,short_name FROM universities WHERE source_key=$1 OR
          (lower(normalize(name,NFKC) COLLATE pg_catalog.pg_unicode_fast)=$2 AND
           lower(normalize(city,NFKC) COLLATE pg_catalog.pg_unicode_fast)=$3) FOR UPDATE`,
        [row.key,unicodeKey(row.name),unicodeKey(row.city)]);
      if(existing.length>1||existing[0]?.source_key&&existing[0].source_key!==row.key) {
        throw new Error('Неоднозначное совпадение в существующем справочнике: '+row.key);
      }
      const prior=existing[0];
      if(!prior) {
        await tx.query('INSERT INTO universities(source_key,name,short_name,city) VALUES($1,$2,$3,$4)',
          [row.key,row.name,row.shortName,row.city]);
        result.inserted++;
      } else if(prior.source_key!==row.key||prior.name!==row.name||prior.short_name!==row.shortName||prior.city!==row.city) {
        await tx.query('UPDATE universities SET source_key=$2,name=$3,short_name=$4,city=$5 WHERE id=$1',
          [prior.id,row.key,row.name,row.shortName,row.city]);
        result.updated++;
      } else result.unchanged++;
    }
    return result;
  });
}
