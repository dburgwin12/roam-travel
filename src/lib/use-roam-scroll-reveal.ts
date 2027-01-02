'use client';
import {useEffect,useRef} from 'react';

// Independent visual surfaces, not their enclosing carousel/itinerary/flight
// containers: nested transforms would double the movement and mask controls.
const surfaces=[
  '.sectiontop','.experience','.planneditem','.plannerhead','.emptytrip','.bannerinner',
  '.rh-greeting','.rh-hero','.rh-stats>article','.rh-section-head','.rh-trip-card','.rh-empty','.rh-create',
  '.travel-section-title','.travel-stats>button','.roam-chat-summary','.roam-route-summary',
  '.roam-itinerary-board>header','.roam-itinerary-event','.roam-weather',
  '.flight-panel','.travel-card','.travel-empty','.money-card','.roam-chat',
  '.travel-crew-grid>.panel','.share-invite-panel','.roam-cover-settings','.roam-trip-delete',
  '[data-roam-reveal-item]',
].join(',');
const cardSelector='.experience,.rh-trip-card,.travel-card,.roam-itinerary-event,.travel-stats>button,.rh-stats>article';

function stagger(element:HTMLElement){
  if(!element.matches(cardSelector)||!element.parentElement)return 0;
  const siblings=Array.from(element.parentElement.children).filter(child=>child.matches(cardSelector));
  return Math.max(0,siblings.indexOf(element)%3)*85;
}

/** Progressive scroll reveal. Content is normal without JavaScript; only
 * offscreen surfaces are prepared. Focus and reduced motion always reveal
 * immediately. MutationObserver catches asynchronously loaded trip data. */
export function useRoamScrollReveal(rootSelector:string,updateKey:string){
  const seen=useRef(new WeakSet<Element>());
  useEffect(()=>{
    const root=document.querySelector(rootSelector);
    if(!root||!('IntersectionObserver' in window))return;
    const media=window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame=0;
    const tracked=new Set<HTMLElement>();

    function clear(element:HTMLElement,markSeen=false){
      if(markSeen)seen.current.add(element);
      observer.unobserve(element);
      element.removeAttribute('data-roam-reveal');
      element.style.removeProperty('--roam-reveal-delay');
      tracked.delete(element);
    }
    function reveal(element:HTMLElement){
      if(seen.current.has(element))return;
      seen.current.add(element);
      observer.unobserve(element);
      if(media.matches){clear(element,true);return;}
      element.dataset.roamReveal='entering';
    }
    const observer=new IntersectionObserver(entries=>{
      for(const {target,isIntersecting} of entries){
        if(isIntersecting&&target instanceof HTMLElement&&tracked.has(target))reveal(target);
      }
    },{rootMargin:'0px 0px -3% 0px',threshold:0.01});

    function scan(){
      if(media.matches)return;
      for(const element of root!.querySelectorAll<HTMLElement>(surfaces)){
        if(seen.current.has(element)||tracked.has(element))continue;
        // If both the outer card and an inner widget matched, animate only
        // the outer surface so opacity/translation do not compound.
        if(element.parentElement?.closest(surfaces))continue;
        const rect=element.getBoundingClientRect();
        if(rect.width===0||rect.height===0)continue;
        // Never hide content already well inside the viewport on hydration
        // or after navigation; still prepare partially entering surfaces.
        const visible=rect.top<window.innerHeight*.62&&rect.bottom>0&&rect.left<window.innerWidth&&rect.right>0;
        const track=element.closest('.roam-carousel-track');
        const horizontallyVisible=!track||(rect.left<track.getBoundingClientRect().right-6&&rect.right>track.getBoundingClientRect().left+6);
        if(rect.bottom<=0||(visible&&horizontallyVisible)){seen.current.add(element);continue;}
        tracked.add(element);
        element.style.setProperty('--roam-reveal-delay',stagger(element)+'ms');
        element.dataset.roamReveal='pending';
        observer.observe(element);
      }
      // Avoid retaining unmounted cards during long trip planning sessions.
      for(const element of tracked)if(!root!.contains(element))clear(element);
    }
    const queue=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(scan);};
    function finished(event:Event){
      if(event.target instanceof HTMLElement&&event.target.dataset.roamReveal==='entering')clear(event.target,true);
    }
    function focus(event:FocusEvent){
      const element=event.target instanceof Element?event.target.closest<HTMLElement>('[data-roam-reveal]'):null;
      if(element&&root!.contains(element))clear(element,true);
    }
    function motionChanged(){
      if(media.matches){for(const element of [...tracked])clear(element,true);}
      else queue();
    }
    const mutations=new MutationObserver(queue);
    mutations.observe(root,{childList:true,subtree:true});
    root.addEventListener('animationend',finished);
    root.addEventListener('focusin',focus as EventListener);
    media.addEventListener('change',motionChanged);
    window.addEventListener('resize',queue,{passive:true});
    scan();
    return()=>{
      cancelAnimationFrame(frame);mutations.disconnect();observer.disconnect();
      root.removeEventListener('animationend',finished);root.removeEventListener('focusin',focus as EventListener);
      media.removeEventListener('change',motionChanged);window.removeEventListener('resize',queue);
      for(const element of [...tracked])clear(element);
    };
  },[rootSelector,updateKey]);
}
