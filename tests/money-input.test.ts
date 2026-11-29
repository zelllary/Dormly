import assert from 'node:assert/strict';
import {test} from 'node:test';
// @ts-expect-error The browser uses this JavaScript module directly.
import {expenseLimit, minorUnits, moneyInput} from '../client/ui.js';

test('ruble patterns and conversion accept the same grouped and ungrouped formats',()=>{
  const pattern=new RegExp('^(?:'+moneyInput.match(/pattern="([^"]+)"/)[1]+')$','v');
  const cases=[
    ['100 , 50','10050'],['100, 50','10050'],['100 ,50','10050'],['100 . 50','10050'],
    [' \u00a0100\u202f.\u00a050\u202f ','10050'],[' \u202f1\u202f200 , 50\u00a0','120050'],[' 1200 ','120000'],
    ['1200','120000'],['1200,50','120050'],['1200.50','120050'],
    ['1 200,50','120050'],['1 200.50','120050'],['1\u00a0200,5','120050'],['1\u202f200.50','120050'],
    ['1 234 567,89','123456789'],['1\u202f234\u202f567\u202f890.01','123456789001'],
    ['9 999 999 999,99','999999999999']
  ];
  for(const [value,expected] of cases) {
    assert.match(value,pattern);
    assert.equal(minorUnits(value),expected);
  }
  for(const value of ['1 2 00','12 00','1234 567','1 234\u00a0567','1  200','1\t200','1,005','1,','1e3','₽1200',
    '+1200','-1','1.200,50','12 345 678 901','10000000000','1 2 00 , 50','100 , 5 0','100 , 500','100\t,50']) {
    assert.doesNotMatch(value,pattern);
    assert.throws(()=>minorUnits(value),/Введите сумму/);
  }
});

test('monetary operations preserve their optional, zero and maximum rules',()=>{
  assert.equal(minorUnits(''),'');
  assert.equal(minorUnits(' \u00a0\u202f'),'');
  assert.equal(minorUnits('0,00'),'0');
  for(const positive of [false,true]) {
    const limits={max:expenseLimit,positive,required:true};
    assert.equal(minorUnits('0,01',limits),'1');
    assert.equal(minorUnits('1 000 000,00',limits),'100000000');
    assert.throws(()=>minorUnits('1 000 000,01',limits),/допустимый предел/);
    assert.throws(()=>minorUnits('',limits),/Введите сумму/);
    assert.throws(()=>minorUnits(' \u00a0',limits),/Введите сумму/);
    if(positive) assert.throws(()=>minorUnits('0',limits),/больше нуля/);
    else assert.equal(minorUnits('0',limits),'0');
  }
});
