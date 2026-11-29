import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dormitoryInput,locationFields} from '../server/modules/residences.ts';

test('residence input normalizes spacing and accepts a house number without operator data',()=>{
  const proposal={kind:'dormitory',universityId:'10000000-0000-4000-8000-000000000001',name:'  Корпус\u00a0  2 ',city:'Москва',street:'Фестивальная',house:'4 к. 3'};
  assert.equal(dormitoryInput.parse(proposal).name,'Корпус 2');
  for(const extra of [{house:'нет'},{city:' '},{status:'verified'},{timezone:'UTC'}]) {
    assert.equal(dormitoryInput.safeParse({...proposal,...extra}).success,false);
  }
});

test('manual floors are whole numbers between 1 and 99',()=>{
  for(const value of [' 3 ',3]) assert.equal(locationFields.floorNumber.parse(value),'3');
  for(const value of [0,100,1.2,'2.5','-1','01','']) assert.equal(locationFields.floorNumber.safeParse(value).success,false);
});
