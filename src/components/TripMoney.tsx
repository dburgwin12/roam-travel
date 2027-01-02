'use client';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowDownLeft, ArrowUpRight, BedDouble, Check, CircleDollarSign, Plus, ReceiptText, RefreshCw, WalletCards } from 'lucide-react';
import type { TripAccommodation } from '@/types/accommodations';
import {
  buildMoneyLedger, customMoneyShares, equalMoneyShares, formatMoney, moneyInput, parseMoneyCents, paymentReviewAllowed,
  stayDepositSummary, pendingPairPayments, parseDepositPercent, stayPlanAmounts, validMoneyCurrency, type MoneyBalance, type MoneyExpense, type MoneyPerson, type MoneySettlement, type MoneyStayRevision, type MoneyStayPlan,
} from '@/lib/money-ledger';
import { addMoneyExpense, loadTripMoney, reportMoneyPayment, reviewMoneyPayment, resplitMoneyStay, saveMoneyStayPlan } from '@/lib/trip-money';
import {validProfileName} from '@/lib/profile-name-core';
import './trip-money.css';

type Props = {
  client: SupabaseClient; tripId: string; userId: string;
  confirmedStays?: TripAccommodation[]; confirmedStay?: TripAccommodation | null; canApprove: boolean;
};
type ExpenseDraft = {
  id: string; sourceStayId: string | null; kind: 'expense' | 'stay'; title: string; amount: string; currency: string;
  selected: string[]; mode: 'equal' | 'custom'; custom: Record<string,string>; payer:string; editRevision?:number;
};
type PaymentDraft = {
  id: string; payer: string; recipient: string; currency: string; amount: string;
  purpose: 'payment' | 'deposit'; stayId: string | null; note: string; maximum: number;
};
const EMPTY = { people: [] as MoneyPerson[], expenses: [] as MoneyExpense[], payments: [] as MoneySettlement[], revisions:[] as MoneyStayRevision[], revisedPaymentIds:[] as string[], plans:[] as MoneyStayPlan[] };
const currencyText = (value: string) => value.toUpperCase().replace(/[^A-Z]/g, '').slice(0,3);

