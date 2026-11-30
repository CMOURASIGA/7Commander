"use client";

import { useState, useEffect } from "react";
import { getClientAuthHeaders } from "@/lib/client-auth";
import { decodeStakeholders, STAKEHOLDER_GROUP_LABELS, type StakeholderGroup } from "@/lib/projects/stakeholders";

type Project = { id:string; name:string; clientName:string|null; status:string; description:string; maturity:string; stakeholders:string };
type Risk = {id:string;title:string;impact:string;probability:string;mitigation:string;owner:string;status:string;decisionId:string|null;taskId:string|null};
type Decision = {id:string;title:string;status:string;createdAt:string};
type Document = {id:string;title:string;category:string;createdAt:string};

import {riskLevel,riskSeverity,managementStatus,healthReferenceDate} from "@/lib/projects/project-health";
export {riskLevel,riskSeverity} from "@/lib/projects/project-health";
export function ProjectOverview({project,risks,decisions,documents,risksLoading,decisionsLoading,documentsLoading,onOpenTab,onOpenDocument}:{
  project:Project; risks:Risk[]; decisions:Decision[]; documents:Document[];
  risksLoading:boolean;decisionsLoading:boolean;documentsLoading:boolean;
  onOpenTab:(tab:"risks"|"decisions"|"documents"|"members"|"activities"|"project"|"meetings")=>void;
  onOpenDocument:(id:string)=>void;
}) {
  const [operational,setOperational]=useState<{total:number;done:number;late:number;undated:number;open:number;soon:number;unassigned:number}|null>(null);
  const [operationalLoading,setOperationalLoading]=useState(true);
  const [lastMeeting,setLastMeeting]=useState<{title:string;held_at:string}|null>(null);
  const [meetingState,setMeetingState]=useState("Consultando");
  useEffect(()=>{let live=true;setOperationalLoading(true);setOperational(null);setLastMeeting(null);setMeetingState("Consultando");
    const headers=getClientAuthHeaders();
    fetch("/api/projects/"+encodeURIComponent(project.id)+"/tasks",{headers,cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const j=await r.json();if(!Array.isArray(j.data?.columns))throw Error();const cards=j.data.columns.flatMap((c:{cards:Array<{status:string;columnKey:string;dueDate?:string|null;responsible?:string|null}>})=>c.cards);const open=cards.filter((c:{status:string;columnKey:string})=>c.status!=="concluida"&&c.columnKey!=="done");const today=healthReferenceDate();if(live)setOperational({total:cards.length,done:cards.length-open.length,open:open.length,late:open.filter((c:{dueDate?:string|null})=>c.dueDate&&c.dueDate.slice(0,10)<today).length,undated:open.filter((c:{dueDate?:string|null})=>!c.dueDate).length,soon:open.filter((c:{dueDate?:string|null})=>c.dueDate&&c.dueDate.slice(0,10)>=today&&Date.parse(c.dueDate.slice(0,10)+"T12:00:00Z")-Date.parse(today+"T12:00:00Z")<=7*86400000).length,unassigned:open.filter((c:{responsible?:string|null})=>!c.responsible?.trim()).length});}).catch(()=>{}).finally(()=>{if(live)setOperationalLoading(false)});
    fetch("/api/projects/"+encodeURIComponent(project.id)+"/meetings",{headers,cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const j=await r.json();if(!Array.isArray(j.data))throw Error();const rows=j.data.filter((m:{held_at:string})=>m.held_at).sort((a:{held_at:string},b:{held_at:string})=>b.held_at.localeCompare(a.held_at));if(live){setLastMeeting(rows[0]??null);setMeetingState(rows.length?"Registrado":"Sem reuniões");}}).catch(()=>{if(live)setMeetingState("Indisponível")});return()=>{live=false}},[project.id]);
  const [history,setHistory]=useState<Array<{id:string;issued:string;classification:string;version:number;incomplete:boolean}>>([]);
  const [historyState,setHistoryState]=useState("Consultando");
  useEffect(()=>{let live=true;setHistory([]);setHistoryState("Consultando");fetch("/api/status-report/history?health=1&projectId="+encodeURIComponent(project.id),{headers:getClientAuthHeaders(),cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const j=await r.json();if(live){setHistory(Array.isArray(j.data)?j.data.reverse():[]);setHistoryState("Disponível")}}).catch(()=>{if(live)setHistoryState("Indisponível ou acesso restrito")});return()=>{live=false}},[project.id]);
  const [cell,setCell]=useState<string|null>(null);
  const [expanded,setExpanded]=useState<string|null>(null);
  const activeRisks=risks.filter(r=>r.status==="aberto"||r.status==="em_mitigacao");
  const critical=activeRisks.filter(r=>riskSeverity(r)==="Crítico").length;
  const high=activeRisks.filter(r=>riskSeverity(r)==="Alto").length;
  const unknown=activeRisks.filter(r=>riskSeverity(r)==="Não avaliado").length;
  const health=risksLoading?"Carregando":critical?"Crítico":high?"Atenção":unknown?"Avaliação incompleta":activeRisks.length?"Monitorar":"Sem riscos abertos";
  const stakeholders=decodeStakeholders(project.stakeholders);
  const incomplete=stakeholders.filter(s=>!s.organization.trim()||!s.role.trim()).length;
  const filtered=(cell?activeRisks.filter(r=>`${riskLevel(r.impact)}-${riskLevel(r.probability)}`===cell):activeRisks).slice().sort((a,b)=>(riskLevel(b.impact)??0)*(riskLevel(b.probability)??0)-(riskLevel(a.impact)??0)*(riskLevel(a.probability)??0));
  const pending=decisions.filter(d=>d.status==="aberta"||d.status==="em_andamento").length;
  const overall=managementStatus({incomplete:risksLoading||operationalLoading||!operational,total:operational?.total??0,delayed:operational?.late??0,soon:operational?.soon??0,risks,unassigned:operational?.unassigned??0,undated:operational?.undated??0});
  const progress=operational?.total?Math.round(100*operational.done/operational.total):null;
  const formatDate=(d:string)=>d?new Date(d).toLocaleDateString("pt-BR"):"Sem data";
  const groups:StakeholderGroup[]=["cliente","consultoria","fornecedor","outro"];
  return <div className="space-y-4">
    <section className="workspace-card p-4"><div className="flex items-center justify-between gap-2"><h2 className="text-lg font-medium">Saúde do projeto</h2><span className={"rounded-full px-3 py-1 text-sm "+(overall==="Crítico"?"bg-(--danger-soft) text-(--danger)":overall==="Atenção"?"bg-(--warning-soft) text-(--warning)":"bg-(--bg-muted) text-(--text-secondary)")}>{operationalLoading||risksLoading?"Consultando":overall}</span></div><p className="mt-1 text-xs text-(--text-secondary)">Saúde operacional calculada por riscos e atividades. Escopo e cadência de comunicação ainda não integram a classificação.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{([
        {label:"Prazo",value:operationalLoading?"Consultando":!operational?"Indisponível":operational.late?operational.late+" atrasadas":!operational.total||operational.undated?"Avaliação incompleta":"Sem atraso registrado",detail:"Vencimentos de atividades",tab:"activities"},
        {label:"Escopo",value:"Não avaliado",detail:"Linha de base não verificada",tab:"project"},
        {label:"Riscos",value:health,detail:critical+" críticos · "+high+" altos",tab:"risks"},
        {label:"Execução",value:operationalLoading?"Consultando":progress===null?"Sem percentual":progress+"%",detail:operational?operational.done+"/"+operational.total+" atividades concluídas":"Dados indisponíveis",tab:"activities"},
        {label:"Governança",value:decisionsLoading?"Consultando":pending?pending+" pendentes":"Sem pendência registrada",detail:"Decisões abertas ou em andamento",tab:"decisions"},
        {label:"Comunicação",value:meetingState,detail:lastMeeting?formatDate(lastMeeting.held_at)+" · "+lastMeeting.title:"Cadência não avaliada",tab:"meetings"}
      ] as const).map(item=><button key={item.label} type="button" onClick={()=>onOpenTab(item.tab)} className="rounded-lg border border-(--border) p-3 text-left hover:bg-(--bg-muted)"><p className="flex items-center gap-2 text-sm text-(--text-secondary)"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-current"/>{item.label}</p><p className={"mt-1 text-lg font-medium "+(/Crítico|atrasadas/.test(item.value)?"text-(--danger)":/Atenção|pendentes|incompleta/.test(item.value)?"text-(--warning)":"")}>{item.value}</p><p className="mt-1 text-xs text-(--text-secondary)">{item.detail}</p></button>)}</div>
    </section>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[{label:"Atividades",value:operational?.total??"–",detail:"Cadastradas"},{label:"Concluídas",value:operational?.done??"–",detail:"Execução operacional"},{label:"Riscos em aberto",value:risksLoading?"–":activeRisks.length,detail:critical+" críticos"},{label:"Decisões registradas",value:decisionsLoading?"–":decisions.length,detail:"Histórico do projeto"}].map(item=><article key={item.label} className="workspace-card p-3"><p className="text-xs text-(--text-secondary)">{item.label}</p><p className="mt-1 text-2xl tabular-nums">{item.value}</p><p className="text-xs text-(--text-secondary)">{item.detail}</p></article>)}</div>
    {operational&&<section className="workspace-card p-3"><div className="flex justify-between text-sm"><h3>Progresso operacional</h3><span>{progress===null?"Sem atividades":progress+"%"}</span></div><div className="mt-2 h-2 rounded-full bg-(--bg-muted)"><div className="h-full rounded-full bg-blue-600" style={{width:(progress??0)+"%"}}/></div><p className="mt-2 text-xs text-(--text-secondary)">{operational.done} concluídas · {operational.open} abertas · {operational.undated} abertas sem prazo</p></section>}
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(300px,1fr)]">
      <section className="workspace-card space-y-3 p-4" aria-label="Principais riscos">
        <div className="flex items-center justify-between gap-2"><h3 className="text-base font-semibold">Riscos prioritários</h3>
          <button className="workspace-button-secondary text-xs" onClick={()=>onOpenTab("risks")}>Ver todos</button></div>
        {risksLoading?<p className="text-sm">Carregando riscos...</p>:filtered.length?filtered.slice(0,3).map(r=><article key={r.id} className="rounded-lg border border-(--border) p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2 py-1 text-xs font-semibold ${riskSeverity(r)==="Crítico"?"bg-(--danger-soft) text-(--danger)":riskSeverity(r)==="Alto"?"bg-(--warning-soft) text-(--warning)":"bg-(--bg-muted) text-(--text-secondary)"}`}>{riskSeverity(r)}</span>
            <strong className="flex-1 text-sm">{r.title}</strong>
          </div>
          <p className="mt-2 text-xs text-(--text-secondary)">Impacto: {r.impact||"Não informado"} · Probabilidade: {r.probability||"Não informada"} · Responsável: {r.owner||"Não definido"}</p>
          {r.mitigation?<><button className="mt-2 text-xs font-medium text-(--accent)" onClick={()=>setExpanded(expanded===r.id?null:r.id)}>{expanded===r.id?"Recolher mitigação":"Expandir mitigação"}</button>
            {expanded===r.id?<p className="mt-2 whitespace-pre-wrap text-sm">{r.mitigation}</p>:null}</>:null}
          {r.decisionId||r.taskId?<p className="mt-2 text-xs text-(--text-secondary)">Vínculos: {[r.decisionId?"decisão":null,r.taskId?"atividade":null].filter(Boolean).join(" e ")}</p>:null}
        </article>):<p className="text-sm text-(--text-secondary)">{cell?"Nenhum risco nesta célula.":"Nenhum risco em aberto."}</p>}
        {cell?<button className="workspace-button-secondary text-xs" onClick={()=>setCell(null)}>Limpar filtro da matriz</button>:null}
      </section>
      <section className="workspace-card p-4" aria-label="Matriz de riscos 3 por 3">
        <h3 className="text-base font-semibold">Matriz de riscos 3×3</h3>
        <p className="mt-1 text-xs text-(--text-secondary)">Probabilidade × impacto. Selecione uma célula para filtrar os riscos.</p>
        <div className="mt-4 grid grid-cols-[90px_repeat(3,minmax(0,1fr))] gap-1 text-center text-xs">
          <span className="self-center text-(--text-secondary)">Prob. / Impacto</span>
          {[1,2,3].map(n=><span key={n} className="p-2 font-semibold">{n}</span>)}
          {[3,2,1].flatMap(prob=>[
            <span key={`label-${prob}`} className="self-center font-semibold">{prob}</span>,
            ...[1,2,3].map(impact=>{
              const matching=activeRisks.filter(r=>riskLevel(r.impact)===impact&&riskLevel(r.probability)===prob);
              const score=impact*prob;
              return <button key={`${impact}-${prob}`} type="button" aria-pressed={cell===`${impact}-${prob}`}
                aria-label={`Impacto ${impact}, probabilidade ${prob}, ${matching.length} riscos`}
                onClick={()=>setCell(cell===`${impact}-${prob}`?null:`${impact}-${prob}`)}
                className={`min-h-12 rounded-md border p-2 font-semibold ${score>=9?"border-red-300 bg-red-100 text-red-900":score>=6?"border-orange-300 bg-orange-100 text-orange-900":score>=3?"border-amber-200 bg-amber-50 text-amber-900":"border-green-200 bg-green-50 text-green-900"} ${cell===`${impact}-${prob}`?"ring-2 ring-(--accent)":""}`}>{matching.length}</button>;
            })
          ])}
        </div>
        {unknown>0?<p className="mt-3 text-xs text-(--text-secondary)">{unknown} risco(s) fora da matriz por avaliação incompleta.</p>:null}
      </section>
    </div>
    <section className="workspace-card p-4"><h2 className="text-base font-medium">Histórico de saúde operacional</h2><p className="mt-1 text-xs text-(--text-secondary)">Emissões internas registradas, sem reconstrução retroativa.</p>{historyState!=="Disponível"?<p className="mt-3 text-sm">{historyState}</p>:!history.length?<p className="mt-3 text-sm text-(--text-secondary)">Nenhuma emissão com saúde registrada.</p>:<div className="mt-3 flex gap-2 overflow-x-auto pb-2">{history.map(h=><div key={h.id} className="min-w-32 rounded-lg border border-(--border) p-3"><span className="text-xs text-(--text-secondary)">{formatDate(h.issued)}</span><p className={"mt-2 font-medium "+(h.classification==="Crítico"?"text-(--danger)":h.classification==="Atenção"?"text-(--warning)":h.classification==="Em dia"?"text-(--success)":"text-(--text-secondary)")}>{h.classification}</p><span className="text-xs">v{h.version}{h.incomplete?" · parcial":""}</span></div>)}</div>}</section>
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="workspace-card p-4"><div className="flex justify-between gap-2"><h3 className="font-semibold">Decisões</h3><button className="text-xs text-(--accent)" onClick={()=>onOpenTab("decisions")}>Abrir</button></div>
        {decisionsLoading?<p className="mt-3 text-sm">Carregando...</p>:decisions.length?<div className="mt-3 space-y-2">{[...decisions].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,3).map(d=><p key={d.id} className="border-b border-(--border) pb-2 text-sm">{d.title}<span className="block text-xs text-(--text-secondary)">{formatDate(d.createdAt)} · {d.status}</span></p>)}</div>:<div className="mt-3"><p className="text-sm text-(--text-secondary)">Nenhuma decisão registrada.</p><button className="workspace-button-secondary mt-3 text-xs" onClick={()=>onOpenTab("decisions")}>Registrar decisão</button></div>}
      </section>
      <section className="workspace-card p-4"><div className="flex justify-between gap-2"><h3 className="font-semibold">Equipe e envolvidos</h3><button className="text-xs text-(--accent)" onClick={()=>onOpenTab("members")}>Ver equipe</button></div>
        <p className="mt-2 text-xs text-(--text-secondary)">{incomplete} cadastro(s) incompleto(s)</p>{stakeholders.length?groups.map(g=>{const items=stakeholders.filter(s=>s.group===g);return items.length?<div key={g} className="mt-3"><p className="text-xs font-semibold text-(--text-secondary)">{STAKEHOLDER_GROUP_LABELS[g]} · {items.length}</p>{items.slice(0,3).map(s=><p key={s.id} className="mt-2 text-sm">{s.name}<span className="block text-xs text-(--text-secondary)">{s.organization||"Organização pendente"} · {s.role||"Papel pendente"}</span></p>)}</div>:null}):<p className="mt-3 text-sm text-(--text-secondary)">Sem stakeholders cadastrados.</p>}
      </section>
      <section className="workspace-card p-4"><div className="flex justify-between gap-2"><h3 className="font-semibold">Documentos recentes</h3><button className="text-xs text-(--accent)" onClick={()=>onOpenTab("documents")}>Ver todos</button></div>
        {documentsLoading?<p className="mt-3 text-sm">Carregando...</p>:documents.length?<div className="mt-3 space-y-2">{[...documents].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,3).map(d=><button key={d.id} className="block w-full border-b border-(--border) pb-2 text-left text-sm" onClick={()=>{onOpenTab("documents");onOpenDocument(d.id);}}>{d.title}<span className="block text-xs text-(--text-secondary)">{d.category} · Processado · {formatDate(d.createdAt)}</span></button>)}</div>:<p className="mt-3 text-sm text-(--text-secondary)">Nenhum conteúdo processado.</p>}
      </section>
    </div>
  </div>;
}
