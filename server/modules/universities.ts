import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import {z} from 'zod';
import {data,digest,HttpError,idParam,missing,parse,uuid} from '../core.ts';

const cursorSchema=z.strictObject({filter:z.string().length(64),rank:z.number().int().min(0).max(2),name:z.string().max(500),id:uuid});
function decode(value:string,filter:string) {
  try {
    const cursor=cursorSchema.parse(JSON.parse(Buffer.from(value,'base64url').toString('utf8')));
    if(cursor.filter===filter) return cursor;
  } catch { /* Invalid cursors are returned as one public error. */ }
  throw new HttpError(400,'INVALID_CURSOR','Некорректная страница справочника');
}
const directoryLimit={config:{rateLimit:{max:120,timeWindow:'1 minute'}}};
export function universityRoutes(app:FastifyInstance,db:pg.Pool) {
  // The public part contains only names sourced from the public registry.
  // Residential addresses, memberships and profiles remain on authenticated routes.
  app.get('/universities',directoryLimit,async req=>{
    const args=parse(z.strictObject({
      query:z.string().trim().max(120).default(''),
      limit:z.coerce.number().int().min(1).max(50).default(50),
      cursor:z.string().max(4000).optional()
    }),req.query);
    const query=args.query.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ');
    const filter=digest(query);
    const after=args.cursor?decode(args.cursor,filter):undefined;
    const {rows}=await db.query(`WITH names AS (
      SELECT id,name,short_name AS "shortName",city,
        lower(normalize(name,NFKC) COLLATE pg_catalog.pg_unicode_fast) AS full_key,
        lower(normalize(coalesce(short_name,''),NFKC) COLLATE pg_catalog.pg_unicode_fast) AS short_key
      FROM universities
    ), hits AS (
      SELECT id,name,"shortName",city, CASE WHEN $1<>'' AND short_key=$1 THEN 0
        WHEN $1<>'' AND (starts_with(full_key,$1) OR starts_with(short_key,$1)) THEN 1 ELSE 2 END AS rank
      FROM names WHERE $1='' OR strpos(full_key,$1)>0 OR strpos(short_key,$1)>0
    )
    SELECT id,name,"shortName",city,rank FROM hits
    WHERE $2::integer IS NULL OR (rank,name COLLATE pg_catalog."C",id)>($2,$3::text COLLATE pg_catalog."C",$4::uuid)
    ORDER BY rank,name COLLATE pg_catalog."C",id LIMIT $5`,
    [query,after?.rank??null,after?.name??null,after?.id??null,args.limit+1]);
    const page=rows.slice(0,args.limit);
    const last=page.at(-1);
    const nextCursor=rows.length>args.limit?Buffer.from(JSON.stringify({
      filter,rank:last.rank,name:last.name,id:last.id
    })).toString('base64url'):null;
    return {data:page.map(({rank:_,...entry})=>entry),meta:{nextCursor}};
  });
  app.get('/universities/:id',directoryLimit,async req=>{
    const {rows:[row]}=await db.query('SELECT id,name,short_name AS "shortName",city FROM universities WHERE id=$1',[idParam(req)]);
    if(!row) throw missing();
    return data(row);
  });
}
