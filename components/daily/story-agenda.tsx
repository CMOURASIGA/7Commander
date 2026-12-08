"use client";
import {useEffect,useState} from "react";
import {apiGet,dateBR} from "@/components/scrum/scrum-common";
import {SurfaceCard} from "@/components/ui/workspace-primitives";
type AgendaStory={id:string;project_id:string;projectName:string;title:string;responsible:string|null;due_date:string|null;workflow_stage:string;blocked:boolean;blocker_reason:string};
export function StoryAgenda(){
 const [rows,setRows]=useState<AgendaStory[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 async function load(){setLoading(true);setError("");try{setRows(await apiGet("/api/scrum/daily-selection"))}catch(e){setRows([]);setError(e instanceof Error?e.message:"Falha ao consultar pauta.")}finally{setLoading(false)}}
 useEffect(()=>{void load()},[]);
 return <SurfaceCard><div className="flex items-center justify-between gap-3"><div><h3 className="text-base font-semibold">Pauta de US</h3><p className="text-xs text-(--text-secondary)">User Stories selecionadas para conversar com a equipe.</p></div><button type="button" className="workspace-button-secondary px-3 py-2 text-xs" disabled={loading} onClick={()=>void load()}>Atualizar pauta</button></div>{loading?<p className="mt-3 text-sm">Carregando pauta...</p>:error?<p role="alert" className="mt-3 text-sm text-(--danger)">{error}</p>:!rows.length?<p className="mt-3 text-sm text-(--text-secondary)">Nenhuma US selecionada. Marque Incluir na Daily no Backlog ou na edição do Kanban de US.</p>:<div className="mt-3 space-y-2">{rows.map(s=><article key={s.id} className="rounded-lg border border-(--border) p-3"><a className="text-sm font-semibold underline" href={"/scrum/backlog?projectId="+encodeURIComponent(s.project_id)+"&itemId="+encodeURIComponent(s.id)}>{s.title}</a><p className="mt-1 text-xs text-(--text-secondary)">{s.projectName} · {s.workflow_stage.toUpperCase()} · {s.responsible||"Não atribuído"} · Prazo: {dateBR(s.due_date)}</p>{s.blocked&&<p className="mt-1 text-xs text-(--danger)">Impedimento: {s.blocker_reason||"Ativo"}</p>}</article>)}</div>}</SurfaceCard>;
}
