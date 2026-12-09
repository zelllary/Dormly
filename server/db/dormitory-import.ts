import type pg from 'pg';
import {z} from 'zod';
import {transaction} from './index.ts';
import {unicodeKey} from './university-import.ts';

const key=z.string().regex(/^[a-z][a-z0-9-]{1,30}:[a-z0-9-]{1,80}$/);
const text=(max:number)=>z.string().trim().min(1).max(max);
const floorRange=z.strictObject({from:z.number().int().min(1).max(99),to:z.number().int().min(1).max(99)})
  .refine(({from,to})=>from<=to&&to-from<50);
const floors=z.union([floorRange,z.array(z.strictObject({label:z.string().regex(/^[1-9][0-9]?$/),source:z.url()})).max(50)])
  .transform(value=>Array.isArray(value)?{labels:value.map(floor=>floor.label),range:null}:
    {labels:Array.from({length:value.to-value.from+1},(_,offset)=>String(value.from+offset)),range:`[${value.from},${value.to+1})`});
const snapshot=z.strictObject({
  universityKey:key,
  timezone:z.string().refine(value=>{
    try { new Intl.DateTimeFormat('ru',{timeZone:value});return true; } catch { return false; }
  }),
  sources:z.array(z.url()).min(1),
  dormitories:z.array(z.strictObject({
    key,name:text(120),address:text(240),aliases:z.array(text(120)).default([]),
    floors
  })).min(1).max(50)
});

export async function importDormitories(db:pg.Pool,input:unknown) {
  const {universityKey,timezone,dormitories}=snapshot.parse(input);
  const keys=new Set<string>(), names=new Set<string>(), addresses=new Set<string>();
  for(const dorm of dormitories) {
    const labels=new Set(dorm.floors.labels);
    const variants=new Set([dorm.name,...dorm.aliases].map(unicodeKey));
    const address=unicodeKey(dorm.address);
    if(keys.has(dorm.key)||addresses.has(address)||[...variants].some(name=>names.has(name))||labels.size!==dorm.floors.labels.length) {
      throw new Error('В снимке повторяются общежитие или этаж: '+dorm.key);
    }
    keys.add(dorm.key);
    addresses.add(address);
    for(const name of variants) names.add(name);
  }
  return transaction(db,async tx=>{
    const {rows:[university]}=await tx.query<{id:string}>('SELECT id FROM universities WHERE source_key=$1 FOR UPDATE',[universityKey]);
    if(!university) throw new Error('Вуз не найден. Сначала выполните npm run db:import-universities');
    const result={dormitories:dormitories.length,inserted:0,updated:0,floors:dormitories.reduce((total,dorm)=>total+dorm.floors.labels.length,0),floorsInserted:0};
    for(const dorm of dormitories) {
      const {rows}=await tx.query<{id:string;university_id:string;source_key:string|null;name:string;address:string|null;timezone:string;available_floors:string|null;status:string}>(
        `SELECT id,university_id,source_key,name,address,timezone,available_floors::text,status FROM dormitories
         WHERE merged_into_id IS NULL AND (source_key=$1 OR (university_id=$2 AND
         (address IS NULL AND directory_key(name) IN (SELECT directory_key(name) FROM unnest($3::text[]) AS a(name))
         OR directory_address_key(address)=directory_address_key($4)))) FOR UPDATE`,
        [dorm.key,university.id,[dorm.name,...dorm.aliases],dorm.address]);
      const prior=rows[0];
      if(rows.length>1||prior&&(prior.university_id!==university.id||prior.source_key&&prior.source_key!==dorm.key)) {
        throw new Error('Неоднозначное совпадение в справочнике общежитий: '+dorm.key);
      }
      let id=prior?.id;
      if(!id) {
        const {rows:[created]}=await tx.query<{id:string}>('INSERT INTO dormitories(university_id,source_key,name,address,timezone,available_floors) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
          [university.id,dorm.key,dorm.name,dorm.address,timezone,dorm.floors.range]);
        id=created.id;
        result.inserted++;
      } else if(prior.source_key!==dorm.key||prior.name!==dorm.name||prior.address!==dorm.address||prior.timezone!==timezone||prior.status!=='verified'||
        dorm.floors.range!==null&&dorm.floors.range!==prior.available_floors) {
        await tx.query("UPDATE dormitories SET source_key=$2,name=$3,address=$4,timezone=$5,available_floors=COALESCE($6::int4range,available_floors),status='verified' WHERE id=$1",
          [id,dorm.key,dorm.name,dorm.address,timezone,dorm.floors.range]);
        result.updated++;
      }
      if(dorm.floors.labels.length) {
        const inserted=await tx.query(`INSERT INTO floors(dormitory_id,label) SELECT $1, label FROM unnest($2::text[]) AS floor(label)
          ON CONFLICT (dormitory_id,label) DO NOTHING`,[id,dorm.floors.labels]);
        result.floorsInserted+=inserted.rowCount??0;
        await tx.query("UPDATE floors SET status='verified' WHERE dormitory_id=$1 AND label=ANY($2::text[]) AND status='unverified'",[id,dorm.floors.labels]);
      }
    }
    return result;
  });
}
