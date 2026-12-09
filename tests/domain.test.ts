import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Temporal } from '@js-temporal/polyfill';
import { occurrences } from '../server/modules/tasks.ts';

test('every second week stays anchored to the local calendar',()=>{
  const dates=occurrences({startDate:'2026-11-25',endDate:'2026-12-11',cadence:'weekly',interval:2,weekdays:[1,5],timezone:'Europe/Moscow',localTime:'18:00'},
    Temporal.PlainDate.from('2026-11-24'),Temporal.PlainDate.from('2026-12-31'));
  assert.deepEqual(dates.map(x=>x.date),['2026-11-27','2026-12-07','2026-12-11']);
  assert.equal(dates[0].dueAt,'2026-11-27T15:00:00Z');
});
test('nonexistent spring local time moves forward; autumn ambiguity chooses earlier offset',()=>{
  for (const [date,expected] of [['2026-03-29','2026-03-29T01:30:00Z'],['2026-10-25','2026-10-25T00:30:00Z']]) {
    const day=Temporal.PlainDate.from(date);
    const [entry]=occurrences({startDate:date,endDate:null,cadence:'daily',interval:1,weekdays:[],timezone:'Europe/Berlin',localTime:'02:30'},day,day);
    assert.equal(entry.dueAt,expected);
  }
});
