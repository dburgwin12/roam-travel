'use client';
import {useId,useState} from 'react';
import {Download,Smartphone,ChevronDown,CheckCircle2} from 'lucide-react';
import {useRoamInstall} from '@/components/PwaInstallProvider';
import {manualInstallInstructions,type InstallOutcome} from '@/lib/pwa-install';
import './pwa-install.css';
export default function InstallRoam({compact=false}:{compact?:boolean}){
  const install=useRoamInstall();
  const [expanded,setExpanded]=useState(false);
  const [result,setResult]=useState<InstallOutcome|null>(null);
  const instructionId=useId();
  if(!install.ready||install.installed)return null;
  const instructions=manualInstallInstructions(install.device);
  async function click(){
    if(install.busy)return;
    if(!install.nativePrompt){setExpanded(current=>!current);return;}
    const outcome=await install.requestInstall();
    setResult(outcome);
    if(outcome!=='accepted')setExpanded(true);
  }
  return <aside className={'roam-install'+(compact?' roam-install-compact':'')} aria-label="Install Roam">
    <div className="roam-install-row">
      {!compact&&<div className="roam-install-icon"><Smartphone size={22} aria-hidden="true"/></div>}
      {!compact&&<div className="roam-install-copy"><strong>Take Roam with you</strong><small>Add it to your Home Screen for easy access on your phone.</small></div>}
      <button type="button" className="roam-install-button" disabled={install.busy} onClick={()=>void click()} aria-expanded={expanded} aria-controls={instructionId}>
        <Download size={17} aria-hidden="true"/>{install.busy?'Opening install…':'Install Roam'}{!install.nativePrompt&&<ChevronDown size={15} aria-hidden="true"/>}
      </button>
    </div>
    {result==='accepted'&&<p className="roam-install-status" role="status"><CheckCircle2 size={16}/> Installation accepted. Finish any browser steps and look for Roam on your Home Screen or app launcher.</p>}
    {result==='dismissed'&&<p className="roam-install-status" role="status">No problem. You can install later using your browser menu.</p>}
    {result==='failed'&&<p className="roam-install-status" role="status">The browser prompt was unavailable. Try the manual steps below.</p>}
    <div hidden={!expanded} id={instructionId} className="roam-install-instructions">
      <h4>{instructions.title}</h4><ol>{instructions.steps.map(step=><li key={step}>{step}</li>)}</ol>
      {instructions.note&&<p>{instructions.note}</p>}
      <button type="button" className="roam-install-close" onClick={()=>setExpanded(false)}>Close instructions</button>
    </div>
  </aside>;
}
