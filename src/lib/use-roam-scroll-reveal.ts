'use client';
import {useEffect,useRef} from 'react';

/** Progressive, restrained visual reveal. Elements remain fully rendered and
 * accessible without JS, reduced-motion users get no animation, and nothing
 * changes measuring, layout or horizontal touch scrolling. */
export function useRoamScrollReveal(rootSelector:string,updateKey:string){
  const seen=useRef(new WeakSet<Element>());
  useEffect(()=>{
    const root=document.querySelector(rootSelector);
    if(!root||!('IntersectionObserver' in window)||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const animations=new Set<Animation>();
    const observer=new IntersectionObserver(entries=>{
      for(const {target,isIntersecting} of entries){
        if(!isIntersecting||seen.current.has(target))continue;
        observer.unobserve(target);seen.current.add(target);
        if(!(target instanceof HTMLElement)||!target.animate)continue;
        const animation=target.animate([{opacity:.7,transform:'translateY(12px)'},{opacity:1,transform:'translateY(0)'}],{duration:460,easing:'cubic-bezier(.2,.72,.22,1)',fill:'none'});
        animations.add(animation);
        animation.onfinish=()=>animations.delete(animation);
      }
    },{rootMargin:'0px 0px -5% 0px',threshold:0.06});
    const selectors='.travel-section-title,.travel-stats,.roam-route-summary,.roam-chat-summary,.roam-weather,.flight-board,.roam-card-carousel,.roam-itinerary-board,.travel-empty,.money-card,.roam-chat,.travel-crew-grid,.rh-hero,.rh-trip-card,.rh-create';
    for(const element of root.querySelectorAll(selectors)){
      if(seen.current.has(element))continue;
      const rect=element.getBoundingClientRect();
      if(rect.top<window.innerHeight&&rect.bottom>=0){seen.current.add(element);continue;}
      observer.observe(element);
    }
    return()=>{observer.disconnect();for(const animation of animations)animation.cancel();};
  },[rootSelector,updateKey]);
}
