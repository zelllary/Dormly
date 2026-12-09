import {z} from 'zod';
import {HttpError,missing,uuid} from '../core.ts';
import type {Database} from '../db/index.ts';

const addressPart=(size:number)=>z.string().transform(s=>s.normalize('NFC').replace(/\s+/gu,' ').trim())
  .pipe(z.string().min(1).max(size).regex(/[\p{L}\p{N}]/u));
export const dormitoryInput=z.strictObject({kind:z.literal('dormitory'),universityId:uuid,name:addressPart(100),
  city:addressPart(80),street:addressPart(100),house:addressPart(45).pipe(z.string().regex(/\d/u))});
export const locationFields={universityId:uuid.optional(),dormitoryId:uuid.nullable().optional(),floorId:uuid.nullable().optional(),
  floorNumber:z.union([z.string().trim().regex(/^[1-9][0-9]?$/u),z.number().int().min(1).max(99)]).transform(String).optional()};
type Location=z.infer<z.ZodObject<typeof locationFields>>;
export const dormitoryFields='id,name,address,timezone,status,available_floors IS NOT NULL AS "hasFloorRange"';
export const floorRangeError=()=>new HttpError(422,'FLOOR_OUT_OF_RANGE','Этот этаж не входит в доступный диапазон общежития');

export async function lockUniversity(tx:Database,id:string) {
  const {rows:[row]}=await tx.query<{city:string}>('SELECT city FROM universities WHERE id=$1 FOR UPDATE',[id]);
  if(!row) throw missing();
  return row;
}

export async function addDormitory(tx:Database,input:z.infer<typeof dormitoryInput>,actor:string) {
  const university=await lockUniversity(tx,input.universityId);
  const address=[input.city,input.street,input.house].join(', ');
  const {rows:[existing]}=await tx.query(`SELECT ${dormitoryFields} FROM dormitories WHERE id=(SELECT coalesce(merged_into_id,id) FROM dormitories
    WHERE university_id=$1 AND (directory_address_key(address)=directory_address_key($2)
      OR (address IS NULL AND directory_key(name)=directory_key($3)))
    ORDER BY (status='verified') DESC,id LIMIT 1)`,[input.universityId,address,input.name]);
  if(existing) return {row:existing,created:false};
  const {rows:[row]}=await tx.query(`INSERT INTO dormitories(university_id,name,address,timezone,status,created_by)
    VALUES($1,$2,$3,COALESCE((SELECT timezone FROM dormitories WHERE university_id=$1 AND status='verified'
      AND merged_into_id IS NULL AND directory_address_key(coalesce(split_part(address,',',1),$5))=directory_address_key($4) ORDER BY id LIMIT 1),
      CASE WHEN directory_address_key($4)='москва' THEN 'Europe/Moscow' ELSE 'UTC' END),'unverified',$6)
    RETURNING ${dormitoryFields}`,[input.universityId,input.name,address,input.city,university.city,actor]);
  await tx.query("INSERT INTO audit_log(actor_id,action,entity_id) VALUES($1,'directory.dormitory.add',$2)",[actor,row.id]);
  return {row,created:true};
}

export async function resolveLocation(tx:Database,input:Location) {
  let {universityId,dormitoryId,floorId}=input;
  const {floorNumber}=input;
  if(floorId&&floorNumber) throw new HttpError(422,'INVALID_LOCATION','Выберите этаж или введите его номер');
  if(floorId) {
    const {rows:[floor]}=await tx.query(`SELECT d.id,d.university_id FROM selectable_floors f
      JOIN dormitories d ON d.id=f.dormitory_id WHERE f.id=$1 AND d.merged_into_id IS NULL`,[floorId]);
    if(!floor) throw missing();
    if(dormitoryId&&dormitoryId!==floor.id||universityId&&universityId!==floor.university_id) {
      throw new HttpError(422,'INVALID_LOCATION','Этаж не относится к выбранному общежитию или вузу');
    }
    dormitoryId=floor.id;
    universityId??=floor.university_id;
  }
  if(!universityId||floorNumber&&!dormitoryId) throw new HttpError(422,'INVALID_LOCATION','Укажите вуз и выберите общежитие, если указан этаж');
  await lockUniversity(tx,universityId);
  if(floorId&&!(await tx.query('SELECT 1 FROM selectable_floors WHERE id=$1',[floorId])).rowCount) throw missing();
  if(dormitoryId) {
    const {rows:[dormitory]}=await tx.query(`SELECT available_floors IS NULL OR available_floors @> $3::integer AS allowed
      FROM dormitories WHERE id=$1 AND university_id=$2 AND merged_into_id IS NULL`,[dormitoryId,universityId,floorNumber??null]);
    if(!dormitory) throw new HttpError(422,'INVALID_LOCATION','Общежитие не относится к выбранному вузу');
    if(floorNumber) {
      if(!dormitory.allowed) throw floorRangeError();
      const {rows:[created]}=await tx.query(`INSERT INTO floors(dormitory_id,label,status) VALUES($1,$2,'unverified')
        ON CONFLICT(dormitory_id,label) DO NOTHING RETURNING id`,[dormitoryId,floorNumber]);
      floorId=created?.id??(await tx.query('SELECT id FROM floors WHERE dormitory_id=$1 AND label=$2',[dormitoryId,floorNumber])).rows[0].id;
    }
  }
  return {universityId,dormitoryId:dormitoryId??null,floorId:floorId??null};
}

export async function mergeDormitories(tx:Database,universityId:string,source:string,target:string) {
  const {rows:[destination]}=await tx.query(`SELECT available_floors FROM dormitories WHERE id=$1 AND university_id=$2
    AND status='verified' AND merged_into_id IS NULL`,[target,universityId]);
  if(!destination) throw new HttpError(422,'INVALID_LOCATION','Выберите подтверждённое общежитие того же вуза');
  const blocked=await tx.query(`SELECT 1 FROM blocks b JOIN floors f ON f.id=b.floor_id JOIN dormitories d ON d.id=$2
    WHERE b.dormitory_id=$1 AND d.available_floors IS NOT NULL
    AND NOT CASE WHEN f.label ~ '^[1-9][0-9]?$' THEN d.available_floors @> f.label::integer ELSE false END LIMIT 1`,[source,target]);
  if(blocked.rowCount) throw floorRangeError();
  await tx.query(`INSERT INTO floors(dormitory_id,label,status)
    SELECT $2,f.label,'unverified' FROM floors f JOIN dormitories d ON d.id=$2 WHERE f.dormitory_id=$1
    AND (d.available_floors IS NULL OR CASE WHEN f.label ~ '^[1-9][0-9]?$' THEN d.available_floors @> f.label::integer ELSE false END)
    ON CONFLICT(dormitory_id,label) DO NOTHING`,[source,target]);
  await tx.query(`UPDATE blocks b SET dormitory_id=$2,affiliation_status='pending',location_version=location_version+1,floor_id=(SELECT new.id FROM floors old
    JOIN floors new ON new.dormitory_id=$2 AND new.label=old.label WHERE old.id=b.floor_id) WHERE b.dormitory_id=$1`,[source,target]);
  await tx.query('UPDATE user_profiles SET dormitory_id=$2 WHERE dormitory_id=$1',[source,target]);
  await tx.query('UPDATE dormitories SET merged_into_id=$2 WHERE id=$1',[source,target]);
}
