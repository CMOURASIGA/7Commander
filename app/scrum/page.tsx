"use client";
import { AgileWorkspaceNav } from "@/components/scrum/agile-workspace-nav";
import {ScrumKairosActions} from "@/components/scrum/scrum-kairos-actions";
import Link from "next/link";
import SprintReport from "@/components/scrum/sprint-report";
import {PublicReportSettings} from "@/components/scrum/public-report-settings";
import {useState} from "react";
import {historicalMetrics} from "@/lib/scrum/historical-metrics";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {PageIntro,SurfaceCard} from "@/components/ui/workspace-primitives";
import {ScrumSelectors,useScrumData,apiPost,today,addDays,dateBR} from "@/components/scrum/scrum-common";

export default function ScrumPage(){
 const data=useScrumData();const confirm=useConfirm();
 const [drawer,setDrawer]=useState(false);const [saving,setSaving]=useState(false);
 const [editingSprintId,setEditingSprintId]=useState("");
 const [form,setForm]=useState({name:"",goal:"",startDate:today(),endDate:addDays(today(),14)});
 const selected=data.sprints.find(s=>s.id===data.sprintId);
 const linked=data.stories.filter(st=>st.sprint_id===data.sprintId);
 const overdue=linked.filter(st=>!["closed","cancelled"].includes(st.workflow_stage)&&st.due_date&&st.due_date<today()).length;
 const blocked=linked.filter(st=>st.workflow_stage!=="cancelled"&&st.blocked).length;
 const finished=linked.filter(st=>st.workflow_stage==="closed").length;
 const backlogged=data.stories.filter(st=>!st.sprint_id&&st.workflow_stage!=="cancelled").length;
 const estimated=linked.reduce((n,st)=>n+Number(st.story_points||0),0);
 const avgPoints=linked.filter(st=>st.story_points!==null).length?estimated/linked.filter(st=>st.story_points!==null).length:0;
 const complexity=avgPoints===0?"Sem estimativa":avgPoints<=1.5?"Baixa":avgPoints<=2.75?"Média":"Alta";
 const delivered=linked.filter(st=>st.actual_end_date);
 const onTime=delivered.filter(st=>st.due_date&&st.actual_end_date!<=st.due_date).length;
 const late=delivered.filter(st=>st.due_date&&st.actual_end_date!>st.due_date).length;
 const plannedCount=linked.filter(st=>st.due_date).length;
 const estimatedCount=linked.filter(st=>st.story_points!==null&&Number(st.story_points)>0).length;
 const assignedCount=linked.filter(st=>st.responsible?.trim()).length;
 const sprintHealth=data.loading||data.error?"Indisponível":!selected?"Não avaliada":selected.status==="closed"?"Encerrada":overdue||blocked?"Crítica":selected.end_date<today()?"Prazo encerrado":selected.status==="planned"&&selected.start_date>today()?"Não iniciada":!linked.length||estimatedCount<linked.length||assignedCount<linked.length||plannedCount<linked.length?"Atenção":selected.status==="planned"?"Aguardando início":"Em acompanhamento";
 const history=selected&&!data.loading&&!data.error?historicalMetrics(data.events,data.eventsComplete,selected.id,selected.start_date,selected.end_date<today()?selected.end_date:today()):null;
 const completedSprints=data.sprints.filter(s=>s.status==="closed");
 const velocity=completedSprints.map(s=>({name:s.name,points:data.stories.filter(st=>st.sprint_id===s.id&&st.workflow_stage==="closed"&&st.story_points!==null).reduce((n,st)=>n+Number(st.story_points),0)}));
 async function submit(){if(!data.projectId||saving||!form.name.trim())return;setSaving(true);data.setError("");
 try{await apiPost("/api/scrum",{action:editingSprintId?"edit_sprint":"create_sprint",projectId:data.projectId,...form,...(editingSprintId?{sprintId:editingSprintId}:{})});setDrawer(false);setEditingSprintId("");setForm(f=>({...f,name:"",goal:""}));await data.refresh();}
 catch(e){data.setError(e instanceof Error?e.message:"Falha ao salvar Sprint.");}finally{setSaving(false)}}
 function editSprint(){if(!selected||selected.status==="closed")return;setForm({name:selected.name,goal:selected.goal||"",startDate:selected.start_date,endDate:selected.end_date});setEditingSprintId(selected.id);setDrawer(true);}
 async function changeStatus(value:string){if(!selected)return;
 if(value==="closed"&&!await confirm({title:"Encerrar Sprint?",description:"A Sprint será encerrada definitivamente. Todas as US vinculadas ficarão protegidas contra alterações e exclusões.",confirmLabel:"Encerrar Sprint",tone:"danger"}))return;
 setSaving(true);try{await apiPost("/api/scrum",{action:"update_sprint",projectId:data.projectId,sprintId:selected.id,status:value});await data.refresh()}catch(e){data.setError(e instanceof Error?e.message:"Falha ao mudar Sprint")}finally{setSaving(false)}}
 return <section className="space-y-3">
      <AgileWorkspaceNav context={data.projects.find(p=>p.id===data.projectId)?.name}/>
   <PageIntro eyebrow="Gestão de projetos" title="Scrum e Sprints" description="Planeje as Sprints e acompanhe execução, impedimentos e entregas." aside={<button className="workspace-button-primary rounded-lg px-4 py-2 text-sm" onClick={()=>{setEditingSprintId("");setForm({name:"",goal:"",startDate:today(),endDate:addDays(today(),14)});setDrawer(true)}}>+ Criar Sprint</button>}/>
   <div className="flex justify-end"><SprintReport key={data.projectId} projectId={data.projectId} projectName={data.projects.find(p=>p.id===data.projectId)?.name||""} sprintId={data.sprintId} disabled={!data.projectId||data.loading||!!data.error}/></div>
   <SurfaceCard>
     <ScrumSelectors projects={data.projects} projectId={data.projectId} onProject={data.setProjectId}
       sprints={data.sprints} sprintId={data.sprintId} onSprint={data.setSprintId}/>
     {data.error ? <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-(--border) bg-(--bg-muted) p-3">
       <div className="min-w-0 flex-1">
         <p className="text-sm font-semibold text-(--danger)">{data.sprints.length?"Consulta parcial do Scrum":"Falha ao consultar Sprints"}</p>
         <p className="mt-1 text-xs text-(--text-secondary)">{data.error}</p>
         <p className="mt-1 text-xs text-(--text-secondary)">A falha de consulta não exclui nem altera Sprints cadastradas.</p>
       </div>
       <button type="button" disabled={data.loading} className="workspace-button-secondary text-xs"
         onClick={()=>void data.refresh()}>Reconsultar</button>
     </div> : null}
   </SurfaceCard>
   {data.projectId&&<PublicReportSettings key={data.projectId} projectId={data.projectId}/>}
   {selected?<SurfaceCard>
     <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">{selected.name}</h2><p className="mt-1 text-sm text-(--text-secondary)">Meta: {selected.goal||"Não definida"} · {dateBR(selected.start_date)} a {dateBR(selected.end_date)}</p></div>
      <div className="flex flex-wrap items-center gap-2">{selected.status!=="closed"&&<button type="button" disabled={saving} className="workspace-button-secondary rounded-lg px-3 py-2 text-xs" onClick={editSprint}>Editar Sprint</button>}<label className="text-xs">Situação da Sprint<select className="workspace-select mt-1 w-full" disabled={saving||selected.status==="closed"} value={selected.status} onChange={e=>void changeStatus(e.target.value)}><option value="planned">Planejada</option><option value="active">Ativa</option><option value="closed">Encerrada</option></select></label></div>
     </div>
     <div className="mt-3 grid gap-3 lg:grid-cols-2"><div className="rounded-lg border border-(--border) p-3"><p className="text-xs text-(--text-secondary)">Saúde da Sprint</p><p className={"mt-1 text-xl font-medium "+(sprintHealth==="Crítica"?"text-(--danger)":sprintHealth==="Atenção"||sprintHealth==="Prazo encerrado"?"text-(--warning)":"")}>{sprintHealth}</p><p className="mt-2 text-xs text-(--text-secondary)">{overdue} atrasadas · {blocked} impedidas · {linked.length-plannedCount} sem prazo</p></div><div className="rounded-lg border border-(--border) p-3"><p className="text-sm font-medium">Cobertura do planejamento</p>{[["Estimativas",estimatedCount],["Responsáveis",assignedCount],["Prazos",plannedCount]].map(([label,n])=><div key={label} className="mt-2 flex items-center gap-2 text-xs"><span className="w-24">{label}</span><div className="h-2 flex-1 rounded-full bg-(--bg-muted)"><div className="h-full rounded-full bg-blue-600" style={{width:(linked.length?Number(n)/linked.length*100:0)+"%"}}/></div><span>{n}/{linked.length}</span></div>)}</div></div>
     <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">{[["US vinculadas",linked.length],["Concluídas",finished],["Canceladas",linked.filter(s=>s.workflow_stage==="cancelled").length],["Em execução",linked.filter(s=>s.workflow_stage==="active").length],["Atrasadas",overdue],["Impedimentos",blocked],["Pontos entregues",linked.filter(s=>s.workflow_stage==="closed").reduce((n,s)=>n+Number(s.story_points||0),0)]].map(([name,value])=><div className="rounded-lg border border-(--border) p-3" key={name}><p className="text-xs text-(--text-secondary)">{name}</p><p className={"mt-1 text-2xl font-medium tabular-nums "+((name==="Atrasadas"||name==="Impedimentos")&&Number(value)>0?"text-(--danger)":"")}>{value}</p></div>)}</div>
     <div className="mt-4"><div className="flex justify-between text-xs"><span>Progresso por US concluída</span><strong>{linked.length?Math.round(finished/linked.length*100):0}%</strong></div><div className="mt-2 h-2 rounded-full bg-(--border)"><div className="h-2 rounded-full bg-blue-600" style={{width:(linked.length?finished/linked.length*100:0)+"%"}}/></div></div>
     <div className="mt-4 grid gap-3 md:grid-cols-2"><div className="rounded-lg border border-(--border) p-3"><p className="font-medium text-sm">Atenção da equipe</p><p className="mt-2 text-sm">{overdue} US atrasadas e {blocked} bloqueadas nesta Sprint.</p></div><div className="rounded-lg border border-(--border) p-3"><p className="font-medium text-sm">Próximas decisões</p><p className="mt-2 text-sm">{linked.filter(s=>s.workflow_stage==="resolved").length} US aguardando validação; {backlogged} US disponíveis no backlog.</p></div></div>

     <div className="mt-5 border-t border-(--border) pt-4">
       <h3 className="text-sm font-semibold">Indicadores de planejamento e execução</h3>
       <div className="mt-3 grid gap-3 md:grid-cols-3">
         <div className="rounded-lg border border-(--border) p-3"><p className="text-xs text-(--text-secondary)">Complexidade estimada da Sprint</p><p className="mt-1 text-xl font-semibold">{complexity}</p><p className="text-xs">Média de {avgPoints.toFixed(1)} pontos por US estimada · {estimated} pontos previstos</p></div>
         <div className="rounded-lg border border-(--border) p-3"><p className="text-xs text-(--text-secondary)">Entregas realizadas</p><p className="mt-1 text-xl font-semibold">{delivered.length} / {plannedCount}</p><p className="text-xs">US com data real / US com data prevista</p></div>
         <div className="rounded-lg border border-(--border) p-3"><p className="text-xs text-(--text-secondary)">Pontualidade das entregas</p><p className="mt-1 text-xl font-semibold">{onTime} no prazo · {late} atrasadas</p><p className="text-xs">Calculado a partir das datas previstas e reais</p></div>
       </div>
       <div className="mt-4 grid gap-3 md:grid-cols-2">
         <div className="rounded-lg border border-(--border) p-3"><p className="text-sm font-medium">Distribuição de complexidade das US</p>
           {[1,2,3,4].map(n=><div key={n} className="mt-2 flex items-center gap-2 text-xs"><span className="w-14">Pontos {n}</span><div className="h-3 flex-1 overflow-hidden rounded-full bg-(--bg-muted)"><div className="h-3 rounded-full bg-(--accent)" style={{width:(linked.length?100*linked.filter(st=>Number(st.story_points)===n).length/linked.length:0)+"%"}}/></div><span className="w-6 text-right">{linked.filter(st=>Number(st.story_points)===n).length}</span></div>)}
         </div>
         <div className="rounded-lg border border-(--border) p-3"><p className="text-sm font-medium">Entregas previstas e efetivas</p>
           {([["Previstas",plannedCount],["Realizadas",delivered.length],["No prazo",onTime],["Atrasadas",late]] as const).map(([label,n])=><div key={label} className="mt-2 flex items-center gap-2 text-xs"><span className="w-20">{label}</span><div className="h-3 flex-1 overflow-hidden rounded-full bg-(--bg-muted)"><div className="h-3 rounded-full bg-(--accent)" style={{width:(plannedCount?Math.min(100,100*n/plannedCount):0)+"%"}}/></div><span className="w-6 text-right">{n}</span></div>)}
         </div>
       </div>
       <p className="mt-3 text-xs text-(--text-secondary)">Complexidade: média até 1,5 = baixa; acima de 1,5 até 2,75 = média; acima de 2,75 = alta. Critério configurado para esta versão, não é uma classificação oficial do Scrum.</p>
     </div>
     <div className="mt-4 grid gap-3 lg:grid-cols-2"><div className="rounded-lg border border-(--border) p-3"><h3 className="text-sm font-medium">Distribuição da execução</h3>{[["Não iniciadas",["new","ready"]],["Em execução",["active"]],["Em validação",["resolved","review"]],["Rejeitadas",["rejected","rework"]],["Concluídas",["closed"]],["Canceladas",["cancelled"]]].map(([label,keys])=>{const count=linked.filter(st=>(keys as string[]).includes(st.workflow_stage)).length;return <div key={String(label)} className="mt-2 flex items-center gap-2 text-xs"><span className="w-24">{label}</span><div className="h-2 flex-1 rounded-full bg-(--bg-muted)"><div className="h-full rounded-full bg-blue-600" style={{width:(linked.length?count/linked.length*100:0)+"%"}}/></div><span>{count}</span></div>})}</div><div className="rounded-lg border border-(--border) p-3"><h3 className="text-sm font-medium">Pontos concluídos por Sprint encerrada</h3>{data.error||data.loading?<p className="mt-2 text-xs">Dados indisponíveis.</p>:velocity.length?velocity.map((v,i)=><div key={i} className="mt-2 flex justify-between gap-2 text-sm"><span>{v.name}</span><span>{v.points} pt</span></div>):<p className="mt-2 text-xs text-(--text-secondary)">Sem Sprints encerradas para comparação.</p>}<p className="mt-2 text-xs text-(--text-secondary)">Valores atuais dos registros encerrados; não são snapshots históricos. Indicadores históricos abaixo utilizam eventos auditados.</p></div></div>
     <section className="mt-4 rounded-lg border border-(--border) p-3"><h3 className="font-medium">Indicadores históricos da Sprint</h3>{!history?<p className="mt-2 text-sm text-(--text-secondary)">Histórico indisponível ou incompleto.</p>:<><div className="mt-3 grid gap-2 sm:grid-cols-3">{[["Lead time",history.lead===null?"Sem amostra":history.lead.toFixed(1)+" dias",history.leadSamples+" US"],["Cycle time",history.cycle===null?"Sem amostra":history.cycle.toFixed(1)+" dias",history.cycleSamples+" US"],["Taxa de rejeição",history.rejectionRate===null?"Sem amostra":(history.rejectionRate*100).toFixed(1)+"%",history.rejected+"/"+history.reviews+" avaliações"]].map(([label,value,n])=><div key={label} className="rounded-lg border border-(--border) p-3"><p className="text-xs">{label}</p><p className="text-xl font-medium">{value}</p><p className="text-xs text-(--text-secondary)">{n}</p></div>)}</div><h4 className="mt-4 text-sm font-medium">Burndown · US restantes</h4>{history.points.length?<div className="mt-2 overflow-x-auto"><svg role="img" aria-label="Burndown de US restantes" viewBox="0 0 640 180" className="w-full min-w-[320px]"><line x1="40" y1="145" x2="620" y2="145" stroke="currentColor" opacity=".25"/><polyline fill="none" stroke="#2563eb" strokeWidth="3" points={history.points.map((p,i)=>(40+580*i/Math.max(1,history.points.length-1))+","+(145-120*p.remaining/Math.max(1,...history.points.map(x=>x.remaining)))).join(" ")}/><text x="40" y="170" fontSize="11" fill="currentColor">{history.points[0].date}</text><text x="620" y="170" textAnchor="end" fontSize="11" fill="currentColor">{history.points[history.points.length-1].date}</text></svg><p className="text-xs">Último registro: {history.points[history.points.length-1].remaining} US restantes</p></div>:<p className="mt-2 text-xs text-(--text-secondary)">Sem linha de base auditada suficiente para reconstrução.</p>}</>}<p className="mt-2 text-xs text-(--text-secondary)">Lead time: criação até encerramento. Cycle time: primeira execução até encerramento. Rejeição: avaliações rejeitadas / avaliações registradas. Burndown por quantidade de US, não pontos.</p></section>
     <div className="mt-4 flex flex-wrap items-center gap-2">
       <Link href={"/scrum/kanban?projectId="+encodeURIComponent(data.projectId)+"&sprintId="+encodeURIComponent(selected.id)} className="workspace-button-primary rounded-lg px-4 py-2 text-sm">Abrir Kanban da Sprint</Link>
       <Link href={"/scrum/backlog?projectId="+encodeURIComponent(data.projectId)+"&sprintId="+encodeURIComponent(selected.id)} className="workspace-button-secondary rounded-lg px-4 py-2 text-sm">Gerenciar backlog</Link>
     </div>
    </SurfaceCard>:<SurfaceCard><p className="text-sm text-(--text-secondary)">{data.loading ? "Carregando..." : data.error ? "Consulta indisponível. Verifique a mensagem de erro acima antes de criar uma nova Sprint." : "Selecione ou crie uma Sprint para acompanhar seus indicadores."}</p></SurfaceCard>}
   <details className="workspace-card p-3"><summary className="cursor-pointer text-sm font-medium">Kairos · Análise e recomendações da Sprint</summary><div className="mt-3"><ScrumKairosActions projectId={data.projectId} sprintId={data.sprintId}/></div></details>
   {drawer&&<div className="fixed inset-0 z-50"><button aria-label="Fechar" className="absolute inset-0 bg-black/40" onClick={()=>setDrawer(false)}/><aside role="dialog" aria-modal="true" aria-label={editingSprintId?"Editar Sprint":"Criar Sprint"} className="relative ml-auto h-dvh w-full max-w-xl overflow-y-auto border-l border-(--border) bg-(--bg-surface) p-5 shadow-2xl"><div className="flex justify-between gap-2 border-b border-(--border) pb-4"><h2 className="font-semibold text-lg">{editingSprintId?"Editar Sprint":"Criar Sprint"}</h2><button className="workspace-button-secondary px-3 py-2 text-sm" onClick={()=>setDrawer(false)}>Fechar</button></div><div className="mt-4 space-y-4">
     <label className="block text-sm">Nome<input className="workspace-input mt-1 w-full" value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></label>
     <label className="block text-sm">Meta da Sprint<textarea className="workspace-input mt-1 w-full" rows={4} value={form.goal} onChange={e=>setForm(f=>({...f,goal:e.target.value}))}/></label>
     <label className="block text-sm">Data inicial<input className="workspace-input mt-1 w-full" type="date" value={form.startDate} onChange={e=>setForm(f=>({...f,startDate:e.target.value}))}/></label>
     <label className="block text-sm">Data final<input className="workspace-input mt-1 w-full" type="date" value={form.endDate} min={form.startDate} onChange={e=>setForm(f=>({...f,endDate:e.target.value}))}/></label>
     <p className="text-xs text-(--text-secondary)">{editingSprintId?"A edição mantém o ID e os vínculos de US da Sprint. Sprints encerradas não são editáveis.":"A Sprint nasce Planejada. Adicione US no Backlog de US e acompanhe no Kanban de US."}</p>
     <button className="workspace-button-primary px-4 py-2 text-sm" disabled={saving||!data.projectId||form.name.trim().length<2||!form.startDate||form.endDate<form.startDate} onClick={()=>void submit()}>{saving?"Salvando...":editingSprintId?"Salvar alterações":"Salvar Sprint"}</button>
   </div></aside></div>}
 </section>;
}
