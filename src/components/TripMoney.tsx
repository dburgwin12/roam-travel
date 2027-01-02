'use client';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowDownLeft, ArrowUpRight, BedDouble, Check, CircleDollarSign, Plus, ReceiptText, RefreshCw, WalletCards } from 'lucide-react';
import type { TripAccommodation } from '@/types/accommodations';
import {
  buildMoneyLedger, customMoneyShares, equalMoneyShares, formatMoney, moneyInput, parseMoneyCents, paymentReviewAllowed,
  stayDepositSummary, validMoneyCurrency, type MoneyBalance, type MoneyExpense, type MoneyPerson, type MoneySettlement,
} from '@/lib/money-ledger';
import { addMoneyExpense, loadTripMoney, reportMoneyPayment, reviewMoneyPayment } from '@/lib/trip-money';
import './trip-money.css';

type Props = {
  client: SupabaseClient; tripId: string; userId: string;
  confirmedStays?: TripAccommodation[]; confirmedStay?: TripAccommodation | null; canApprove: boolean;
};
type ExpenseDraft = {
  id: string; sourceStayId: string | null; kind: 'expense' | 'stay'; title: string; amount: string; currency: string;
  selected: string[]; mode: 'equal' | 'custom'; custom: Record<string,string>;
};
type PaymentDraft = {
  id: string; payer: string; recipient: string; currency: string; amount: string;
  purpose: 'payment' | 'deposit'; stayId: string | null; note: string; maximum: number;
};
const EMPTY = { people: [] as MoneyPerson[], expenses: [] as MoneyExpense[], payments: [] as MoneySettlement[] };
const currencyText = (value: string) => value.toUpperCase().replace(/[^A-Z]/g, '').slice(0,3);

