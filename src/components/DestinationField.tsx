'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { MapPin, Search } from 'lucide-react';
import { searchDestinationCities } from '@/lib/destination-cover';
import { citySearchRequest, destinationLabel, type DestinationCity } from '@/lib/destination-cover-core';
import './destination-field.css';

interface DestinationFieldProps {
  id:string;
  value:string;
  onChange:(value:string,selection:DestinationCity|null)=>void;
  label?:string;
  placeholder?:string;
  disabled?:boolean;
  required?:boolean;
}

export default function DestinationField({id,value,onChange,label='Destination',placeholder='City, country',disabled=false,required=true}:DestinationFieldProps){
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
  const current=searched===value?options:[];
  const valid=Boolean(citySearchRequest(value));
  const open=focused&&!disabled&&!composing&&value!==chosen&&current.length>0;

  useEffect(()=>{
    if(!focused||disabled||composing||value===chosen||!valid)return;
    const controller=new AbortController();
    let live=true;
    setLoading(true);
    const timer=setTimeout(()=>{
      void searchDestinationCities(value,controller.signal).then(results=>{
        if(live){setOptions(results);setSearched(value);setActive(-1);setLoading(false);}
      });
    },320);
    return()=>{live=false;clearTimeout(timer);controller.abort();};
  },[value,focused,disabled,composing,chosen,valid]);
  useEffect(()=>()=>{if(blurTimer.current)clearTimeout(blurTimer.current);},[]);

  function choose(city:DestinationCity){
    const selected=destinationLabel(city);
    setChosen(selected);setFocused(false);setActive(-1);setLoading(false);
    onChange(selected,city);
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
        {current.map((city,index)=><li key={city.id} id={listId+'-'+index} role="option" aria-selected={index===active}
          className={index===active?'rdf-option rdf-active':'rdf-option'}
          onMouseEnter={()=>setActive(index)} onPointerDown={event=>event.preventDefault()} onClick={()=>choose(city)}>
          <MapPin size={17} aria-hidden="true"/><span><strong>{city.name}, {city.country}</strong>{city.region&&city.region!==city.name&&city.region!==city.country&&<small>{city.region}</small>}</span>
        </li>)}
      </ul>}
    </div>
    <p id={statusId} className="rdf-status" aria-live="polite">{focused&&!disabled&&value!==chosen&&valid
      ?loading||searched!==value?'Looking up cities…':current.length?'Choose a suggestion or keep your own destination.':'No matching city found. You can still enter your destination manually.'
      :'Choose a city and country for location-specific photos and weather.'}</p>
  </div>;
}
