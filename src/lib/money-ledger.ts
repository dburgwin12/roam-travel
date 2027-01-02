/** Accounting-only ledger. All calculations use integer hundredths in the
 * original currency. No conversion, payment processing, or floating money math. */
export const MAX_MONEY_CENTS = 999_999_999_999;

export type MoneyShare = { user_id: string; amount_cents: number };
export type MoneyExpense = {
  id: string; trip_id: string; payer_id: string; title: string;
  kind: 'expense' | 'stay'; source_stay_id: string | null;
  currency: string; amount_cents: number; split_mode: 'equal' | 'custom';
  shares: MoneyShare[]; created_at: string; split_revision?:number;
};
export type MoneySettlement = {
  id: string; trip_id: string; payer_id: string; recipient_id: string;
  created_by: string; reviewed_by: string | null;
  status: 'pending' | 'confirmed' | 'rejected' | 'cancelled';
  purpose: 'deposit' | 'payment'; source_stay_id: string | null;
  currency: string; amount_cents: number; note: string | null;
  created_at: string; reviewed_at: string | null;
};
export type MoneyStayRevision={
  id:string; trip_id:string; expense_id:string; revision:number; changed_by:string; changed_at:string;
  previous_shares:MoneyShare[]; revised_shares:MoneyShare[];
};
export type MoneyBalance = { debtor_id: string; creditor_id: string; currency: string; amount_cents: number };
export type MoneyPerson = { user_id: string; display_name: string };

export function validMoneyCurrency(value: string): boolean { return /^[A-Z]{3}$/.test(value); }

export function parseMoneyCents(value: string): number | null {
  const text = value.trim();
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= MAX_MONEY_CENTS ? cents : null;
}

export function moneyInput(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error('Invalid money amount.');
  return Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
}

export function formatMoney(cents: number, currency: string): string {
  if (!Number.isSafeInteger(cents) || cents < 0 || !validMoneyCurrency(currency)) return 'Invalid amount';
  // Explicit ISO label disambiguates e.g. USD and CAD. Keep two places even
  // for currencies whose normal formatting defaults to zero.
  const [whole, fraction] = moneyInput(cents).split('.');
  return currency + ' ' + Number(whole).toLocaleString('en-US') + '.' + fraction;
}

function assertAmount(value: number, positive = false) {
  if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0) || value > MAX_MONEY_CENTS) {
    throw new Error('Money amounts must use whole cents.');
  }
}
function sumExact(a: number, b: number): number {
  const result = a + b;
  if (!Number.isSafeInteger(result)) throw new Error('The ledger amount exceeds the supported range.');
  return result;
}

export function equalMoneyShares(total: number, selected: string[]): MoneyShare[] {
  assertAmount(total, true);
  if (!selected.length || selected.length > 100 || new Set(selected).size !== selected.length || selected.some(id => !id)) {
    throw new Error('Select between one and 100 distinct paying travelers.');
  }
  const ids = [...selected].sort();
  const floor = Math.floor(total / ids.length), remainder = total % ids.length;
  return ids.map((user_id, index) => ({ user_id, amount_cents: floor + (index < remainder ? 1 : 0) }));
}

export function customMoneyShares(total: number, selected: string[], amounts: Record<string, string>): MoneyShare[] {
  assertAmount(total, true);
  if (!selected.length || selected.length > 100 || new Set(selected).size !== selected.length || selected.some(id => !id)) {
    throw new Error('Select between one and 100 distinct paying travelers.');
  }
  const shares = [...selected].sort().map(user_id => {
    const amount_cents = parseMoneyCents(amounts[user_id] ?? '');
    if (amount_cents === null || amount_cents <= 0) throw new Error('Enter a positive exact amount for each paying traveler.');
    return { user_id, amount_cents };
  });
  if (shares.reduce((sum, share) => sumExact(sum, share.amount_cents), 0) !== total) {
    throw new Error('The custom amounts must add up to the full expense.');
  }
  return shares;
}

