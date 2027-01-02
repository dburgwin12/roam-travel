export type CardBounds={left:number;right:number};
/** Geometry-only calculation shared by ResizeObserver and scroll listeners. */
export function visibleCarouselRange(cards:readonly CardBounds[],viewport:CardBounds,tolerance=2){
  const full=cards.map((card,index)=>({card,index})).filter(({card})=>card.left>=viewport.left-tolerance&&card.right<=viewport.right+tolerance);
  if(full.length)return {first:full[0].index,last:full[full.length-1].index};
  let best=0,max=-1;
  cards.forEach((card,index)=>{
    const overlap=Math.max(0,Math.min(card.right,viewport.right)-Math.max(card.left,viewport.left));
    if(overlap>max){max=overlap;best=index;}
  });
  return {first:best,last:best};
}
export function carouselCounter(first:number,last:number,count:number){
  return first===last?(first+1)+' of '+count:(first+1)+'–'+(last+1)+' of '+count;
}
export function carouselTarget(first:number,last:number,count:number,direction:-1|1){
  const pageSize=Math.max(1,last-first+1);
  return Math.max(0,Math.min(count-1,first+direction*pageSize));
}
