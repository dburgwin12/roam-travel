/** Local deterministic country and travel-region suggestions. No location
 * provider is required to select a recognized broad destination. */
export type DestinationArea={kind:'country'|'region';id:string;name:string;aliases:readonly string[];commonsName?:string;coverFile?:string};
const codes='AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
const display=new Intl.DisplayNames(['en'],{type:'region'});
const special:Record<string,{name?:string;aliases?:string[];commonsName?:string;coverFile?:string}>={
  JP:{name:'Japan',aliases:['Nippon','Nihon'],coverFile:'Mount Fuji from Lake Kawaguchi (2015-10-26).jpg'},
  GB:{name:'United Kingdom',aliases:['UK','Great Britain','Britain','United Kingdom of Great Britain and Northern Ireland']},
  US:{name:'United States',aliases:['USA','U.S.A.','US','United States of America','America'],commonsName:'the United States'},
  KR:{name:'South Korea',aliases:['Republic of Korea','Korea, South']},KP:{name:'North Korea',aliases:['DPRK']},
  TR:{name:'Türkiye',aliases:['Turkey','Turkiye'],commonsName:'Turkey'},
  CZ:{name:'Czechia',aliases:['Czech Republic'],commonsName:'the Czech Republic'},
  CI:{name:"Côte d’Ivoire",aliases:['Ivory Coast','Cote d Ivoire'],commonsName:"Ivory Coast"},
  TW:{name:'Taiwan',aliases:['Republic of China']},VN:{name:'Vietnam',aliases:['Viet Nam']},
  BO:{name:'Bolivia',aliases:['Bolivia (Plurinational State of)']},
  RU:{name:'Russia',aliases:['Russian Federation']},MM:{name:'Myanmar',aliases:['Burma']},
  NL:{name:'Netherlands',aliases:['Holland'],commonsName:'the Netherlands'},PH:{name:'Philippines',commonsName:'the Philippines'},
  AE:{name:'United Arab Emirates',aliases:['UAE'],commonsName:'the United Arab Emirates'},
  BS:{name:'Bahamas',aliases:['The Bahamas'],commonsName:'the Bahamas'},
};
const countries:DestinationArea[]=codes.map(id=>({kind:'country',id,name:special[id]?.name??display.of(id)??id,aliases:[id,...(special[id]?.aliases??[])],commonsName:special[id]?.commonsName,coverFile:special[id]?.coverFile}));
const regions:DestinationArea[]=[
  {kind:'region',id:'europe',name:'Europe',aliases:['European continent'],coverFile:'Aiguille du Goûter.jpg'},
  {kind:'region',id:'asia',name:'Asia',aliases:['Asian continent']},
  {kind:'region',id:'africa',name:'Africa',aliases:['African continent'],coverFile:'African landscape.jpg'},
  {kind:'region',id:'north-america',name:'North America',aliases:['Northern America']},
  {kind:'region',id:'south-america',name:'South America',aliases:['Southern America']},
  {kind:'region',id:'oceania',name:'Oceania',aliases:['Australasia']},
  {kind:'region',id:'caribbean',name:'Caribbean',aliases:['The Caribbean','West Indies']},
  {kind:'region',id:'central-america',name:'Central America',aliases:[]},
  {kind:'region',id:'latin-america',name:'Latin America',aliases:[]},
  {kind:'region',id:'southeast-asia',name:'Southeast Asia',aliases:['South-East Asia','South East Asia']},
  {kind:'region',id:'east-asia',name:'East Asia',aliases:['Eastern Asia']},
  {kind:'region',id:'south-asia',name:'South Asia',aliases:['Southern Asia']},
  {kind:'region',id:'central-asia',name:'Central Asia',aliases:[]},
  {kind:'region',id:'middle-east',name:'Middle East',aliases:['The Middle East']},
  {kind:'region',id:'western-europe',name:'Western Europe',aliases:['West Europe']},
  {kind:'region',id:'eastern-europe',name:'Eastern Europe',aliases:['East Europe']},
  {kind:'region',id:'northern-europe',name:'Northern Europe',aliases:['North Europe']},
  {kind:'region',id:'southern-europe',name:'Southern Europe',aliases:['South Europe']},
  {kind:'region',id:'mediterranean',name:'Mediterranean',aliases:['The Mediterranean','Mediterranean region']},
];
const all=[...regions,...countries];
function norm(value:string){return value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/[.’']/gu,'').replace(/[-\s]+/g,' ');}
export function exactDestinationArea(value:string):DestinationArea|null{
  const query=norm(value);if(!query)return null;
  const canonical=all.filter(area=>norm(area.name)===query);if(canonical.length===1)return canonical[0];
  const aliases=all.filter(area=>area.aliases.some(alias=>norm(alias)===query));
  return aliases.length===1?aliases[0]:null;
}
export function searchDestinationAreas(value:string):DestinationArea[]{
  if(value.length>120||value.includes(',')||/[\x00-\x1f\x7f]/u.test(value))return [];
  const query=norm(value);if(query.length<2)return [];
  const exact=exactDestinationArea(value);
  const matches=all.filter(area=>area!==exact&&(norm(area.name).startsWith(query)||area.aliases.some(alias=>norm(alias).startsWith(query)))).sort((a,b)=>a.name.localeCompare(b.name,'en'));
  return [...(exact?[exact]:[]),...matches].slice(0,5);
}
/** Only a named area drawn from the local list can form a Commons category. */
export function areaLandscapeRequest(area:DestinationArea):URL{
  const url=new URL('https://commons.wikimedia.org/w/api.php');
  url.search=new URLSearchParams({action:'query',list:'categorymembers',cmtitle:'Category:Landscapes of '+(area.commonsName??area.name),cmtype:'file',cmlimit:'50',format:'json',formatversion:'2',origin:'*'}).toString();
  return url;
}
export function areaLandscapeCandidates(data:unknown):string[]{
  const members=(data as {query?:{categorymembers?:{ns?:number;title?:string}[]}}|null)?.query?.categorymembers;
  if(!Array.isArray(members))return [];
  return members.slice(0,50).flatMap(row=>{
    const filename=row.ns===6&&typeof row.title==='string'&&row.title.startsWith('File:')?row.title.slice(5):'';
    if(!/\.(?:jpe?g|webp|png)$/i.test(filename)||!/(?:\blandscape\b|\bpanorama\b|\bmountains?\b|\bcoast\b|\bvalley\b|\blake\b|\bforest\b|\bwaterfall\b|\bscenery\b|\blandscape[s]?\b)/i.test(filename.replace(/_/g,' '))||/\b(?:map|painting|drawing|historic|historical|satellite|postcard|illustration|flag|chart|diagram)\b/i.test(filename))return [];
    return [filename];
  }).slice(0,6);
}
