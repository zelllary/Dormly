import {z} from 'zod';
import {missing,uuid} from '../core.ts';

export const groupKind=z.enum(['block','room','apartment']);
export const roomField=uuid.nullable().optional();
export const scopeFilter=z.enum(['all','group','room']).default('all');

export function mayReadScope(resourceRoom:string|null|undefined,memberRoom:string|null) {
  return resourceRoom==null||resourceRoom===memberRoom;
}

export function requireRoomScope(resourceRoom:string|null|undefined,memberRoom:string|null) {
  if (!mayReadScope(resourceRoom,memberRoom)) throw missing();
}

export function scopeSql(column:string,member:string,filter:string) {
  return `((${column} IS NULL AND ${filter}::text<>'room') OR (${column}=${member}::uuid AND ${filter}::text<>'group'))`;
}