export default function TripMoney({ client, tripId, userId, confirmedStays, confirmedStay: legacyStay, canApprove }: Props) {
  const [ledger,setLedger] = useState(EMPTY);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [expense,setExpense] = useState<ExpenseDraft|null>(null);
  const [planDraft,setPlanDraft]=useState<{expenseId:string;revision:number;percent:string;depositDue:string;finalDue:string}|null>(null);
  const [payment,setPayment] = useState<PaymentDraft|null>(null);
  const refresh = useCallback(async () => {
    const result = await loadTripMoney(client,tripId);
    setLedger({people:result.people,expenses:result.expenses,payments:result.settlements,revisions:result.revisions,revisedPaymentIds:result.revised_payment_ids,plans:result.plans});
  },[client,tripId]);
  useEffect(() => {
    let active=true;
    setLoading(true);
    loadTripMoney(client,tripId).then(result=>{if(active)setLedger({people:result.people,expenses:result.expenses,payments:result.settlements,revisions:result.revisions,revisedPaymentIds:result.revised_payment_ids,plans:result.plans});})
      .catch(e=>{if(active)setError(e instanceof Error?e.message:'Money could not load.');})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[client,tripId]);
  const calculated = useMemo(()=>{
    try {return { data:buildMoneyLedger(ledger.expenses,ledger.payments),error:'' };}
    catch(e){return {data:[] as MoneyBalance[],error:e instanceof Error?e.message:'Ledger could not be calculated.'};}
  },[ledger.expenses,ledger.payments]);
  const peopleById = useMemo(()=>new Map(ledger.people.map(person=>[person.user_id,person.display_name])),[ledger.people]);
  const name = (id:string)=>id===userId?'You':validProfileName(peopleById.get(id))??`Traveler ${id.slice(0,6)}`;
  const stays = confirmedStays??(legacyStay?[legacyStay]:[]);
  const [selectedStayId,setSelectedStayId]=useState('');
  const confirmedStay=stays.find(stay=>stay.id===selectedStayId)??stays[0];
  const staySplit = ledger.expenses.find(item=>item.kind==='stay'&&item.source_stay_id===confirmedStay?.id);
  const stayPlan=ledger.plans.find(plan=>plan.expense_id===staySplit?.id);
  const hasPlan=Boolean(stayPlan&&(stayPlan.deposit_bps||stayPlan.final_due));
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
  function openPlan(){
    if(!staySplit||!canApprove)return;
    setExpense(null);setPayment(null);setPlanDraft(null);setError('');setNotice('');
    setPlanDraft({expenseId:staySplit.id,revision:stayPlan?.revision??0,percent:stayPlan?.deposit_bps?String(stayPlan.deposit_bps/100):'',depositDue:stayPlan?.deposit_due??'',finalDue:stayPlan?.final_due??''});
  }
  function submitPlan(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!planDraft)return;
    const draft=planDraft;
    void run(async()=>{
      const percent=draft.percent.trim()?parseDepositPercent(draft.percent):0;
      if(percent===null)throw new Error('Enter a deposit percentage from 0 to 100 (up to two decimals).');
      if(percent>0&&draft.depositDue&&draft.finalDue&&draft.finalDue<draft.depositDue)throw new Error('Final payment date cannot precede the deposit due date.');
      await saveMoneyStayPlan(client,tripId,draft.expenseId,draft.revision,percent||null,percent?draft.depositDue||null:null,draft.finalDue||null);
    },'Payment plan saved. No money has moved.',()=>setPlanDraft(null));
  }
  function openStayEdit(){
    if(!staySplit||!canApprove)return;
    setPayment(null);setPlanDraft(null);setError('');setNotice('');
    setExpense({id:staySplit.id,sourceStayId:staySplit.source_stay_id,kind:'stay',
      title:staySplit.title,amount:moneyInput(staySplit.amount_cents),currency:staySplit.currency,
      selected:staySplit.shares.map(s=>s.user_id).filter(id=>currentPeople.has(id)),
      mode:'equal',custom:{},payer:staySplit.payer_id,editRevision:staySplit.split_revision??0});
  }
  function openExpense(kind:'expense'|'stay'){
    if(kind==='stay'&&(!confirmedStay||stayAmount===null||stayAmount<=0))return;
    setPayment(null);setPlanDraft(null);setError('');setNotice('');
    setExpense({
      id:crypto.randomUUID(),sourceStayId:kind==='stay'?confirmedStay!.id:null,kind,title:kind==='stay'?`${confirmedStay?.name??'Accommodation'} — stay share`:'',
      amount:kind==='stay'?moneyInput(stayAmount!):'',currency:kind==='stay'?confirmedStay!.price_currency:'USD',
      selected:[],mode:'equal',custom:{},payer:userId,
    });
  }
  function changeExpense<K extends keyof ExpenseDraft>(key:K,value:ExpenseDraft[K]){
    setExpense(previous=>previous?{...previous,[key]:value}:previous);
  }
  function openPayment(payer:string,recipient:string,currency:string,maximum:number,purpose:'payment'|'deposit',stayId:string|null=null){
    if(maximum<=0||!currentPeople.has(payer)||!currentPeople.has(recipient))return;
    setExpense(null);setPlanDraft(null);setError('');setNotice('');
    setPayment({id:crypto.randomUUID(),payer,recipient,currency,maximum,purpose,stayId,note:'',amount:purpose==='payment'?moneyInput(maximum):''});
  }
  function submitExpense(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!expense)return;
    const draft=expense;
    void run(async()=>{
      const amount=parseMoneyCents(draft.amount);
      if(amount===null||amount<=0)throw new Error('Enter a positive amount with no more than two decimal places.');
      if(!validMoneyCurrency(draft.currency)||!draft.title.trim())throw new Error('Enter an expense name and three-letter currency.');
      if(draft.editRevision!==undefined){
        await resplitMoneyStay(client,tripId,draft.id,draft.editRevision,draft.selected);
        return;
      }
      const shares=draft.mode==='equal'?equalMoneyShares(amount,draft.selected):customMoneyShares(amount,draft.selected,draft.custom);
      await addMoneyExpense(client,{id:draft.id,trip_id:tripId,payer_id:userId,title:draft.title.trim(),
        kind:draft.kind,source_stay_id:draft.sourceStayId,currency:draft.currency,
        amount_cents:amount,split_mode:draft.mode,shares});
    },draft.editRevision!==undefined?'Stay split updated. Payment history preserved; balances recalculated.':'Expense recorded. Balances updated.',()=>setExpense(null));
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
  const myStay=stayPeople.find(person=>person.user_id===userId);
  const dateLabel=(value:string|null)=>value?new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z')):'No deadline';
  const revisedPaymentIds=new Set(ledger.revisedPaymentIds);
  const availablePair=(payer:string,recipient:string,currency:string)=>Math.max(0,
    (calculated.data.find(item=>item.debtor_id===payer&&item.creditor_id===recipient&&item.currency===currency)?.amount_cents??0)
    - pendingPairPayments(ledger.payments,payer,recipient,currency));
  const depositMaximum=(person:(typeof stayPeople)[number])=>staySplit?Math.min(
    Math.max(0,person.remainder_cents-person.pending_cents),availablePair(person.user_id,staySplit.payer_id,staySplit.currency)):0;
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
      {planDraft&&<section className="money-card money-editor" aria-label="Set deposit and due dates">
        <header className="money-card-head"><div><span className="roam-eyebrow">PLAN YOUR STAY PAYMENTS</span><h3>Set deposit &amp; due dates</h3></div><button className="travel-secondary" type="button" disabled={busy} onClick={()=>setPlanDraft(null)}>Cancel</button></header>
        <form className="travel-form" onSubmit={submitPlan}>
          <p className="money-note">Optional requests only. This does not charge anyone, create another expense, or record a payment. Requested deposits are recalculated from each traveler’s current share when the split changes.</p>
          <label className="travel-field">Deposit request (% of each share)<input inputMode="decimal" placeholder="e.g. 20" value={planDraft.percent} onChange={e=>{const percent=e.target.value;setPlanDraft(prev=>prev?{...prev,percent,depositDue:(parseDepositPercent(percent)??0)>0?prev.depositDue:''}:prev);}}/></label>
          <div className="travel-fields-two"><label className="travel-field">Deposit due (optional)<input type="date" disabled={(parseDepositPercent(planDraft.percent)??0)<=0} min="1900-01-01" max={planDraft.finalDue||'2200-12-31'} value={planDraft.depositDue} onChange={e=>setPlanDraft(prev=>prev?{...prev,depositDue:e.target.value}:prev)}/></label><label className="travel-field">Final payment due (optional)<input type="date" min={planDraft.depositDue||'1900-01-01'} max="2200-12-31" value={planDraft.finalDue} onChange={e=>setPlanDraft(prev=>prev?{...prev,finalDue:e.target.value}:prev)}/></label></div>
          <p className="money-note">Clear the percentage and dates to remove requests. Confirmed payments stay in the ledger.</p>
          <button className="primary" disabled={busy}>Save payment plan</button>
        </form>
      </section>}
      {expense&&<section className="money-card money-editor" aria-label={expense.editRevision!==undefined?'Edit split':expense.kind==='stay'?'Split accommodation':'Add expense'}>
        <header className="money-card-head"><div><span className="roam-eyebrow">SPLIT THE GOOD TIMES</span><h3>{expense.editRevision!==undefined?'Edit stay split':expense.kind==='stay'?'Split confirmed stay':'Add a shared expense'}</h3></div><button className="travel-secondary" disabled={busy} onClick={()=>setExpense(null)}>Cancel</button></header>
        <form className="travel-form" onSubmit={submitExpense}>
          <label className="travel-field">Expense name<input required maxLength={160} readOnly={expense.editRevision!==undefined} value={expense.title} onChange={e=>changeExpense('title',e.target.value)}/></label>
          <div className="travel-fields-two"><label className="travel-field">Total amount<input inputMode="decimal" placeholder="0.00" value={expense.amount} readOnly={expense.kind==='stay'} onChange={e=>changeExpense('amount',e.target.value)} required/></label><label className="travel-field">Currency<input value={expense.currency} readOnly={expense.kind==='stay'} maxLength={3} onChange={e=>changeExpense('currency',currencyText(e.target.value))} required pattern="[A-Z]{3}"/></label></div>
          <p className="money-note"><b>Paid by {name(expense.payer)}.</b> {expense.editRevision!==undefined?'The recorded payer, total and currency stay the same.':'Only record money you actually paid, not an estimate or planned purchase.'}</p>
          <fieldset className="money-select-people"><legend>Who is paying a share?</legend><p className="money-note">Select each traveler, including the recorded payer only if that traveler is paying a share.</p>
            {ledger.people.map(person=><label key={person.user_id} className="money-check-row"><span><input type="checkbox" checked={expense.selected.includes(person.user_id)} onChange={()=>changeExpense('selected',expense.selected.includes(person.user_id)?expense.selected.filter(id=>id!==person.user_id):[...expense.selected,person.user_id])}/>{name(person.user_id)}</span>
            {expense.mode==='custom'&&expense.selected.includes(person.user_id)?<input aria-label={'Custom share for '+name(person.user_id)} className="money-custom-input" inputMode="decimal" placeholder="0.00" value={expense.custom[person.user_id]??''} onChange={e=>changeExpense('custom',{...expense.custom,[person.user_id]:e.target.value})}/>:preview.find(x=>x.user_id===person.user_id)&&<strong>{formatMoney(preview.find(x=>x.user_id===person.user_id)!.amount_cents,expense.currency)}</strong>}</label>)}
          </fieldset>
          {expense.kind==='expense'&&<label className="travel-field">Split method<select value={expense.mode} onChange={e=>changeExpense('mode',e.target.value as ExpenseDraft['mode'])}><option value="equal">Equal among selected travelers</option><option value="custom">Custom amounts</option></select></label>}
          {preview.length>0&&<p className="money-note">{preview.length} selected · {formatMoney(preview.reduce((sum,x)=>sum+x.amount_cents,0),expense.currency)} allocated exactly. Extra cents in equal splits are assigned in stable traveler ID order.</p>}
          {expense.kind==='stay'&&<p className="money-note">{expense.editRevision!==undefined?'Changing the selected travelers updates equal shares. Confirmed deposits and payments remain credited exactly once. If someone paid more than their new share, a refund or reverse balance may be due. Existing pending reports stay in payment history and may require explicit review.':'Each confirmed stay total is recorded once. Existing deposits must be reported separately by either payment party and confirmed by the other.'}</p>}
          {expense.editRevision!==undefined&&staySplit?.shares.some(s=>!currentPeople.has(s.user_id))&&<p className="money-note"><b>Former trip travelers:</b> Only current members can be selected. Any payments already recorded for former travelers are retained.</p>}
          <button className="primary" disabled={busy||preview.length===0}>{expense.editRevision!==undefined?'Save updated split':expense.kind==='stay'?'Save stay split':'Save expense'}</button>
        </form>
      </section>}
      {payment&&<section className="money-card money-editor" aria-label="Record payment">
        <header className="money-card-head"><div><span className="roam-eyebrow">PAYMENT REPORT</span><h3>{payment.purpose==='deposit'?'Record a stay deposit / installment':'Record a balance payment'}</h3></div><button className="travel-secondary" disabled={busy} onClick={()=>setPayment(null)}>Cancel</button></header>
        <form className="travel-form" onSubmit={submitPayment}>
          <p className="money-note"><b>{name(payment.payer)} → {name(payment.recipient)}.</b> Report a payment already exchanged outside Roam. The other party must confirm the amount before it reduces any debt. {payment.purpose==='deposit'?'A deposit is specifically credited toward this stay share.':'A balance payment reduces the overall amount owed between these two travelers in this currency.'} Do not report the same transfer twice.</p>
          <label className="travel-field">Amount ({payment.currency})<input inputMode="decimal" value={payment.amount} placeholder="0.00" onChange={e=>setPayment(previous=>previous?{...previous,amount:e.target.value}:previous)} required/></label>
          <p className="money-note">Up to {formatMoney(payment.maximum,payment.currency)} available after pending reports. Partial payments are accepted.</p>
          <label className="travel-field">Note (optional)<input maxLength={160} value={payment.note} placeholder="e.g. First installment" onChange={e=>setPayment(previous=>previous?{...previous,note:e.target.value}:previous)}/></label>
          <p className="money-note">Never include payment account numbers, passwords, booking codes, or card information.</p>
          <button className="primary" disabled={busy}>Report {payment.purpose==='deposit'?'deposit':'payment'}</button>
        </form>
      </section>}
      <section className="money-card">
        <header className="money-card-head"><div><span className="roam-eyebrow">YOUR HOME BASE</span><h3><BedDouble size={22}/> Stay payments</h3></div>{confirmedStay&&!staySplit&&canApprove&&stayAmount!==null&&stayAmount>0&&<button className="primary" disabled={busy} onClick={()=>openExpense('stay')}>Split stay</button>}{staySplit&&canApprove&&<button className="primary" disabled={busy||!!expense||!!payment||!!planDraft} onClick={openStayEdit}>Edit split</button>}{staySplit&&canApprove&&<button className="travel-secondary" disabled={busy||!!expense||!!payment||!!planDraft} onClick={openPlan}>Set deposit &amp; due dates</button>}</header>
        {stays.length>1&&<label className="travel-field">Select confirmed stay<select value={confirmedStay?.id??''} disabled={busy||!!expense||!!payment||!!planDraft} onChange={event=>setSelectedStayId(event.target.value)}>{stays.map(stay=><option key={stay.id} value={stay.id}>{stay.name}{stay.city?' · '+stay.city:''}{stay.check_in?' · '+stay.check_in:''}</option>)}</select></label>}
        {confirmedStay&&<p className="money-note"><b>{confirmedStay.name}</b>{confirmedStay.check_in?' · '+confirmedStay.check_in:''}{confirmedStay.check_out?' – '+confirmedStay.check_out:''}</p>}
        {!confirmedStay?<p className="money-note">Confirm accommodation in Stay first, then an organizer who paid can divide its total.</p>:!staySplit?<p className="money-note">{stayAmount!=null?formatMoney(stayAmount,confirmedStay.price_currency)+' confirmed accommodation total.':'Add the confirmed stay total in Stay first.'} {canApprove?'Select the paying travelers when you create the split.':'An organizer who paid can record the stay split.'}</p>:<>
          <div className="money-stay-total"><span>{staySplit.title}<small>Recorded by {name(staySplit.payer_id)} · {staySplit.shares.length} selected travelers{(staySplit.split_revision??0)>0?' · Revised '+staySplit.split_revision+' time'+(staySplit.split_revision===1?'':'s'):''}</small></span><strong>{formatMoney(staySplit.amount_cents,staySplit.currency)}</strong></div>
          {(stayAmount!==staySplit.amount_cents||confirmedStay.price_currency!==staySplit.currency)&&<p className="money-note">This keeps the original recorded total and currency. Editing the stay price does not silently change the ledger; editing this split only updates the paying travelers.</p>}
          {hasPlan&&stayPlan&&<div className="money-plan-summary">
            <b>Payment plan {stayPlan.deposit_bps?'· '+String(stayPlan.deposit_bps/100)+'% deposit':''}</b>
            {myStay&&myStay.user_id!==staySplit.payer_id&&myStay.selected&&(()=>{const due=stayPlanAmounts(myStay.amount_cents,myStay.deposit_cents,stayPlan);return <div className="money-plan-your">
              <strong>Your accommodation payments</strong>
              {stayPlan.deposit_bps&&<div><span>Deposit due · {dateLabel(stayPlan.deposit_due)}</span><b>{due.deposit_remaining_cents===0?'Satisfied':formatMoney(due.deposit_remaining_cents,staySplit.currency)}</b><small>Requested {formatMoney(due.deposit_cents,staySplit.currency)}; confirmed stay deposits credited.</small></div>}
              <div><span>Final payment due · {dateLabel(stayPlan.final_due)}</span><b>{formatMoney(due.final_remaining_cents,staySplit.currency)}</b><small>Remaining total share including any unpaid deposit, before other offsets.</small></div>
            </div>;})()}
            {userId===staySplit.payer_id&&<p className="money-note">You are the recorded stay payer. No deposit or final payment is due to yourself.</p>}
            <small>Deposit due: {stayPlan.deposit_bps?dateLabel(stayPlan.deposit_due):'No deposit requested'} · Final payment due: {dateLabel(stayPlan.final_due)}. General shared-expense payments are netted separately below.</small>
          </div>}
          <p className="money-note"><b>Stay deposits / installments</b> are payments to the original stay payer that specifically credit an accommodation share. Balance payments below are general transfers toward the pair’s combined debt. Record each transfer only once.</p>
          {stayPeople.map(person=><div className="money-row" key={person.user_id}><div><b>{name(person.user_id)} {!person.selected&&<small>(no longer selected)</small>}</b><small>Share {formatMoney(person.amount_cents,staySplit.currency)} · confirmed deposits {formatMoney(person.deposit_cents,staySplit.currency)}{person.pending_cents>0?' · pending '+formatMoney(person.pending_cents,staySplit.currency):''}</small><small>{person.user_id===staySplit.payer_id?'Paid provider directly':person.overpaid_cents>0?formatMoney(person.overpaid_cents,staySplit.currency)+' paid beyond revised stay share; see net balance below':formatMoney(person.remainder_cents,staySplit.currency)+' remaining from stay share, before other offsets'}</small>{hasPlan&&stayPlan&&person.selected&&person.user_id!==staySplit.payer_id&&(()=>{const due=stayPlanAmounts(person.amount_cents,person.deposit_cents,stayPlan);return <div className="money-plan-row">{stayPlan.deposit_bps&&<small>Deposit due {dateLabel(stayPlan.deposit_due)}: <b>{due.deposit_remaining_cents===0?'Satisfied':formatMoney(due.deposit_remaining_cents,staySplit.currency)}</b> of {formatMoney(due.deposit_cents,staySplit.currency)}</small>}<small>Final payment due {dateLabel(stayPlan.final_due)}: <b>{formatMoney(due.final_remaining_cents,staySplit.currency)}</b> (before other offsets)</small></div>;})()}</div>{person.selected&&person.user_id!==staySplit.payer_id&&depositMaximum(person)>0&&(userId===person.user_id||userId===staySplit.payer_id)&&currentPeople.has(person.user_id)&&currentPeople.has(staySplit.payer_id)&&<button className="travel-secondary" disabled={busy} onClick={()=>openPayment(person.user_id,staySplit.payer_id,staySplit.currency,depositMaximum(person),'deposit',staySplit.source_stay_id)}>Report paid deposit</button>}</div>)}
        </>}
      </section>
      <section className="money-card">
        <header className="money-card-head"><div><span className="roam-eyebrow">WHAT’S LEFT TO SETTLE</span><h3><CircleDollarSign size={22}/> Who owes whom</h3></div></header>
        <p className="money-note">Balances combine expenses and confirmed deposits/payments for each pair in each currency. Record a balance payment for a general transfer (not a stay installment already reported above). No cross-currency conversion or debt reassignment.</p>
        {calculated.data.length===0?<p className="money-empty">No outstanding balances yet.</p>:calculated.data.map(item=><div className="money-row" key={item.currency+item.debtor_id+item.creditor_id}><div><b>{name(item.debtor_id)} {item.debtor_id===userId?'owe':'owes'} {name(item.creditor_id)}</b><strong>{formatMoney(item.amount_cents,item.currency)}</strong></div>{[item.debtor_id,item.creditor_id].includes(userId)&&currentPeople.has(item.debtor_id)&&currentPeople.has(item.creditor_id)&&availablePair(item.debtor_id,item.creditor_id,item.currency)>0&&<button className="travel-secondary" disabled={busy} onClick={()=>openPayment(item.debtor_id,item.creditor_id,item.currency,availablePair(item.debtor_id,item.creditor_id,item.currency),'payment')}>Record balance payment</button>}</div>)}
      </section>
      <section className="money-card">
        <header className="money-card-head"><div><span className="roam-eyebrow">TWO-PARTY CONFIRMATION</span><h3>Payment history</h3></div></header>
        {ledger.payments.length===0?<p className="money-empty">No payment reports yet. Use the balances or stay shares to record one.</p>:ledger.payments.map(item=><div key={item.id} className="money-row money-history-row"><div><b>{name(item.payer_id)} → {name(item.recipient_id)}</b><small>{item.purpose==='deposit'?'Stay deposit / installment':'Balance payment'} · Reported by {name(item.created_by)}</small><strong>{formatMoney(item.amount_cents,item.currency)}</strong>{item.note&&<small>{item.note}</small>}{item.status==='pending'&&revisedPaymentIds.has(item.id)&&<p className="money-revision-warning" role="note">Reported before a stay split changed. Confirm only if this transfer actually occurred; confirmation may create an overpayment or refund balance.</p>}{item.status==='pending'&&<small>Not counted until {name(item.created_by===item.payer_id?item.recipient_id:item.payer_id)} confirms.</small>}</div><div className="money-payment-actions"><span className={'money-status '+item.status}>{item.status==='pending'?'Awaiting confirmation':item.status}</span>{paymentReviewAllowed(item,userId)&&<><button className="primary" disabled={busy} onClick={()=>void run(()=>reviewMoneyPayment(client,tripId,item.id,'confirmed'),'Payment confirmed. Balances updated.')}>{revisedPaymentIds.has(item.id)?(item.recipient_id===userId?'Confirm received, possible credit':'Confirm paid, possible credit'):(item.recipient_id===userId?'Confirm received':'Confirm I paid')}</button><button className="travel-secondary" disabled={busy} onClick={()=>void run(()=>reviewMoneyPayment(client,tripId,item.id,'rejected'),'Payment disputed. Balance unchanged.')}>Dispute</button></>}{item.status==='pending'&&item.created_by===userId&&<button className="travel-secondary" disabled={busy} onClick={()=>void run(()=>reviewMoneyPayment(client,tripId,item.id,'cancelled'),'Payment report cancelled.')}>Cancel report</button>}</div></div>)}
      </section>
      <section className="money-card">
        <header className="money-card-head"><div><span className="roam-eyebrow">KEEP IT TRANSPARENT</span><h3><ReceiptText size={22}/> Expense history</h3></div></header>
        {!ledger.expenses.length?<p className="money-empty">No expenses recorded yet.</p>:ledger.expenses.map(item=><details className="money-expense-history" key={item.id}><summary><div><b>{item.title}</b><small>Paid by {name(item.payer_id)} · {item.split_mode} split · {item.shares.length} traveler{item.shares.length===1?'':'s'}</small></div><strong>{formatMoney(item.amount_cents,item.currency)}</strong></summary><div className="money-expense-shares">{item.shares.map(share=><div key={share.user_id}><span>{name(share.user_id)}{share.user_id===item.payer_id?' (own share)':''}</span><b>{formatMoney(share.amount_cents,item.currency)}</b></div>)}</div>{item.kind==='stay'&&ledger.revisions.filter(r=>r.expense_id===item.id).map(r=><div className="money-revision-history" key={r.id}><b>Split revision {r.revision} · {name(r.changed_by)}</b><small>{new Date(r.changed_at).toLocaleString()} · {r.previous_shares.length} → {r.revised_shares.length} selected travelers</small><details><summary>View change</summary>{r.previous_shares.map(s=><div key={'old'+s.user_id}>Before: {name(s.user_id)} · {formatMoney(s.amount_cents,item.currency)}</div>)}{r.revised_shares.map(s=><div key={'new'+s.user_id}>After: {name(s.user_id)} · {formatMoney(s.amount_cents,item.currency)}</div>)}</details></div>)}</details>)}
      </section>
    </>}
  </section>;
}
