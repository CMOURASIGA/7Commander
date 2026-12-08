"use client";
import {useEffect,useRef,useState} from "react";
import {apiGet,apiPost,dateBR} from "@/components/scrum/scrum-common";
import {SurfaceCard} from "@/components/ui/workspace-primitives";
type AgendaStory={id:string;project_id:string;projectName:string;title:string;responsible:string|null;due_date:string|null;workflow_stage:string;blocked:boolean;blocker_reason:string};
type StoryComment={id:string;story_id:string;author_email:string;content:string;created_at:string};
function StoryAgendaDrawer({story,onClose}:{story:AgendaStory;onClose:()=>void}){
 const [comments,setComments]=useState<StoryComment[]>([]),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[comment,setComment]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const alive=useRef(true),closeRef=useRef<HTMLButtonElement>(null),pending=useRef(false);
 async function readComments(){
  const data=await apiGet("/api/scrum/stories?projectId="+encodeURIComponent(story.project_id));
  if(!Array.isArray(data?.stories)||!data.stories.some((s:{id:string})=>s.id===story.id)||!Array.isArray(data?.comments))throw Error("Não foi possível consultar a US e seu histórico.");
  return (data.comments as StoryComment[]).filter(c=>c.story_id===story.id).sort((a,b)=>a.created_at.localeCompare(b.created_at));
 }
 async function refresh(){setLoading(true);setError("");try{const rows=await readComments();if(alive.current)setComments(rows)}catch(e){if(alive.current)setError(e instanceof Error?e.message:"Histórico indisponível.")}finally{if(alive.current)setLoading(false)}}
 useEffect(()=>{alive.current=true;closeRef.current?.focus();void refresh();return()=>{alive.current=false}},[story.id,story.project_id]);
 useEffect(()=>{function escape(e:KeyboardEvent){if(e.key==="Escape"&&!pending.current)onClose()}window.addEventListener("keydown",escape);return()=>window.removeEventListener("keydown",escape)},[onClose]);
 async function submit(){
  const content=comment.trim();if(!content||content.length>4000||pending.current)return;
  pending.current=true;setSaving(true);setError("");setNotice("");
  try{
   await apiPost("/api/scrum/stories",{action:"comment",projectId:story.project_id,storyId:story.id,content});
   if(!alive.current)return;
   setComment("");setNotice("Comentário registrado na US.");
   try{const rows=await readComments();if(alive.current)setComments(rows)}catch{if(alive.current)setError("Comentário salvo. Não foi possível atualizar o histórico; use Atualizar histórico.")}
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:"Não foi possível registrar o comentário.")}
  finally{pending.current=false;if(alive.current)setSaving(false)}
 }
 return <div className="fixed inset-0 z-[100]">
  <button type="button" aria-label="Fechar detalhes da US" className="absolute inset-0 bg-black/40" disabled={saving} onClick={onClose}/>
  <aside role="dialog" aria-modal="true" aria-labelledby="daily-story-title" className="relative ml-auto h-dvh w-full max-w-2xl overflow-y-auto border-l border-(--border) bg-(--bg-surface) p-5 shadow-2xl sm:p-6">
   <header className="flex items-start justify-between gap-3 border-b border-(--border) pb-4"><div><p className="text-xs text-(--text-secondary)">Daily · Pauta de US</p><h2 id="daily-story-title" className="mt-1 text-lg font-semibold">{story.title}</h2><p className="mt-1 text-xs text-(--text-secondary)">{story.projectName}</p></div><button ref={closeRef} type="button" className="workspace-button-secondary px-3 py-2 text-xs" disabled={saving} onClick={onClose}>Fechar</button></header>
   <dl className="mt-4 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-(--text-secondary)">Status</dt><dd>{story.workflow_stage.toUpperCase()}</dd></div><div><dt className="text-xs text-(--text-secondary)">Prazo</dt><dd>{dateBR(story.due_date)}</dd></div><div className="col-span-2"><dt className="text-xs text-(--text-secondary)">Responsável</dt><dd>{story.responsible||"Não atribuído"}</dd></div>{story.blocked&&<div className="col-span-2 text-(--danger)"><dt className="text-xs">Impedimento</dt><dd>{story.blocker_reason||"Ativo"}</dd></div>}</dl>
   <section className="mt-5 border-t border-(--border) pt-4"><h3 className="text-sm font-semibold">Registrar acompanhamento</h3><p className="mt-1 text-xs text-(--text-secondary)">O comentário será salvo no histórico original da US, igual ao Backlog.</p><textarea aria-label="Comentário da US" className="workspace-input mt-3 w-full" rows={4} maxLength={4000} value={comment} disabled={saving} onChange={e=>setComment(e.target.value)} placeholder="Registrar decisão, alinhamento ou acompanhamento da Daily..."/><div className="mt-2 flex items-center justify-between gap-2"><span className="text-xs text-(--text-secondary)">{comment.length}/4000</span><button type="button" className="workspace-button-primary px-4 py-2 text-sm" disabled={saving||loading||!comment.trim()} onClick={()=>void submit()}>{saving?"Registrando...":"Comentar"}</button></div>{notice&&<p role="status" className="mt-2 text-sm">{notice}</p>}{error&&<p role="alert" className="mt-2 text-sm text-(--danger)">{error}</p>}</section>
   <section className="mt-5 border-t border-(--border) pt-4"><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Histórico de comentários</h3><button type="button" className="workspace-button-secondary px-3 py-2 text-xs" disabled={loading||saving} onClick={()=>void refresh()}>Atualizar histórico</button></div>{loading?<p className="mt-3 text-sm text-(--text-secondary)">Carregando histórico...</p>:comments.length?comments.map(c=><article key={c.id} className="mt-2 rounded-lg bg-(--bg-muted) p-3 text-xs"><p className="text-(--text-secondary)">{c.author_email} · {new Date(c.created_at).toLocaleString("pt-BR")}</p><p className="mt-1 whitespace-pre-wrap break-words">{c.content}</p></article>):!error&&<p className="mt-3 text-xs text-(--text-secondary)">Nenhum comentário registrado.</p>}</section>
  </aside>
 </div>;
}
export function StoryAgenda(){
 const [rows,setRows]=useState<AgendaStory[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[opened,setOpened]=useState<AgendaStory|null>(null);
 async function load(){setLoading(true);setError("");try{setRows(await apiGet("/api/scrum/daily-selection"))}catch(e){setRows([]);setError(e instanceof Error?e.message:"Falha ao consultar pauta.")}finally{setLoading(false)}}
 useEffect(()=>{void load()},[]);
 return <><SurfaceCard><div className="flex items-center justify-between gap-3"><div><h3 className="text-base font-semibold">Pauta de US</h3><p className="text-xs text-(--text-secondary)">User Stories selecionadas para conversar com a equipe.</p></div><button type="button" className="workspace-button-secondary px-3 py-2 text-xs" disabled={loading} onClick={()=>void load()}>Atualizar pauta</button></div>{loading?<p className="mt-3 text-sm">Carregando pauta...</p>:error?<p role="alert" className="mt-3 text-sm text-(--danger)">{error}</p>:!rows.length?<p className="mt-3 text-sm text-(--text-secondary)">Nenhuma US selecionada. Marque Incluir na Daily no Backlog ou na edição do Kanban de US.</p>:<div className="mt-3 space-y-2">{rows.map(s=><button type="button" key={s.id} onClick={()=>setOpened(s)} className="block w-full rounded-lg border border-(--border) p-3 text-left hover:bg-(--bg-muted)"><span className="block text-sm font-semibold">{s.title}</span><span className="mt-1 block text-xs text-(--text-secondary)">{s.projectName} · {s.workflow_stage.toUpperCase()} · {s.responsible||"Não atribuído"} · Prazo: {dateBR(s.due_date)}</span>{s.blocked&&<span className="mt-1 block text-xs text-(--danger)">Impedimento: {s.blocker_reason||"Ativo"}</span>}</button>)}</div>}</SurfaceCard>{opened&&<StoryAgendaDrawer key={opened.id} story={opened} onClose={()=>setOpened(null)}/>}</>;
}
