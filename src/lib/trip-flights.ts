import type { SupabaseClient } from '@supabase/supabase-js';
import { validateFlightDraft, type FlightDraft, type FlightPerson, type TripFlight } from '@/lib/flight-board';

export class FlightBoardAccessError extends Error {
  constructor(){super('You no longer have access to this flight board.');this.name='FlightBoardAccessError';}
}
export async function loadFlightBoard(client:SupabaseClient,tripId:string){
  const {data,error}=await client.rpc('roam_flight_board_snapshot',{p_trip_id:tripId});
  if(error){if(error.code==='42501'||error.code==='PGRST301')throw new FlightBoardAccessError();throw new Error('Could not refresh the flight board.');}
  if(!data)throw new FlightBoardAccessError();
  if(!Array.isArray(data.flights)||!Array.isArray(data.people))throw new Error('Could not refresh the flight board.');
  return data as {flights:TripFlight[];people:FlightPerson[]};
}
/** Only explicitly editing your own flight retrieves the secret. Never join it
 * into the board snapshot, keep it in URL/query strings or log it. */
export async function getOwnFlightCode(client:SupabaseClient,tripId:string,flightId:string):Promise<string>{
  const {data,error}=await client.rpc('roam_my_flight_confirmation',{p_trip_id:tripId,p_flight_id:flightId});
  if(error)throw new Error('Could not load your private confirmation code.');
  return typeof data==='string'?data:'';
}
export async function saveFlight(client:SupabaseClient,tripId:string,draft:FlightDraft):Promise<void>{
  const f=validateFlightDraft(draft);
  const {error}=await client.rpc('roam_save_flight_details',{
    p_id:f.id,p_trip_id:tripId,p_direction:f.direction,p_airline:f.airline,p_flight_number:f.flightNumber,
    p_origin_iata:f.origin,p_destination_iata:f.destination,p_departure_date:f.departureDate,p_departure_time:f.departureTime,
    p_arrival_date:f.arrivalDate,p_arrival_time:f.arrivalTime,p_terminal:f.terminal||null,
    p_departure_terminal:f.departureTerminal||null,p_arrival_terminal:f.arrivalTerminal||null,
    p_departure_gate:f.departureGate||null,p_arrival_gate:f.arrivalGate||null,
    p_share_with_group:f.share,p_confirmation_code:f.confirmationCode||null,
  });
  // Do not expose raw DB error messages: validation errors can include bound
  // input. In particular, never surface a private confirmation code.
  if(error)throw new Error('Flight could not be saved. Check your details and current trip access, then try again.');
}
export async function deleteFlight(client:SupabaseClient,tripId:string,flightId:string):Promise<void>{
  const {error}=await client.from('trip_flights').delete().eq('trip_id',tripId).eq('id',flightId).select('id').single();
  if(error)throw new Error('Flight could not be removed. Refresh the board and try again.');
}
