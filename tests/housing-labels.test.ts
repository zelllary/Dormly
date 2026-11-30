import assert from 'node:assert/strict';
import {test} from 'node:test';
// @ts-expect-error The browser uses this JavaScript module directly.
import {changedScope,groupName,housingFormat,housingOptions} from '../client/housing.js';

test('housing labels follow the format and fall back to block for older records',()=>{
  const options: [string,string][]=housingOptions;
  assert.deepEqual(options,[
    ['block','Блок'], ['room','Отдельная комната'], ['apartment','Квартира']
  ]);
  assert.deepEqual(options.map(([kind])=>housingFormat(kind).heading),['Мой блок','Моя комната','Моя квартира']);
  assert.deepEqual(options.map(([kind])=>housingFormat(kind).accusative),['блок','комнату','квартиру']);
  assert.equal(groupName({label:'3Б'}),'Блок 3Б');
  for (const kind of [undefined,null,'unknown','constructor']) assert.equal(housingFormat(kind),housingFormat('block'));
});

test('returning to the same room invalidates the previous chat access period',()=>{
  const before={membershipId:'member',roomId:'305',roomEpoch:'first'};
  assert.equal(changedScope(before,{...before}),false);
  assert.equal(changedScope(before,{...before,roomEpoch:'second'}),true);
  assert.equal(changedScope(before,null),true);
});
