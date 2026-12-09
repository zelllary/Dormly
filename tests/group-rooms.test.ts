import assert from 'node:assert/strict';
import {test} from 'node:test';
import {groupKind,mayReadScope,scopeFilter} from '../server/modules/group-rooms.ts';

test('formats are chosen per group and legacy tasks are group-wide',()=>{
  for (const kind of ['block','room','apartment']) assert.equal(groupKind.parse(kind),kind);
  assert.equal(groupKind.safeParse('corridor').success,false);
  assert.equal(scopeFilter.parse(undefined),'all');
  assert.equal(scopeFilter.parse('group'),'group');
  assert.equal(scopeFilter.parse('room'),'room');
  assert.equal(scopeFilter.safeParse('101').success,false);
  for (const memberRoom of [null,'101','102']) {
    assert.equal(mayReadScope(undefined,memberRoom),true);
    assert.equal(mayReadScope(null,memberRoom),true);
    assert.equal(mayReadScope('101',memberRoom),memberRoom==='101');
  }
});