export function expenseSharesAreValid(expense: Pick<MoneyExpense, 'amount_cents' | 'shares' | 'split_mode'>): boolean {
  try {
    assertAmount(expense.amount_cents, true);
    if (!expense.shares.length || expense.shares.length > 100) return false;
    const actual = [...expense.shares].sort((a, b) => a.user_id < b.user_id ? -1 : a.user_id > b.user_id ? 1 : 0);
    if (new Set(actual.map(x => x.user_id)).size !== actual.length || actual.some(s => !s.user_id)) return false;
    for (const share of actual) assertAmount(share.amount_cents, expense.split_mode === 'custom');
    if (actual.reduce((sum, share) => sumExact(sum, share.amount_cents), 0) !== expense.amount_cents) return false;
    if (expense.split_mode === 'equal') {
      return equalMoneyShares(expense.amount_cents, actual.map(s => s.user_id)).every((share, index) => share.amount_cents === actual[index].amount_cents);
    }
    return expense.split_mode === 'custom';
  } catch { return false; }
}

/** Pairwise net, not an unrelated multi-party debt reroute. Each confirmed
 * settlement offsets exactly one payer-recipient-currency edge. The payer's
 * own expense share creates no debt, even when explicitly selected. */
export function buildMoneyLedger(expenses: readonly MoneyExpense[], settlements: readonly MoneySettlement[]): MoneyBalance[] {
  const values = new Map<string, { left: string; right: string; currency: string; cents: number }>();
  const edge = (from: string, to: string, currency: string, cents: number) => {
    if (from === to || cents === 0) return;
    if (!validMoneyCurrency(currency) || !from || !to || !Number.isSafeInteger(cents)) throw new Error('Invalid ledger record.');
    const [left, right] = [from, to].sort();
    const key = JSON.stringify([currency, left, right]);
    const current = values.get(key)?.cents ?? 0;
    values.set(key, { left, right, currency, cents: sumExact(current, from === left ? cents : -cents) });
  };
  const seenExpenses = new Set<string>();
  for (const expense of expenses) {
    if (seenExpenses.has(expense.id)) continue;
    seenExpenses.add(expense.id);
    if (!expenseSharesAreValid(expense)) throw new Error('Invalid expense split.');
    for (const share of expense.shares) edge(share.user_id, expense.payer_id, expense.currency, share.amount_cents);
  }
  const seenSettlements = new Set<string>();
  for (const payment of settlements) {
    if (payment.status !== 'confirmed' || seenSettlements.has(payment.id)) continue;
    seenSettlements.add(payment.id);
    // Defense in depth: only a two-party reviewed record counts. A Supabase
    // trigger enforces immutable parties and the confirming counterparty.
    if (!payment.reviewed_by || payment.reviewed_by === payment.created_by ||
        ![payment.payer_id, payment.recipient_id].includes(payment.reviewed_by) ||
        ![payment.payer_id, payment.recipient_id].includes(payment.created_by)) throw new Error('Invalid payment confirmation.');
    assertAmount(payment.amount_cents, true);
    edge(payment.payer_id, payment.recipient_id, payment.currency, -payment.amount_cents);
  }
  return [...values.values()].filter(value => value.cents !== 0).map(value => ({
    debtor_id: value.cents > 0 ? value.left : value.right,
    creditor_id: value.cents > 0 ? value.right : value.left,
    currency: value.currency, amount_cents: Math.abs(value.cents),
  })).sort((a, b) => {
    const ka = JSON.stringify([a.currency, a.debtor_id, a.creditor_id]), kb = JSON.stringify([b.currency, b.debtor_id, b.creditor_id]);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

export function paymentReviewAllowed(payment: MoneySettlement, userId: string): boolean {
  return payment.status === 'pending' && userId !== payment.created_by &&
    [payment.payer_id, payment.recipient_id].includes(userId);
}

export function pendingPairPayments(settlements: readonly MoneySettlement[],payer:string,recipient:string,currency:string){
  const pending=new Map<string,number>();
  for(const s of settlements) if(s.status==='pending'&&s.payer_id===payer&&s.recipient_id===recipient&&s.currency===currency)pending.set(s.id,s.amount_cents);
  return [...pending.values()].reduce(sumExact,0);
}
export function stayDepositSummary(expense: MoneyExpense, settlements: readonly MoneySettlement[]) {
  if (expense.kind !== 'stay' || !expense.source_stay_id) throw new Error('Expected a recorded stay split.');
  const selected=new Map(expense.shares.map(share=>[share.user_id,share.amount_cents]));
  const rows=new Map(expense.shares.map(share=>[share.user_id,share.amount_cents]));
  // Preserve a visible row for a previously selected traveler who paid or
  // reported a deposit; no hidden credit or debt reassignment on re-split.
  for(const item of settlements)if(
    ['confirmed','pending'].includes(item.status)&&item.purpose==='deposit'&&item.source_stay_id===expense.source_stay_id&&
    item.currency===expense.currency&&item.recipient_id===expense.payer_id&&!rows.has(item.payer_id)
  )rows.set(item.payer_id,0);
  return [...rows].map(([user_id,amount_cents]) => {
    const deposits = new Map<string, number>(), pending=new Map<string,number>();
    for (const item of settlements) {
      if (item.purpose==='deposit'&&item.source_stay_id===expense.source_stay_id&&item.currency===expense.currency&&
          item.payer_id===user_id&&item.recipient_id===expense.payer_id) {
        if(item.status==='pending')pending.set(item.id,item.amount_cents);
        if(item.status==='confirmed'&&item.reviewed_by&&item.reviewed_by!==item.created_by&&
          [item.payer_id,item.recipient_id].includes(item.reviewed_by)&&[item.payer_id,item.recipient_id].includes(item.created_by))deposits.set(item.id,item.amount_cents);
      }
    }
    const deposit_cents=[...deposits.values()].reduce(sumExact,0), pending_cents=[...pending.values()].reduce(sumExact,0);
    return {user_id,amount_cents,deposit_cents,pending_cents,selected:selected.has(user_id),
      remainder_cents:user_id===expense.payer_id?0:Math.max(0,amount_cents-deposit_cents),
      overpaid_cents:user_id===expense.payer_id?0:Math.max(0,deposit_cents-amount_cents)};
  });
}

export type MoneyStayPlan={
  expense_id:string;trip_id:string;deposit_bps:number|null;deposit_due:string|null;final_due:string|null;
  revision:number;updated_by:string;updated_at:string;
};
export function parseDepositPercent(raw:string):number|null {
  const match=/^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(raw.trim());
  if(!match)return null;
  const result=Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'));
  return result>=0&&result<=10000?result:null;
}
export function depositTargetCents(share:number,bps:number|null,isPayer=false):number {
  assertAmount(share);
  if(bps!==null&&(!Number.isInteger(bps)||bps<0||bps>10000))throw new Error('Invalid deposit percent.');
  if(isPayer||!bps)return 0;
  // Integer half-up, safe even for the maximum allowed money amount.
  return Number((BigInt(share)*BigInt(bps)+BigInt(5000))/BigInt(10000));
}
export function stayPlanAmounts(share:number,confirmedDeposits:number,plan:Pick<MoneyStayPlan,'deposit_bps'>,isPayer=false) {
  assertAmount(share);
  if(!Number.isSafeInteger(confirmedDeposits)||confirmedDeposits<0)throw new Error('Invalid confirmed deposit amount.');
  const deposit=depositTargetCents(share,plan.deposit_bps,isPayer);
  return {deposit_cents:deposit,deposit_remaining_cents:isPayer?0:Math.max(0,deposit-confirmedDeposits),final_remaining_cents:isPayer?0:Math.max(0,share-confirmedDeposits)};
}
