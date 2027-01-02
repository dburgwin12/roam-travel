/** Display names are user-chosen labels, never inferred from a login address. */
export function validProfileName(raw:unknown):string|null{
  if(typeof raw!=='string'||/[<>@\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(raw))return null;
  const name=raw.trim().replace(/\s+/gu,' ');
  if(!name||[...name].length>60||!/\p{L}/u.test(name))return null;
  return name;
}
export function profileNameError(raw:unknown):string|null{
  if(typeof raw==='string'&&raw.includes('@'))return 'Use your name, not an email address.';
  return validProfileName(raw)?null:'Enter a display name of 1–60 characters.';
}
/** Preserve current path/params by gating in place, not rewriting invite URLs. */
export function requiresProfileName(pathname:string|null):boolean{
  return Boolean(pathname&&/^\/(dashboard|trips|invite|join)(?:\/|$)/.test(pathname));
}
