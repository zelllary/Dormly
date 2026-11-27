import assert from 'node:assert/strict';
import {test} from 'node:test';
import {splitExpense} from '../server/modules/expenses.ts';

test('equal split keeps exact kopecks and deterministic remainders',()=>{
  assert.deepEqual(splitExpense('100',['c','a','b']),[
    {userId:'a',amountMinor:'34'},{userId:'b',amountMinor:'33'},{userId:'c',amountMinor:'33'}]);
  assert.deepEqual(splitExpense('120000',['c','a','d','b']).map(row=>row.amountMinor),['30000','30000','30000','30000']);
});
test('manual split rejects duplicates, missing parties and mismatched totals',()=>{
  assert.throws(()=>splitExpense('100',['a','a']));
  assert.throws(()=>splitExpense('100',['a','b'],[{userId:'a',amountMinor:'99'}]));
  assert.throws(()=>splitExpense('100',['a','b'],[{userId:'a',amountMinor:'50'},{userId:'b',amountMinor:'49'}]));
  assert.deepEqual(splitExpense('100',['a','b'],[{userId:'b',amountMinor:'0'},{userId:'a',amountMinor:'100'}]),
    [{userId:'a',amountMinor:'100'},{userId:'b',amountMinor:'0'}]);
});
