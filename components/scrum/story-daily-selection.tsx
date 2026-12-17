"use client";
import {useEffect,useState} from "react";
import {apiGet,apiPost} from "@/components/scrum/scrum-common";
export function StoryDailySelection({projectId,storyId}:{projectId:string;storyId:string}){
 const [selected,setSelected]=useState(false),[busy,setBusy]=useState(true),[error,setError]=useState(""),[loaded,setLoaded]=useState(false),[eligible,setEligible]=useState(false);
 useEffect(()=>{let alive=true;setBusy(true);setLoaded(false);setError("");
 void apiGet("/api/scrum/daily-selection?projectId="+encodeURIComponent(projectId)+"&storyId="+encodeURIComponent(storyId)).then(d=>{if(alive){setSelected(d.selected===true);setEligible(d.eligible===true);setLoaded(true)}}).catch(e=>{if(alive)setError(e.message)}).finally(()=>{if(alive)setBusy(false)});return()=>{alive=false};},[projectId,storyId]);
 async function change(value:boolean){setBusy(true);setError("");try{const d=await apiPost("/api/scrum/daily-selection",{projectId,storyId,selected:value});setSelected(d.selected===true)}catch(e){setError(e instanceof Error?e.message:"Não foi possível salvar a seleção.")}finally{setBusy(false)}}
 return <div className="col-span-2 rounded-lg border border-(--border) p-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected} disabled={busy||!loaded||!eligible} onChange={e=>void change(e.target.checked)}/> Incluir na Daily</label><p className="mt-1 text-xs text-(--text-secondary)">{loaded&&!eligible?"US concluída ou cancelada não integra a Daily.":"Pauta pessoal de discussão. A seleção é salva imediatamente e não altera a US."}</p>{busy&&<p role="status" className="text-xs">Processando seleção...</p>}{error&&<p role="alert" className="text-xs text-(--danger)">{error}</p>}</div>;
}
