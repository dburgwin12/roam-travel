'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Globe2, MapPin, Search } from 'lucide-react';
import { searchDestinationCities } from '@/lib/destination-cover';
import { citySearchRequest, destinationLabel, type DestinationCity } from '@/lib/destination-cover-core';
import { searchDestinationAreas,exactDestinationArea,type DestinationArea } from '@/lib/destination-areas';
import './destination-field.css';
type DestinationChoice={kind:'city';city:DestinationCity}|{kind:'area';area:DestinationArea};

interface DestinationFieldProps {
  id:string;
  value:string;
  onChange:(value:string,selection:DestinationCity|null)=>void;
  label?:string;
  placeholder?:string;
  disabled?:boolean;
  required?:boolean;
  allowAreas?:boolean;
}

export default function DestinationField({id,value,onChange,label='Destination',placeholder='City, country',disabled=false,required=true,allowAreas=false}:DestinationFieldProps){
  const listId=useId();
  const statusId=useId();
  const [focused,setFocused]=useState(false);
  const [composing,setComposing]=useState(false);
  const [chosen,setChosen]=useState('');
  const [options,setOptions]=useState<DestinationCity[]>([]);
  const [searched,setSearched]=useState('');
  const [loading,setLoading]=useState(false);
  const [active,setActive]=useState(-1);
  const blurTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const areas=allowAreas?searchDestinationAreas(value):[];
  const exactArea=allowAreas?exactDestinationArea(value):null;
  const current:DestinationChoice[]=[...areas.map(area=>({kind:'area' as const,area})),...(searched===value?options:[]).map(city=>({kind:'city' as const,city}))];
  const valid=Boolean(citySearchRequest(value));
  const open=focused&&!disabled&&!composing&&value!==chosen&&current.length>0;

  useEffect(()=>{
    if(!focused||disabled||composing||value===chosen||!valid||exactArea)return;
    const controller=new AbortController();
    let live=true;
    setLoading(true);
    const timer=setTimeout(()=>{
      void searchDestinationCities(value,controller.signal).then(results=>{
        if(live){setOptions(results);setSearched(value);setActive(-1);setLoading(false);}
      });
    },320);
    return()=>{live=false;clearTimeout(timer);controller.abort();};
  },[value,focused,disabled,composing,chosen,valid,exactArea]);
  useEffect(()=>()=>{if(blurTimer.current)clearTimeout(blurTimer.current);},[]);

  function choose(choice:DestinationChoice){
    const selected=choice.kind==='city'?destinationLabel(choice.city):choice.area.name;
    setChosen(selected);setFocused(false);setActive(-1);setLoading(false);
    onChange(selected,choice.kind==='city'?choice.city:null);
  }
  function keyDown(event:KeyboardEvent<HTMLInputElement>){
    if(event.key==='Escape'){
      if(open){event.preventDefault();setFocused(false);setActive(-1);}
      return;
    }
    if(event.key==='ArrowDown'&&current.length){
      event.preventDefault();setFocused(true);setActive(index=>(index+1)%current.length);
    }else if(event.key==='ArrowUp'&&current.length){
      event.preventDefault();setFocused(true);setActive(index=>index<=0?current.length-1:index-1);
    }else if(event.key==='Enter'&&open&&active>=0&&current[active]){
      event.preventDefault();choose(current[active]);
    }
    // Enter with no active suggestion keeps the normal form submit. Manual
    // destinations always work even when the provider is unavailable.
  }
  return <div className="roam-destination-field">
    <label htmlFor={id}>{label}</label>
    <div className="rdf-input-wrap">
      <input id={id} value={value} maxLength={200} required={required} disabled={disabled}
        autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={open}
        aria-controls={listId} aria-describedby={statusId}
        aria-activedescendant={open&&active>=0?listId+'-'+active:undefined}
        placeholder={placeholder}
        onFocus={()=>{if(blurTimer.current)clearTimeout(blurTimer.current);setFocused(true);}}
        onBlur={()=>{blurTimer.current=setTimeout(()=>{setFocused(false);setActive(-1);},120);}}
        onChange={event=>{setChosen('');setFocused(true);setActive(-1);onChange(event.target.value,null);}}
        onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}
        onKeyDown={keyDown}/>
      <Search size={17} className="rdf-search-icon" aria-hidden="true"/>
      {open&&<ul id={listId} role="listbox" aria-label="Destination suggestions" className="rdf-suggestions">
        {current.map((choice,index)=><li key={choice.kind==='city'?'city-'+choice.city.id:'area-'+choice.area.id} id={listId+'-'+index} role="option" aria-selected={index===active}
          className={index===active?'rdf-option rdf-active':'rdf-option'}
          onMouseEnter={()=>setActive(index)} onPointerDown={event=>event.preventDefault()} onClick={()=>choose(choice)}>
          <>{choice.kind==='area'?<><Globe2 size={17} aria-hidden="true"/><span><strong>{choice.area.name}</strong><small>{choice.area.kind==='country'?'Country':'Region'}</small></span></>:<><MapPin size={17} aria-hidden="true"/><span><strong>{choice.city.name}, {choice.city.country}</strong>{choice.city.region&&choice.city.region!==choice.city.name&&choice.city.region!==choice.city.country&&<small>{choice.city.region}</small>}</span></>}</>
        </li>)}
      </ul>}
    </div>
    <p id={statusId} className="rdf-status" aria-live="polite">{focused&&!disabled&&value!==chosen&&valid
      ?current.length?'Choose a suggestion or keep your own destination.':loading||searched!==value?'Looking up cities…':current.length?'Choose a suggestion or keep your own destination.':'No matching city found. You can still enter your destination manually.'
      :allowAreas?'Choose a country, region, or city. Add city stops for detailed weather.':'Choose a city and country for location-specific photos and weather.'}</p>
  </div>;
}