export default function TripMoney({ client, tripId, userId, confirmedStays, confirmedStay: legacyStay, canApprove }: Props) {
  const [ledger,setLedger] = useState(EMPTY);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [expense,setExpense] = useState<ExpenseDraft|null>(null);
  const [payment,setPayment] = useState<PaymentDraft|null>(null);
  const refresh = useCallback(async () => {
    const result = await loadTripMoney(client,tripId);
    setLedger({people:result.people,expenses:result.expenses,payments:result.settlements});
  },[client,tripId]);
  useEffect(() => {
    let active=true;
    setLoading(true);
    loadTripMoney(client,tripId).then(result=>{if(active)setLedger({people:result.people,expenses:result.expenses,payments:result.settlements});})
      .catch(e=>{if(active)setError(e instanceof Error?e.message:'Money could not load.');})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[client,tripId]);
  const calculated = useMemo(()=>{
    try {return { data:buildMoneyLedger(ledger.expenses,ledger.payments),error:'' };}
    catch(e){return {data:[] as MoneyBalance[],error:e instanceof Error?e.message:'Ledger could not be calculated.'};}
  },[ledger.expenses,ledger.payments]);
  const peopleById = useMemo(()=>new Map(ledger.people.map(person=>[person.user_id,person.display_name])),[ledger.people]);
  const name = (id: string) => id===userId?'You':peopleById.get(id)?.trim()||`Traveler ${id.slice(0,6)}`;
  const stays = confirmedStays??(legacyStay?[legacyStay]:[]);
  const [selectedStayId,setSelectedStayId]=useState('');
  const confirmedStay=stays.find(stay=>stay.id===selectedStayId)??stays[0];
  const staySplit = ledger.expenses.find(item=>item.kind==='stay'&&item.source_stay_id===confirmedStay?.id);
  const stayAmount = confirmedStay?.total_price!=null?parseMoneyCents(String(confirmedStay.total_price)):null;
  const currencyBalances = [...new Set(calculated.data.filter(item=>item.debtor_id===userId||item.creditor_id===userId).map(item=>item.currency))];
  const currentPeople = new Set(ledger.people.map(person=>person.user_id));
  const pendingCount = ledger.payments.filter(item=>paymentReviewAllowed(item,userId)).length;

  async function run(action:()=>Promise<void>,success: string,after?:()=>void) {
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      await action();
      after?.();
      try {await refresh();setNotice(success);}catch{setNotice(success+' Refresh Money to see the latest ledger.');}
    }catch(e){setError(e instanceof Error?e.message:'Unable to save. Please refresh and try again.');}
    finally{setBusy(false);}
  }
  function openExpense(kind:'expense'|'stay'){
    if(kind==='stay'&&(!confirmedStay||stayAmount===null||stayAmount<=0))return;
    setPayment(null);setError('');setNotice('');
    setExpense({
      id:crypto.randomUUID(),sourceStayId:kind==='stay'?confirmedStay!.id:null,kind,title:kind==='stay'?`${confirmedStay?.name??'Accommodation'} — stay share`:'',
      amount:kind==='stay'?moneyInput(stayAmount!):'',currency:kind==='stay'?confirmedStay!.price_currency:'USD',
      selected:[],mode:'equal',custom:{},
    });
  }
  function changeExpense<K extends keyof ExpenseDraft>(key:K,value:ExpenseDraft[K]){
    setExpense(previous=>previous?{...previous,[key]:value}:previous);
  }
  function openPayment(payer:string,recipient:string,currency:string,maximum:number,purpose:'payment'|'deposit',stayId:string|null=null){
    if(!maximum||!currentPeople.has(payer)||!currentPeople.has(recipient))return;
    setExpense(null);setError('');setNotice('');
    setPayment({id:crypto.randomUUID(),payer,recipient,currency,maximum,purpose,stayId,note:'',amount:purpose==='payment'?moneyInput(maximum):''});
  }
  function submitExpense(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!expense)return;
    const draft=expense;
    void run(async()=>{
      const amount=parseMoneyCents(draft.amount);
      if(amount===null||amount<=0)throw new Error('Enter a positive amount with no more than two decimal places.');
      if(!validMoneyCurrency(draft.currency)||!draft.title.trim())throw new Error('Enter an expense name and three-letter currency.');
      const shares=draft.mode==='equal'?equalMoneyShares(amount,draft.selected):customMoneyShares(amount,draft.selected,draft.custom);
      await addMoneyExpense(client,{id:draft.id,trip_id:tripId,payer_id:userId,title:draft.title.trim(),
        kind:draft.kind,source_stay_id:draft.sourceStayId,currency:draft.currency,
        amount_cents:amount,split_mode:draft.mode,shares});
    },'Expense recorded. Balances updated.',()=>setExpense(null));
  }
  function submitPayment(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!payment)return;
    const draft=payment;
    void run(async()=>{
      const amount=parseMoneyCents(draft.amount);
      if(amount===null||amount<=0||amount>draft.maximum)throw new Error('Enter a positive amount no larger than the remaining amount.');
      await reportMoneyPayment(client,{
        id:draft.id,trip_id:tripId,payer_id:draft.payer,recipient_id:draft.recipient,created_by:userId,
        currency:draft.currency,amount_cents:amount,purpose:draft.purpose,source_stay_id:draft.stayId,note:draft.note.trim()||null,
      });
    },'Payment report added. It will affect balances only after the other party confirms.',()=>setPayment(null));
  }
  let preview: ReturnType<typeof equalMoneyShares>=[];
  if(expense){try{
    const amount=parseMoneyCents(expense.amount);
    if(amount!==null&&amount>0)preview=expense.mode==='equal'?equalMoneyShares(amount,expense.selected):customMoneyShares(amount,expense.selected,expense.custom);
  }catch{/* show complete split only once inputs are valid */}}
  const stayPeople=staySplit?stayDepositSummary(staySplit,ledger.payments):[];
  const showFailure=loading?false:!!error&&ledger.people.length===0;
  return <section className="travel-content money-content" aria-label="Trip Money">
    <div className="travel-section-title"><div><span className="roam-eyebrow">GOOD COMPANY, FAIR SHARES</span><h2><WalletCards size={29}/> Money.</h2><p>Split your stay, record shared expenses, and see who owes whom. Roam tracks payments, but never moves money.</p></div>
      <div className="money-header-actions"><button className="travel-secondary" disabled={loading||busy} onClick={()=>void run(refresh,'Ledger refreshed.')}><RefreshCw size={16}/> Refresh</button><button className="primary" disabled={loading||busy||showFailure||!!calculated.error} onClick={()=>openExpense('expense')}><Plus size={17}/> Add expense</button></div>
    </div>
    {loading&&<p role="status" className="money-card">Loading the trip ledger…</p>}
    {(error||calculated.error)&&<p role="alert" className="notice money-notice">{error||calculated.error}</p>}
    {notice&&<p className="notice money-notice" role="status">{notice}</p>}
    {!loading&&!showFailure&&!calculated.error&&<>
      <div className="money-overview">
        <div className="money-card money-overview-item"><ArrowUpRight size={23}/><small>Your outstanding payments</small>{currencyBalances.length?currencyBalances.map(currency=> <strong key={currency}>{formatMoney(calculated.data.filter(x=>x.currency===currency&&x.debtor_id===userId).reduce((sum,x)=>sum+x.amount_cents,0),currency)}</strong>):<strong>Nothing owed</strong>}</div>
        <div className="money-card money-overview-item"><ArrowDownLeft size={23}/><small>Others owe you</small>{currencyBalances.length?currencyBalances.map(currency=> <strong key={currency}>{formatMoney(calculated.data.filter(x=>x.currency===currency&&x.creditor_id===userId).reduce((sum,x)=>sum+x.amount_cents,0),currency)}</strong>):<strong>Nothing pending</strong>}</div>
        <div className="money-card money-overview-item"><Check size={23}/><small>Awaiting your confirmation</small><strong>{pendingCount} payment{pendingCount===1?'':'s'}</strong><span className="money-note">Pending reports never reduce balances.</span></div>
      </div>
      {expense&&<section className="money-card money-editor" aria-label={expense.kind==='stay'?'Split accommodation':'Add expense'}>
        <header className="money-card-head"><div><span className="roam-eyebrow">SPLIT THE GOOD TIMES</span><h3>{expense.kind==='stay'?'Split confirmed stay':'Add a shared expense'}</h3></div><button className="travel-secondary" disabled={busy} onClick={()=>setExpense(null)}>Cancel</button></header>
        <form className="travel-form" onSubmit={submitExpense}>
          <label className="travel-field">Expense name<input required maxLength={160} value={expense.title} onChange={e=>changeExpense('title',e.target.value)}/></label>
          <div className="travel-fields-two"><label className="travel-field">Total amount<input inputMode="decimal" placeholder="0.00" value={expense.amount} readOnly={expense.kind==='stay'} onChange={e=>changeExpense('amount',e.target.value)} required/></label><label className="travel-field">Currency<input value={expense.currency} readOnly={expense.kind==='stay'} maxLength={3} onChange={e=>changeExpense('currency',currencyText(e.target.value))} required pattern="[A-Z]{3}"/></label></div>
          <p className="money-note"><b>Paid by you.</b> Only record money you actually paid, not an estimate or planned purchase.</p>
          <fieldset className="money-select-people"><legend>Who is paying a share?</legend><p className="money-note">Select each traveler, including yourself only if you are paying your own share.</p>
            {ledger.people.map(person=><label key={person.user_id} className="money-check-row"><span><input type="checkbox" checked={expense.selected.includes(person.user_id)} onChange={()=>changeExpense('selected',expense.selected.includes(person.user_id)?expense.selected.filter(id=>id!==person.user_id):[...expense.selected,person.user_id])}/>{name(person.user_id)}</span>
            {expense.mode==='custom'&&expense.selected.includes(person.user_id)?<input aria-label={'Custom share for '+name(person.user_id)} className="money-custom-input" inputMode="decimal" placeholder="0.00" value={expense.custom[person.user_id]??''} onChange={e=>changeExpense('custom',{...expense.custom,[person.user_id]:e.target.value})}/>:preview.find(x=>x.user_id===person.user_id)&&<strong>{formatMoney(preview.find(x=>x.user_id===person.user_id)!.amount_cents,expense.currency)}</strong>}</label>)}
          </fieldset>
          {expense.kind==='expense'&&<label className="travel-field">Split method<select value={expense.mode} onChange={e=>changeExpense('mode',e.target.value as ExpenseDraft['mode'])}><option value="equal">Equal among selected travelers</option><option value="custom">Custom amounts</option></select></label>}
          {preview.length>0&&<p className="money-note">{preview.length} selected · {formatMoney(preview.reduce((sum,x)=>sum+x.amount_cents,0),expense.currency)} allocated exactly. Extra cents in equal splits are assigned in stable traveler ID order.</p>}
          {expense.kind==='stay'&&<p className="money-note">Each confirmed stay total is recorded once. Existing deposits must be reported separately by either payment party and confirmed by the other.</p>}
          <button className="primary" disabled={busy||preview.length===0}>Save {expense.kind==='stay'?'stay split':'expense'}</button>
        </form>
      </section>}
      {payment&&<section className="money-card money-editor" aria-label="Record payment">
        <header className="money-card-head"><div><span className="roam-eyebrow">PAYMENT REPORT</span><h3>{payment.purpose==='deposit'?'Record a stay deposit':'Record a payment'}</h3></div><button className="travel-secondary" disabled={busy} onClick={()=>setPayment(null)}>Cancel</button></header>
        <form className="travel-form" onSubmit={submitPayment}>
          <p className="money-note"><b>{name(payment.payer)} → {name(payment.recipient)}.</b> Report a payment already exchanged outside Roam. The other party must confirm the amount before it reduces any debt.</p>
          <label className="travel-field">Amount ({payment.currency})<input inputMode="decimal" value={payment.amount} placeholder="0.00" onChange={e=>setPayment(previous=>previous?{...previous,amount:e.target.value}:previous)} required/></label>
          <p className="money-note">Up to {formatMoney(payment.maximum,payment.currency)} remaining. Partial payments are accepted.</p>
          <label className="travel-field">Note (optional)<input maxLength={160} value={payment.note} placeholder="e.g. First installment" onChange={e=>setPayment(previous=>previous?{...previous,note:e.target.value}:previous)}/></label>
          <p className="money-note">Never include payment account numbers, passwords, booking codes, or card information.</p>
          <button className="primary" disabled={busy}>Report {payment.purpose==='deposit'?'deposit':'payment'}</button>
        </form>
      </section>}
      <section className="money-card">
        <header className="money-card-head"><div><span className="roam-eyebrow">YOUR HOME BASE</span><h3><BedDouble size={22}/> Stay payments</h3></div>{confirmedStay&&!staySplit&&canApprove&&stayAmount!==null&&stayAmount>0&&<button className="primary" disabled={busy} onClick={()=>openExpense('stay')}>Split stay</button>}</header>
        {stays.length>1&&<label className="travel-field">Select confirmed stay<select value={confirmedStay?.id??''} disabled={busy||!!expense||!!payment} onChange={event=>setSelectedStayId(event.target.value)}>{stays.map(stay=><option key={stay.id} value={stay.id}>{stay.name}{stay.city?' · '+stay.city:''}{stay.check_in?' · '+stay.check_in:''}</option>)}</select></label>}
        {confirmedStay&&<p className="money-note"><b>{confirmedStay.name}</b>{confirmedStay.check_in?' · '+confirmedStay.check_in:''}{confirmedStay.check_out?' – '+confirmedStay.check_out:''}</p>}
        {!confirmedStay?<p className="money-note">Confirm accommodation in Stay first, then an organizer who paid can divide its total.</p>:!staySplit?<p className="money-note">{stayAmount!=null?formatMoney(stayAmount,confirmedStay.price_currency)+' confirmed accommodation total.':'Add the confirmed stay total in Stay first.'} {canApprove?'Select the paying travelers when you create the split.':'An organizer who paid can record the stay split.'}</p>:<>
          <div className="money-stay-total"><span>{staySplit.title}<small>Recorded by {name(staySplit.payer_id)} · {staySplit.shares.length} selected travelers</small></span><strong>{formatMoney(staySplit.amount_cents,staySplit.currency)}</strong></div>
          {(stayAmount!==staySplit.amount_cents||confirmedStay.price_currency!==staySplit.currency)&&<p className="money-note">This is the original recorded split; later edits to accommodation prices do not silently change the ledger.</p>}
          {stayPeople.map(person=><div className="money-row" key={person.user_id}><div><b>{name(person.user_id)}</b><small>Share {formatMoney(person.amount_cents,staySplit.currency)} · confirmed deposits {formatMoney(person.deposit_cents,staySplit.currency)}</small><small>{person.user_id===staySplit.payer_id?'Paid provider directly':formatMoney(person.remainder_cents,staySplit.currency)+' remaining from stay share, before other offsets'}</small></div>{person.user_id!==staySplit.payer_id&&person.remainder_cents>0&&(userId===person.user_id||userId===staySplit.payer_id)&&currentPeople.has(person.user_id)&&currentPeople.has(staySplit.payer_id)&&<button className="travel-secondary" disabled={busy} onClick={()=>openPayment(person.user_id,staySplit.payer_id,staySplit.currency,person.remainder_cents,'deposit',staySplit.source_stay_id)}>Record deposit</button>}</div>)}
        </>}
      </section>
      <section className="money-card">
        <header className="money-card-head"><div><span className="roam-eyebrow">WHAT’S LEFT TO SETTLE</span><h3><CircleDollarSign size={22}/> Who owes whom</h3></div></header>
        <p className="money-note">Balances combine expenses and confirmed deposits/payments for each pair in each currency. No cross-currency conversion or debt reassignment.</p>
        {calculated.data.length===0?<p className="money-empty">No outstanding balances yet.</p>:calculated.data.map(item=><div className="money-row" key={item.currency+item.debtor_id+item.creditor_id}><div><b>{name(item.debtor_id)} {item.debtor_id===userId?'owe':'owes'} {name(item.creditor_id)}</b><strong>{formatMoney(item.amount_cents,item.currency)}</strong></div>{[item.debtor_id,item.creditor_id].includes(userId)&&currentPeople.has(item.debtor_id)&&currentPeople.has(item.creditor_id)&&<button className="travel-secondary" disabled={busy} onClick={()=>openPayment(item.debtor_id,item.creditor_id,item.currency,item.amount_cents,'payment')}>Record payment</button>}</div>)}
      </section>
      <section className="money-card">
        <header className="money-card-head"><div><span className="roam-eyebrow">TWO-PARTY CONFIRMATION</span><h3>Payment history</h3></div></header>
        {ledger.payments.length===0?<p className="money-empty">No payment reports yet. Use the balances or stay shares to record one.</p>:ledger.payments.map(item=><div key={item.id} className="money-row money-history-row"><div><b>{name(item.payer_id)} → {name(item.recipient_id)}</b><small>{item.purpose==='deposit'?'Stay deposit':'Shared expense payment'} · Reported by {name(item.created_by)}</small><strong>{formatMoney(item.amount_cents,item.currency)}</strong>{item.note&&<small>{item.note}</small>}{item.status==='pending'&&<small>Not counted until {name(item.created_by===item.payer_id?item.recipient_id:item.payer_id)} confirms.</small>}</div><div className="money-payment-actions"><span className={'money-status '+item.status}>{item.status==='pending'?'Awaiting confirmation':item.status}</span>{paymentReviewAllowed(item,userId)&&<><button className="primary" disabled={busy} onClick={()=>void run(()=>reviewMoneyPayment(client,tripId,item.id,'confirmed'),'Payment confirmed. Balances updated.')}>{item.recipient_id===userId?'Confirm received':'Confirm I paid'}</button><button className="travel-secondary" disabled={busy} onClick={()=>void run(()=>reviewMoneyPayment(client,tripId,item.id,'rejected'),'Payment disputed. Balance unchanged.')}>Dispute</button></>}{item.status==='pending'&&item.created_by===userId&&<button className="travel-secondary" disabled={busy} onClick={()=>void run(()=>reviewMoneyPayment(client,tripId,item.id,'cancelled'),'Payment report cancelled.')}>Cancel report</button>}</div></div>)}
      </section>
      <section className="money-card">
        <header className="money-card-head"><div><span className="roam-eyebrow">KEEP IT TRANSPARENT</span><h3><ReceiptText size={22}/> Expense history</h3></div></header>
        {!ledger.expenses.length?<p className="money-empty">No expenses recorded yet.</p>:ledger.expenses.map(item=><details className="money-expense-history" key={item.id}><summary><div><b>{item.title}</b><small>Paid by {name(item.payer_id)} · {item.split_mode} split · {item.shares.length} traveler{item.shares.length===1?'':'s'}</small></div><strong>{formatMoney(item.amount_cents,item.currency)}</strong></summary><div className="money-expense-shares">{item.shares.map(share=><div key={share.user_id}><span>{name(share.user_id)}{share.user_id===item.payer_id?' (own share)':''}</span><b>{formatMoney(share.amount_cents,item.currency)}</b></div>)}</div></details>)}
      </section>
    </>}
  </section>;
}
