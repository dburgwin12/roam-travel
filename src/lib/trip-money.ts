import type { SupabaseClient } from '@supabase/supabase-js';
import type { MoneyExpense, MoneyPerson, MoneySettlement, MoneyStayRevision, MoneyStayPlan } from '@/lib/money-ledger';

export async function loadTripMoney(client: SupabaseClient, tripId: string) {
  const { data, error } = await client.rpc('roam_money_snapshot', { p_trip_id: tripId });
  if (error) throw new Error(error.message);
  if (!data || !Array.isArray(data.people) || !Array.isArray(data.expenses) || !Array.isArray(data.settlements)) {
    throw new Error('This trip ledger is unavailable.');
  }
  return {...data,revisions:Array.isArray(data.revisions)?data.revisions:[],revised_payment_ids:Array.isArray(data.revised_payment_ids)?data.revised_payment_ids:[],plans:Array.isArray(data.plans)?data.plans:[]} as { people: MoneyPerson[]; expenses: MoneyExpense[]; settlements: MoneySettlement[]; revisions: MoneyStayRevision[]; revised_payment_ids:string[];plans:MoneyStayPlan[] };
}

export async function addMoneyExpense(client: SupabaseClient, data: Omit<MoneyExpense, 'created_at'|'split_revision'>) {
  const { error } = await client.from('trip_money_expenses').insert(data);
  if (error) throw new Error(error.message);
}

export async function reportMoneyPayment(client: SupabaseClient, data: Omit<MoneySettlement, 'status' | 'created_at' | 'reviewed_at' | 'reviewed_by'>) {
  const { error } = await client.from('trip_money_settlements').insert(data);
  if (error) throw new Error(error.message);
}

export async function reviewMoneyPayment(client: SupabaseClient, tripId: string, id: string, status: 'confirmed' | 'rejected' | 'cancelled') {
  const { error } = await client.from('trip_money_settlements').update({ status }).eq('trip_id', tripId).eq('id', id).eq('status', 'pending').select('id').single();
  if (error) throw new Error(error.message);
}

export async function resplitMoneyStay(client:SupabaseClient,tripId:string,id:string,expectedRevision:number,selected:string[]){
  const {data,error}=await client.rpc('roam_resplit_stay',{p_trip_id:tripId,p_expense_id:id,p_expected_revision:expectedRevision,p_selected:selected});
  if(error)throw new Error(error.code==='40001'?'This stay split changed. Refresh Money and reopen Edit split.':error.message);
  if(!Number.isInteger(data)||data<expectedRevision)throw new Error('Unable to confirm the updated stay split.');
}

export async function saveMoneyStayPlan(client:SupabaseClient,tripId:string,expenseId:string,revision:number,depositBps:number|null,depositDue:string|null,finalDue:string|null){
  const {data,error}=await client.rpc('roam_save_stay_plan',{p_trip_id:tripId,p_expense_id:expenseId,p_expected_revision:revision,p_deposit_bps:depositBps,p_deposit_due:depositDue,p_final_due:finalDue});
  if(error)throw new Error(error.code==='40001'?'Payment plan changed. Refresh Money and reopen the editor.':error.message);
  if(!Number.isInteger(data)||data<=revision)throw new Error('Could not confirm payment plan save.');
}
