import type { SupabaseClient } from '@supabase/supabase-js';
import type { MoneyExpense, MoneyPerson, MoneySettlement } from '@/lib/money-ledger';

export async function loadTripMoney(client: SupabaseClient, tripId: string) {
  const { data, error } = await client.rpc('roam_money_snapshot', { p_trip_id: tripId });
  if (error) throw new Error(error.message);
  if (!data || !Array.isArray(data.people) || !Array.isArray(data.expenses) || !Array.isArray(data.settlements)) {
    throw new Error('This trip ledger is unavailable.');
  }
  return data as { people: MoneyPerson[]; expenses: MoneyExpense[]; settlements: MoneySettlement[] };
}

export async function addMoneyExpense(client: SupabaseClient, data: Omit<MoneyExpense, 'created_at'>) {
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
