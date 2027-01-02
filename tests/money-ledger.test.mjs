import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMoneyCents, moneyInput, formatMoney, equalMoneyShares, customMoneyShares,
  buildMoneyLedger, paymentReviewAllowed, stayDepositSummary,
} from '../src/lib/money-ledger.ts';

const david='david', sarah='sarah', johnny='johnny';
const expense=(id,payer_id,amount_cents,shares,currency='USD',kind='expense',source_stay_id=null)=>({
  id,trip_id:'trip',payer_id,title:id,amount_cents,shares,currency,kind,source_stay_id,split_mode:'custom',created_at:'2027-01-02T00:00:00Z',
});
const payment=(id,payer_id,recipient_id,amount_cents,status='confirmed',currency='USD',purpose='payment',source_stay_id=null)=>({
  id,trip_id:'trip',payer_id,recipient_id,amount_cents,currency,purpose,source_stay_id,status,
  created_by:payer_id,reviewed_by:status==='pending'?null:recipient_id,reviewed_at:status==='pending'?null:'2027-01-02T00:00:00Z',created_at:'2027-01-02T00:00:00Z',note:null,
});
const share=(user_id,amount_cents)=>({user_id,amount_cents});
const balance=(debtor_id,creditor_id,amount_cents,currency='USD')=>({debtor_id,creditor_id,amount_cents,currency});

test('exact currency input and deterministic remainder allocation',()=>{
  assert.equal(parseMoneyCents('0.10'),10);
  assert.equal(parseMoneyCents('6496.74'),649674);
  assert.equal(moneyInput(100001),'1000.01');
  assert.equal(formatMoney(100001,'CAD'),'CAD 1,000.01');
  for(const invalid of ['0.001','1e3','-2','NaN','1,000.00','10000000000.00']) assert.equal(parseMoneyCents(invalid),null);
  const expected=[share(david,3334),share(johnny,3334),share(sarah,3333)];
  assert.deepEqual(equalMoneyShares(10001,[sarah,david,johnny]),expected);
  assert.deepEqual(equalMoneyShares(10001,[johnny,sarah,david]),expected);
  assert.deepEqual(equalMoneyShares(1,[johnny,david]),[share(david,1),share(johnny,0)]);
  assert.throws(()=>equalMoneyShares(100,[sarah,sarah]),/distinct/);
});

test('custom splits must allocate exact positive cents, and only selected travelers',()=>{
  assert.deepEqual(customMoneyShares(9000,[sarah,johnny],{[sarah]:'45.00',[johnny]:'45.00'}),[share(johnny,4500),share(sarah,4500)]);
  assert.throws(()=>customMoneyShares(9000,[sarah,johnny],{[sarah]:'45',[johnny]:'44.99'}),/full expense/);
  assert.throws(()=>customMoneyShares(9000,[sarah,johnny],{[sarah]:'90',[johnny]:'0'}),/positive/);
});

test('David dinner example nets reciprocal debt pairwise and never charges his own share',()=>{
  const dinner=expense('dinner',david,9000,[share(sarah,4500),share(johnny,4500)]);
  const returnTrip=expense('return',sarah,1000,[share(david,1000)]);
  assert.deepEqual(buildMoneyLedger([dinner,returnTrip],[]),[balance(johnny,david,4500),balance(sarah,david,3500)]);
  const own=expense('own',david,1200,[share(david,600),share(sarah,600)]);
  assert.deepEqual(buildMoneyLedger([own],[]),[balance(sarah,david,600)]);
});

test('confirmed deposit credits once; pending, disputed and duplicate data do not alter balances',()=>{
  const stay={...expense('stay',david,10001,equalMoneyShares(10001,[david,johnny,sarah]),'USD','stay','house'),split_mode:'equal'};
  const deposit=payment('dep',sarah,david,1000,'confirmed','USD','deposit','house');
  const pending=payment('pending',sarah,david,500,'pending','USD','deposit','house');
  const rejected=payment('rejected',sarah,david,500,'rejected','USD','deposit','house');
  assert.deepEqual(buildMoneyLedger([stay],[deposit,pending,rejected,deposit]),[balance(johnny,david,3334),balance(sarah,david,2333)]);
  assert.deepEqual(stayDepositSummary(stay,[deposit,pending,rejected,deposit]),[
    {...share(david,3334),deposit_cents:0,remainder_cents:0},
    {...share(johnny,3334),deposit_cents:0,remainder_cents:3334},
    {...share(sarah,3333),deposit_cents:1000,remainder_cents:2333},
  ]);
});

test('partial payments, two-party review and no cross-currency netting',()=>{
  const usd=expense('usd',david,3500,[share(sarah,3500)]);
  const euro=expense('eur',sarah,800,[share(david,800)],'EUR');
  const pending=payment('pending',sarah,david,1000,'pending');
  const received=payment('received',sarah,david,1000);
  assert.equal(paymentReviewAllowed(pending,sarah),false);
  assert.equal(paymentReviewAllowed(pending,david),true);
  assert.equal(paymentReviewAllowed(pending,johnny),false);
  assert.deepEqual(buildMoneyLedger([usd,euro],[pending,received]),[balance(david,sarah,800,'EUR'),balance(sarah,david,2500)]);
  assert.throws(()=>buildMoneyLedger([usd],[{...received,reviewed_by:sarah}]),/invalid payment confirmation/i);
});
