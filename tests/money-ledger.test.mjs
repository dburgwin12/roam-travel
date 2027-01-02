import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMoneyCents, moneyInput, formatMoney, equalMoneyShares, customMoneyShares,
  buildMoneyLedger, paymentReviewAllowed, stayDepositSummary, pendingPairPayments, parseDepositPercent, depositTargetCents, stayPlanAmounts,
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
    {...share(david,3334),deposit_cents:0,pending_cents:0,selected:true,overpaid_cents:0,remainder_cents:0},
    {...share(johnny,3334),deposit_cents:0,pending_cents:0,selected:true,overpaid_cents:0,remainder_cents:3334},
    {...share(sarah,3333),deposit_cents:1000,pending_cents:500,selected:true,overpaid_cents:0,remainder_cents:2333},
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

test('re-split 10 to 11 travelers recalculates exact cents while confirmed payments/deposits remain single credits',()=>{
  const people=Array.from({length:11},(_,i)=>'person'+String(i).padStart(2,'0'));
  const initial={...expense('stay',people[0],100001,equalMoneyShares(100001,people.slice(0,10)),'USD','stay','house'),split_mode:'equal'};
  const revised={...initial,shares:equalMoneyShares(initial.amount_cents,people),split_revision:1};
  const dep=payment('dep',people[1],people[0],1800,'confirmed','USD','deposit','house');
  const general=payment('pay',people[1],people[0],1200);
  const before=buildMoneyLedger([initial],[dep,general]);
  const after=buildMoneyLedger([revised],[dep,general,dep,general]);
  assert.equal(before.find(b=>b.debtor_id===people[1]).amount_cents,7000);
  assert.equal(after.find(b=>b.debtor_id===people[1]).amount_cents,6091);
  assert.equal(after.find(b=>b.debtor_id===people[10]).amount_cents,9091);
  assert.equal(revised.shares.reduce((sum,s)=>sum+s.amount_cents,0),100001);
});
test('removed and overpaid traveler retains credit in stay summary and net balance',()=>{
  const stay={...expense('stay',david,9000,equalMoneyShares(9000,[david,johnny]),'USD','stay','house'),split_mode:'equal'};
  const removed=payment('dep',sarah,david,2500,'confirmed','USD','deposit','house');
  const overpaid=payment('dep2',johnny,david,5000,'confirmed','USD','deposit','house');
  const summary=stayDepositSummary(stay,[removed,overpaid,removed]);
  assert.deepEqual(summary.find(s=>s.user_id===sarah),{user_id:sarah,amount_cents:0,deposit_cents:2500,pending_cents:0,selected:false,remainder_cents:0,overpaid_cents:2500});
  assert.equal(summary.find(s=>s.user_id===johnny).overpaid_cents,500);
  assert.deepEqual(buildMoneyLedger([stay],[removed,overpaid]),[balance(david,johnny,500),balance(david,sarah,2500)]);
});
test('deposit plans follow revised shares and preserve previous credits; payer exempt',()=>{
  assert.equal(parseDepositPercent('20'),2000);assert.equal(parseDepositPercent('20.25'),2025);assert.equal(parseDepositPercent('100.01'),null);assert.equal(parseDepositPercent('0.001'),null);
  assert.equal(depositTargetCents(999999999999,10000),999999999999);
  assert.equal(depositTargetCents(3,5000),2);
  const plan={deposit_bps:2000};
  assert.deepEqual(stayPlanAmounts(10000,1200,plan),{deposit_cents:2000,deposit_remaining_cents:800,final_remaining_cents:8800});
  assert.deepEqual(stayPlanAmounts(9091,1200,plan),{deposit_cents:1818,deposit_remaining_cents:618,final_remaining_cents:7891});
  assert.deepEqual(stayPlanAmounts(9091,2000,plan),{deposit_cents:1818,deposit_remaining_cents:0,final_remaining_cents:7091});
  assert.deepEqual(stayPlanAmounts(9091,0,plan,true),{deposit_cents:0,deposit_remaining_cents:0,final_remaining_cents:0});
  assert.deepEqual(stayPlanAmounts(9091,2000,{deposit_bps:null}),{deposit_cents:0,deposit_remaining_cents:0,final_remaining_cents:7091});
});
test('pending same-pair reports reserve available reporting capacity but never affect ledger',()=>{
  const p=payment('pending',sarah,david,500,'pending');
  assert.equal(pendingPairPayments([p,p,payment('confirmed',sarah,david,100)],sarah,david,'USD'),500);
  assert.equal(pendingPairPayments([p],david,sarah,'USD'),0);
});
