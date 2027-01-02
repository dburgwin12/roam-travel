'use client';
import { Children,useEffect,useId,useRef,useState,type ReactNode } from 'react';
import { ChevronLeft,ChevronRight } from 'lucide-react';
import { carouselCounter,carouselTarget,visibleCarouselRange } from '@/lib/travel-carousel';
import './travel-card-carousel.css';

type State={overflow:boolean;first:number;last:number;atStart:boolean;atEnd:boolean};
const initial:State={overflow:false,first:0,last:0,atStart:true,atEnd:true};
export default function TravelCardCarousel({children,label,desktopPreview=false}:{children:ReactNode;label:string;desktopPreview?:boolean}){
  const trackId=useId();
  const count=Children.count(children);
  const track=useRef<HTMLDivElement>(null);
  const [state,setState]=useState<State>(initial);

  useEffect(()=>{
    const element=track.current;
    if(!element)return;
    let frame=0;
    const update=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const viewport=element.getBoundingClientRect();
        const overflow=element.scrollWidth-element.clientWidth>3;
        const range=visibleCarouselRange(Array.from(element.children,child=>child.getBoundingClientRect()),viewport);
        const next:State={overflow,...range,atStart:element.scrollLeft<=3,atEnd:element.scrollWidth-element.clientWidth-element.scrollLeft<=3};
        setState(previous=>Object.keys(next).every(key=>next[key as keyof State]===previous[key as keyof State])?previous:next);
      });
    };
    element.addEventListener('scroll',update,{passive:true});
    window.addEventListener('resize',update,{passive:true});
    const resize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(update);
    resize?.observe(element);
    Array.from(element.children).forEach(child=>resize?.observe(child));
    update();
    return()=>{cancelAnimationFrame(frame);resize?.disconnect();element.removeEventListener('scroll',update);window.removeEventListener('resize',update);};
  },[count]);

  function move(direction:-1|1){
    const element=track.current;
    if(!element)return;
    const target=element.children[carouselTarget(state.first,state.last,count,direction)];
    if(!target)return;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const left=element.scrollLeft+target.getBoundingClientRect().left-element.getBoundingClientRect().left;
    element.scrollTo({left,behavior:reduced?'auto':'smooth'});
  }
  const controls=count>1&&state.overflow;
  return <section className={'roam-card-carousel'+(desktopPreview?' roam-carousel-desktop-preview':'')} aria-label={label}>
    <div className={'travel-card-grid roam-carousel-track'+(count===1?' roam-carousel-single':'')} id={trackId} ref={track} tabIndex={controls?0:undefined} aria-label={controls?label+' (scroll horizontally)':undefined}>{children}</div>
    {controls&&<div className="roam-carousel-nav"><button type="button" aria-label={'Previous '+label} aria-controls={trackId} disabled={state.atStart} onClick={()=>move(-1)}><ChevronLeft size={21}/></button><span aria-live="polite" aria-atomic="true">{carouselCounter(state.first,state.last,count)}</span><button type="button" aria-label={'Next '+label} aria-controls={trackId} disabled={state.atEnd} onClick={()=>move(1)}><ChevronRight size={21}/></button></div>}
  </section>;
}
