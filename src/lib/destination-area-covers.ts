import {exactDestinationArea} from './destination-areas';
import type {CoverAttribution} from './destination-cover-core';
/** Curated, license-verified representative landscapes. Bundling means these
 * defaults work even when Wikimedia is temporarily unavailable. */
export interface BundledAreaCover{url:string;attribution:CoverAttribution}
const regionCovers:Record<string,BundledAreaCover>={
  JP:{url:'/destination-covers/japan.jpg',attribution:{title:'Mount Fuji from Lake Kawaguchi (2015-10-26).jpg',artist:'Alpsdake',license:'CC BY-SA 4.0',source:'https://commons.wikimedia.org/wiki/File:Mount_Fuji_from_Lake_Kawaguchi_(2015-10-26).jpg',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/'}},
  europe:{url:'/destination-covers/europe.jpg',attribution:{title:'Aiguille du Goûter.jpg (European Alps)',artist:'Jacek Rużyczka',license:'CC BY-SA 4.0',source:'https://commons.wikimedia.org/wiki/File:Aiguille_du_Go%C3%BBter.jpg',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/'}},
};
export function bundledAreaCover(destination:string):BundledAreaCover|null{
  const area=exactDestinationArea(destination);
  return area?regionCovers[area.id]??null:null;
}
export function isBundledAreaCoverUrl(url:string):boolean{
  return Object.values(regionCovers).some(cover=>cover.url===url);
}
