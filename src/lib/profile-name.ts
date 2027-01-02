import type { SupabaseClient } from '@supabase/supabase-js';
import {profileNameError,validProfileName} from './profile-name-core';

/** Read only the authenticated user's profile. RLS enforces the same boundary. */
export async function getOwnProfileName(client:SupabaseClient,userId:string):Promise<string|null>{
  const {data,error}=await client.from('profiles').select('display_name').eq('id',userId).maybeSingle();
  if(error)throw error;
  return validProfileName(data?.display_name);
}
export async function saveOwnProfileName(client:SupabaseClient,userId:string,raw:string):Promise<string>{
  const invalid=profileNameError(raw);if(invalid)throw new Error(invalid);
  const display_name=validProfileName(raw)!;
  const {data:auth,error:authError}=await client.auth.getUser();
  if(authError||auth.user?.id!==userId||!auth.user.email_confirmed_at)throw new Error('Your verified session has expired. Sign in again.');
  const {data,error}=await client.from('profiles').upsert({id:userId,display_name},{onConflict:'id'}).select('display_name').single();
  if(error)throw error;
  const saved=validProfileName(data?.display_name);
  if(saved!==display_name)throw new Error('Could not verify your display name. Please retry.');
  return saved;
}
