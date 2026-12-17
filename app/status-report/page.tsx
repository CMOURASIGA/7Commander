"use client";

import {measuredFetch} from "@/lib/client-performance";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getClientAuthHeaders } from "@/lib/client-auth";
import { BRAND_LOGO_URL } from "@/lib/brand";
import type {ReportData,ReportAudience,ClientReportFact} from "@/lib/scrum/report-data";
import {clientSelectableFacts,selectClientReportFacts} from "@/lib/reports/client-report-selection";
import {teamOwnerLabel} from "@/lib/reports/team-owner-label";
import {riskReportHtml,riskMitigationAnnexHtml} from "@/lib/reports/risk-report-html";
import {isVagueNextStep} from "@/lib/reports/editorial-rules";
import {safeMarkdownHtml} from "@/lib/safe-markdown-html";

import {applyInternalReportSelection,type InternalReportSelection,type InternalReportSelectionKey} from "@/lib/reports/internal-report-selection";
import {projectTimelineHtml,operationalKanbanHtml,sprintReportState} from "@/lib/reports/project-timeline-html";
import {downloadReportDocumentPdf} from "@/lib/reports/pdf-document";

type Project = { id:string; name:string; objective?:string; status?:string; clientName?:string|null };
type Card = { id:string; title:string; status:string; dueDate?:string|null; responsible?:string|null; columnKey:string };
type Board = { columns:Array<{key:string;cards:Card[]}> };
type Risk = {id:string;title:string;status:string;impact?:string|null;probability?:string|null;mitigation?:string|null;owner?:string|null};
type Decision = {id:string;title:string;status:string;impact?:string|null};

const htmlEscape = (value:unknown) => String(value ?? "").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));
type ReportMeetingLine=NonNullable<NonNullable<ReportData["internal"]>["meetingLines"]>[number];
function groupReportMeetings(lines:ReportMeetingLine[]){
 const groups=new Map<string,{id:string;title:string;heldAt:string;localOnly:boolean;items:ReportMeetingLine[]}>();
 for(const line of lines){
  const group=groups.get(line.meetingId)||{id:line.meetingId,title:line.meetingTitle,heldAt:line.heldAt,localOnly:line.localOnly,items:[]};
  group.items.push(line);groups.set(line.meetingId,group);
 }
 return [...groups.values()].sort((a,b)=>b.heldAt.localeCompare(a.heldAt)||a.title.localeCompare(b.title,"pt-BR"));
}
const meetingDate=(value:string)=>/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10).split("-").reverse().join("/"):"Data não informada";
// Preserve the recorded wording; headings are editorial, not new commitments.
function formatMeetingSummary(value:string){
 const source=value.trim();
 if(!source)return '<p class="muted">Resumo não registrado.</p>';
 const sentences=source.split(/(?<=[.!?])\s+(?=[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ])/u).map(v=>v.trim()).filter(Boolean);
 const groups:{label:string;items:string[]}[]=[];
 for(const sentence of sentences){
  const label=/^(?:a reunião (?:abordou|teve|tratou)|o objetivo (?:foi|era)|o encontro (?:abordou|teve))/i.test(sentence)?"Contexto e objetivo":/^(?:para .+?,\s*(?:ficou definido|foi definido)|ficou definido|foi definido|o grupo decidiu|foi acordado|ficou acordado|decidiu-se)/i.test(sentence)?"Direcionamentos registrados no resumo":/^(?:foram delineadas responsabilidades|foram definidas responsabilidades|a libera[cç][aã]o|o pr[oó]ximo passo)/i.test(sentence)?"Pontos de acompanhamento":"Assuntos discutidos";
  const existing=groups.find(group=>group.label===label);
  if(existing)existing.items.push(sentence);else groups.push({label,items:[sentence]});
 }
 return groups.sort((a,b)=>["Contexto e objetivo","Assuntos discutidos","Direcionamentos registrados no resumo","Pontos de acompanhamento"].indexOf(a.label)-["Contexto e objetivo","Assuntos discutidos","Direcionamentos registrados no resumo","Pontos de acompanhamento"].indexOf(b.label)).map(group=>`<div style="margin:12px 0"><h4 style="color:#103c65;font-size:13px;margin:0 0 6px;break-after:avoid">${htmlEscape(group.label)}</h4><ul style="padding-left:20px;margin:0;color:#53687b;font-size:13px;line-height:1.65">${group.items.map(item=>`<li style="margin:5px 0;overflow-wrap:anywhere;white-space:pre-wrap;break-inside:avoid">${htmlEscape(item)}</li>`).join("")}</ul></div>`).join("");
}
function meetingActionTable(items:ReportMeetingLine[]){
 const rows=items.map(item=>{
  const parts=item.details.split(/\s*·\s*/).filter(Boolean);
  const get=(pattern:RegExp)=>parts.find(p=>pattern.test(p))?.replace(/^[^:]+:\s*/,"").trim()||"";
  const owner=get(/^responsável(?: citado\/sugerido)?\s*:/i)||"Não informado";
  const status=get(/^situação na fonte\s*:/i)||"Não informada";
  const time=get(/^referência temporal\s*:/i);
  const rest=parts.filter(p=>! /^(?:responsável(?: citado\/sugerido)?|situação na fonte|referência temporal|categoria)\s*:/i.test(p));
  const code=item.title.match(/^(B\d+-A\d+)\s*/i)?.[1];
  const title=(code?item.title.slice(code.length).replace(/^[\s:–-]+/,""):item.title).trim();
  return `<tr><td>${htmlEscape([code,title,...rest].filter(Boolean).join(" · "))}${time?` <small>Registro: ${htmlEscape(time)}</small>`:""}</td><td>${htmlEscape(owner)}</td><td>${htmlEscape(status)}</td></tr>`;
 }).join("");
 return `<div class="report-table-wrap"><table class="report-table meeting-action-table"><thead><tr><th>Encaminhamento</th><th>Responsável citado</th><th>Situação na fonte</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function teamNextStepsHtml(value:string,stories:NonNullable<ReportData["internal"]>["stories"]=[]){
 const normalize=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 const actions:{title:string;owner:string;due:string}[]=[];
 type Draft={title:string;owner?:string;due?:string};
 let draft:Draft|null=null, inStory=false;
 const clean=(v:string)=>v.trim().replace(/^[-*•#\s]+/,"").replace(/\*\*/g,"").trim();
 const fieldPattern=()=>/(?:^|[\s.;|,])(?:((?:respons[aá]ve(?:l|is)|responsabilidade|encarregado(?:s)?|owner))|((?:prazo(?:\s+(?:previsto|final))?|data\s+(?:limite|de\s+entrega)|entrega\s+prevista|vencimento)))\s*[:=–-]\s*/gi;
 const parse=(line:string)=>{
  const fields=Array.from(line.matchAll(fieldPattern()));
  const title=(fields.length?line.slice(0,fields[0].index):line).trim().replace(/[\s;|,]+$/,"").trim();
  const result:Draft={title};
  fields.forEach((m,i)=>{const v=line.slice((m.index??0)+m[0].length,fields[i+1]?.index??line.length).trim().replace(/[\s.;|,]+$/,"").trim();if(v){if(m[1])result.owner=v;else result.due=v;}});
  return result;
 };
 const flush=()=>{
  if(!draft)return;
  const d=draft;draft=null;
  const title=clean(d.title);
  if(!title||/^[-–—\s]+$/.test(title)||/^sem linha de base histórica/i.test(title))return;
  const key=normalize(title),matches=stories.filter(st=>normalize(st.title)===key),story=matches.length===1?matches[0]:undefined;
  const due=d.due||(story?.due_date?meetingDate(story.due_date):"A definir");
  const owner=d.owner||teamOwnerLabel(story?.responsible,"A definir");
  if(!actions.some(a=>normalize(a.title)===key&&a.owner===owner&&a.due===due))actions.push({title,owner,due});
 };
 for(const raw of value.split(/\r?\n/)){
  if(/^[-–—]{3,}$/.test(raw.trim())){flush();inStory=false;continue;}
  const line=clean(raw);
  if(!line)continue;
  if(/^(?:demais atividades|próximos passos|outras ações)\s*:?$/i.test(line)){flush();inStory=false;continue;}
  const heading=line.match(/^(?:nova\s+)?(?:user story|história de usuário)\s*\d*\s*[:–-]\s*(.+)$/i);
  if(heading){flush();inStory=true;draft=parse(heading[1]);continue;}
  const title=line.match(/^(?:título|ação|atividade)\s*:\s*(.+)$/i);
  if(title){const p=parse(title[1]);if(inStory&&draft){draft={...draft,...p};}else{flush();draft=p;}continue;}
  const p=parse(line);
  if(!p.title&&(p.owner||p.due)){if(draft)draft={...draft,...(p.owner?{owner:p.owner}:{}),...(p.due?{due:p.due}:{})};continue;}
  if(inStory)continue;
  flush();draft=p;
 }
 flush();
 return actions.length?`<div class="report-table-wrap"><table class="report-table team-action-table"><thead><tr><th>Próxima ação registrada</th><th>Responsável</th><th>Prazo</th></tr></thead><tbody>${actions.map(a=>`<tr><td>${htmlEscape(a.title)}</td><td>${htmlEscape(a.owner)}</td><td>${htmlEscape(a.due)}</td></tr>`).join("")}</tbody></table></div><p class="muted">Responsável e prazo informados no texto têm prioridade. Na ausência desses dados, são consultadas US com título correspondente; campos sem informação ficam a definir.</p>`:'<p class="muted">Nenhuma ação objetiva identificada no texto selecionado.</p>';
}
function meetingReportSection(lines:ReportMeetingLine[]){
 const meetings=groupReportMeetings(lines);
 if(!meetings.length)return "";
 return `<section class="panel"><h2>Reuniões, alinhamentos e compromissos</h2><p class="muted">${meetings.length} ${meetings.length===1?"reunião selecionada":"reuniões selecionadas"} · ${lines.filter(x=>x.category!=="summary").length} encaminhamentos formais incluídos. Fonte: registros das atas. A inclusão de um compromisso não comprova execução.</p>${meetings.map(m=>`<article class="team-meeting" style="border-top:1px solid #dce5ef;padding:14px 0"><h2 style="break-after:avoid">${htmlEscape(m.title)}</h2><p class="muted">${htmlEscape(meetingDate(m.heldAt))} · ${m.items.some(x=>x.category!=="summary")?m.items.filter(x=>x.category!=="summary").length+" encaminhamentos selecionados":"Nenhum encaminhamento formal selecionado"}${m.localOnly?" · DADOS DE HOMOLOGAÇÃO LOCAL, NÃO OFICIAIS":""}</p>${m.items.filter(x=>x.category==="summary").map(item=>`<div style="background:#f8fbfe;border:1px solid #dce5ef;border-radius:8px;padding:12px 14px;margin:12px 0"><h4 style="margin:0 0 8px;color:#173a59">Resumo da reunião</h4>${formatMeetingSummary(item.details)}</div>`).join("")}${(["commitment","pending"] as const).map(category=>{const items=m.items.filter(x=>x.category===category);return items.length?`<h4 style="break-after:avoid">${category==="commitment"?"Compromissos registrados":"Pendências registradas"}</h4>${meetingActionTable(items)}`:"";}).join("")}</article>`).join("")}</section>`;
}
const css = `
.team-report .rule-diagnosis{padding:10px 12px;background:#f5f8fc;border-left:3px solid #6b8da8;border-radius:4px}.team-report .rule-diagnosis h4{margin:0 0 6px;color:#173a59}.team-report .risk-annex .risk-plan{padding:8px 0;break-inside:avoid}.team-report .risk-annex .risk-plan p{margin:4px 0;line-height:1.45}.team-report .team-stories-table th:nth-child(3){width:12%}.team-report .team-stories-table th:nth-child(6){width:19%}
.team-report .meeting-action-table th:first-child,.team-report .team-action-table th:first-child{width:55%}.team-report .meeting-action-table th:nth-child(2),.team-report .team-action-table th:nth-child(2){width:26%}.team-report .risk-plan{padding:12px 0;border-bottom:1px solid #dce5ef}.team-report .risk-plan h4{margin:0 0 5px;color:#173a59}.team-report .risk-plan p{margin:6px 0}.team-report .risk-plan .muted{font-size:11px}
.report-ai-text{font-size:13px;line-height:1.7;overflow-wrap:anywhere}
.report-ai-text p{margin:8px 0}
.report-ai-text h4{color:#103c65;font-weight:700;font-size:14px;margin:14px 0 6px;padding-left:9px;border-left:3px solid #027bbb}
.report-ai-text ul,.report-ai-text ol{margin:8px 0;padding-left:23px}
.report-ai-text li{padding:3px 0}
.report-ai-text strong{font-weight:700}

:root{font-family:Inter,'Segoe UI',Arial,sans-serif;color:#19334b;background:#f4f7fb;font-size:14px}*{box-sizing:border-box}body{margin:0}.wrap{max-width:1050px;margin:auto;padding:18px 16px 35px}.hero{background:white;border-radius:16px;padding:25px 24px;box-shadow:0 16px 36px #183e6020;position:relative;overflow:hidden}.hero:before{display:none;content:'';position:absolute;right:-130px;top:-190px;width:380px;height:380px;border:50px solid #f0f7fb;border-radius:50%;pointer-events:none}.top{display:flex;justify-content:space-between;gap:20px;align-items:start;position:relative}.logo{width:88px;height:88px;max-width:28%;object-fit:contain;border-radius:20px;border:1px solid #e2ebf3;padding:7px;background:#fff;box-shadow:0 6px 20px #173a5912;flex-shrink:0}.eyebrow{font-size:10px;font-weight:750;letter-spacing:2px;color:#027bbb;text-transform:uppercase}.topright{text-align:right;font-size:12px;color:#254867;font-weight:700}.rule{height:1px;background:#e1e9f0;margin:30px 0 26px}.hero h1{font-size:30px;font-weight:650;letter-spacing:-.7px;margin:8px 0 12px;color:#103c65}.desc{color:#536c85;font-size:14px;line-height:1.6}.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:22px}.chip{border:1px solid #cfdce7;border-radius:7px;padding:8px 11px;background:#f8fbff;font-size:11px}.chip.warning{background:#fff0d6;color:#99610f;border-color:#fff0d6}.note{margin:20px 0;padding:14px 16px;border-radius:12px;background:#fff9e8;border:1px solid #f4d995;color:#835918;font-size:12px}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0}.metric,.panel{background:white;border:1px solid #e1e8f1;border-radius:12px;padding:14px}.metric small{font-size:10px;color:#778da4;letter-spacing:.4px;text-transform:uppercase}.metric strong{font-size:27px;display:block;margin:10px 0 3px;font-weight:600;color:#173a59}.metric em{font-style:normal;font-size:11px;color:#778da4}.metric.green strong{color:#069775}.metric.amber strong{color:#ce861a}.grid{display:block}.grid>.panel{margin:14px 0}.panel h2{font-size:17px;color:#173a59;font-weight:600;margin:5px 0 15px}.panel h3{font-size:12px;text-transform:uppercase;letter-spacing:1px;color:#7a92a6;margin:0}.panel p{color:#53687b;line-height:1.6}.bar{height:13px;background:#edf2f7;border-radius:20px;display:flex;overflow:hidden;margin:21px 0 15px}.bar>span{height:100%}.item{padding:12px 0;border-bottom:1px solid #ecf1f6;display:flex;justify-content:space-between;gap:15px}.item:last-child{border-bottom:0}.item span{color:#71879c;font-size:12px}.risk-tag{display:inline-block;font-size:10px;font-weight:700;border-radius:6px;background:#fff1d5;color:#8a5b12;padding:4px 6px;margin-right:5px}.empty{font-size:12px;color:#60788b;background:#f3f6fa;border-radius:9px;padding:15px}.foot{font-size:10px;color:#8498ad;display:flex;justify-content:space-between;border-top:1px solid #dce5ef;padding-top:16px;margin-top:22px}.actions{display:flex;justify-content:flex-end;margin:18px 0}.actions button{background:#19364d;color:white;border:0;border-radius:8px;padding:12px 16px;cursor:pointer}@media(max-width:750px){.wrap{padding:12px}.hero{padding:25px 20px}.logo{width:92px;height:92px;border-radius:16px}.metrics{grid-template-columns:repeat(2,1fr)}.grid{grid-template-columns:1fr}.hero h1{font-size:24px}}/* REP-02: shared print and HTML styling */
.sprint-points-chart{margin:13px 0 20px;padding:15px;border:1px solid #dce5ef;border-radius:10px;background:#f8fbfe;break-inside:avoid}
.sprint-points-row{display:grid;grid-template-columns:minmax(90px,145px) minmax(100px,1fr) 98px;align-items:center;gap:10px;margin:9px 0;font-size:11px;break-inside:avoid}
.sprint-points-bars{position:relative;height:19px;border-radius:4px;background:#eaf0f7;overflow:hidden}
.sprint-points-planned{display:block;height:19px;background:#adcbe5}
.sprint-points-done{position:absolute;left:0;top:5px;height:9px;background:#178c72}
.sprint-points-row strong{text-align:right;font-size:11px}
@media(max-width:550px){.sprint-points-row{grid-template-columns:88px minmax(60px,1fr) 78px;gap:5px}.sprint-points-chart{padding:10px}}
@media print{.sprint-points-row,.sprint-points-chart{break-inside:avoid}}

.report-table-wrap{width:100%;overflow-x:auto;margin:10px 0}
.report-table,.risk-matrix{border-collapse:collapse;width:100%;table-layout:fixed;font-size:11px}
.sprint-summary-table{table-layout:fixed}.sprint-summary-table th:nth-child(1){width:28%}.sprint-summary-table th:nth-child(2){width:24%}.sprint-summary-table th:nth-child(3){width:15%}.sprint-summary-table th:nth-child(4){width:15%}.sprint-summary-table th:nth-child(5){width:9%}.sprint-summary-table th:nth-child(6){width:9%}
.team-stories-table{table-layout:fixed}.team-stories-table th:nth-child(1){width:29%}.team-stories-table th:nth-child(2){width:17%}.team-stories-table th:nth-child(3){width:10%}.team-stories-table th:nth-child(4){width:10%}.team-stories-table th:nth-child(5){width:13%}.team-stories-table th:nth-child(6){width:21%}
.report-table th,.report-table td,.risk-matrix th,.risk-matrix td{border:1px solid #dce5ef;padding:7px 8px;vertical-align:top;text-align:left;overflow-wrap:anywhere}
.report-table th,.risk-matrix th{background:#eaf1f8;color:#173a59;font-weight:700}
.risk-baixo{background:#eff8f5}.risk-moderado{background:#fff9e8}.risk-alto,.risk-critico{background:#fff0e7}
.risk-code{display:inline-block;border:1px solid #b9cad8;border-radius:4px;padding:2px 4px;margin:2px;font-size:10px}
.risk-legend{font-size:11px;background:#f3f7fb;border:1px solid #dce7f1;border-radius:9px;padding:10px 12px;margin:12px 0}
.risk-legend p{margin:5px 0;line-height:1.45}.risk-summary{font-size:12px}.muted{font-size:11px;color:#657d91}
.panel h2,.panel h3{break-after:avoid}.risk-legend,.report-table thead{break-inside:avoid}
.operational-risk-table{table-layout:fixed;font-size:11px}.operational-risk-table th:nth-child(1){width:12%}.operational-risk-table th:nth-child(2){width:25%}.operational-risk-table th:nth-child(3){width:12%}.operational-risk-table th:nth-child(4){width:15%}.operational-risk-table th:nth-child(5){width:11%}.operational-risk-table th:nth-child(6){width:25%}
.client-risk-table th:nth-child(1){width:27%}.client-risk-table th:nth-child(2){width:27%}.client-risk-table th:nth-child(3){width:31%}.client-risk-table th:nth-child(4){width:15%}
.risk-detail-row td{background:#f5f8fc}.risk-detail-row summary{cursor:pointer;font-weight:600}.risk-detail-row p{max-width:700px;white-space:pre-wrap}.risk-panel strong{color:#19334b}
/* Client report risks must be vertical, never inherit the horizontal .item layout. */
.client-risk-list{display:grid;gap:12px;margin:15px 0}
.client-risk-item.item{display:block;min-width:0;padding:15px 17px;border:1px solid #dce6ef;border-radius:10px;background:#fbfdff}
.client-risk-item.item:last-child{border-bottom:1px solid #dce6ef}
.client-risk-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:10px 18px;margin-bottom:11px}
.client-risk-head strong{display:block;flex:1 1 250px;font-size:14px;line-height:1.48}
.client-risk-head b{display:inline-block;flex:none;border-radius:6px;padding:5px 10px;background:#edf3fa;color:#234763;font-size:11px;line-height:1.25}
.client-risk-item p{display:block;margin:9px 0 0;color:#425e76;font-size:13px;line-height:1.68;overflow-wrap:break-word;white-space:normal}
.client-risk-item p b{color:#19334b;font-weight:700}
.client-risk-item p+p{padding-top:7px;border-top:1px solid #edf2f7}
.risk-panel>.muted{display:block;margin-top:13px;line-height:1.65}
/* Delivery descriptions and next-step statuses must not become a narrow right-hand column. */
.client-report .panel:not(.risk-panel) .item{display:block;padding:12px 0;line-height:1.55}
.client-report .panel:not(.risk-panel) .item>div{display:block;font-weight:650;color:#19334b;margin-bottom:7px;overflow-wrap:break-word}
.client-report .panel:not(.risk-panel) .item>span{display:block;margin-top:5px;color:#53687b;font-size:12.5px;line-height:1.65;overflow-wrap:break-word}

@media(max-width:550px){.client-risk-head{gap:8px}.client-risk-head strong{flex-basis:100%}.client-risk-item.item{padding:13px}}
@media print{.client-risk-item.item{break-inside:avoid;page-break-inside:avoid}.client-risk-head{break-after:avoid}}

.risk-annex{break-before:page}.report-table td,.report-table th{line-height:1.45}.scrum-overview{break-inside:avoid;page-break-inside:avoid}.scrum-overview .metrics{margin-bottom:10px!important}
@media print{.pdf-hide{display:none!important}.report-table tr{break-inside:avoid}.risk-legend{break-inside:avoid}.risk-annex{break-before:page}}

@media print{@page{size:A4;margin:12mm}body{background:white}.wrap{padding:0}.hero{box-shadow:none;border:1px solid #d9e4ed}.actions{display:none}.metric,.hero,.risk-legend,.report-table tr{break-inside:avoid}.report-table thead,.risk-matrix thead{display:table-header-group}.panel{break-inside:auto}.report-table-wrap{overflow:visible}}
`;

type AiAnalysis = { executiveSummary:string; riskAnalysis:string; nextSteps:string };
type PeriodMetrics = { tasksCreated:number; risksRegistered:number; decisionsRegistered:number; activityEvents:number };
function renumberReportSections(html:string):string{
 let count=0;
 return html.replace(/(<h3>)(\d{2})( · )/g,(_m,tag:string,_number:string,dot:string)=>tag+String(++count).padStart(2,"0")+dot);
}
function healthReportHtml(data:ReportData|null){
 const h=data?.health;if(!h)return "";
 return '<section class="panel"><h2>Saúde operacional do projeto</h2><p><strong>'+htmlEscape(h.classification)+'</strong> · referência '+htmlEscape(h.referenceDate)+' · critérios v'+h.version+'</p><p>Projeto completo, independentemente da seleção de registros do relatório. Não representa avanço físico do escopo.</p><p>Riscos críticos: '+h.criticalRisks+' · riscos altos: '+h.highRisks+' · atividades atrasadas: '+h.delayed+' · abertas sem prazo: '+h.undated+' · sem responsável: '+h.unassigned+'</p>'+(h.incomplete?'<p>Consulta parcial; indicadores podem estar incompletos.</p>':'')+'</section>';
}
function reportDocument(project:Project, cards:Card[], risks:Risk[], decisions:Decision[], period:string, issueDate:string, analysis:AiAnalysis|null, periodEvents:number|null, periodMetrics:PeriodMetrics|null, audience:ReportAudience, scrum:ReportData|null, includeMitigationAnnex=false, selection?:InternalReportSelection) {
  const done=scrum?.kanban.done??cards.filter(x=>x.columnKey==="done").length, doing=scrum?.kanban.doing??cards.filter(x=>x.columnKey==="doing").length, todo=scrum?.kanban.todo??cards.filter(x=>x.columnKey==="todo").length;
  const atRisk=risks.filter(x=>x.status==="aberto"||x.status==="em_mitigacao");
  const undecided=decisions.filter(x=>x.status==="aberta"||x.status==="em_andamento");
  const total=scrum?.kanban.total??cards.length;
  const completed=cards.filter(x=>x.columnKey==="done").slice(0,10);
  const list=(rows:Array<{title:string;note:string}>,missing:string)=>rows.length?rows.map(x=>`<div class="item"><div>${htmlEscape(x.title)}</div><span>${htmlEscape(x.note)}</span></div>`).join(""):`<p class="empty">${missing}</p>`;
  const logo=htmlEscape(BRAND_LOGO_URL);
  const isInternal=audience==="internal";
  const show=(key:InternalReportSelectionKey)=>!selection||selection[key].length>0;
  const noneSelected=Boolean(selection&&Object.values(selection).every(a=>a.length===0));
  // REP-01: client document is a separate, strictly public projection.
  // It never interpolates internal story/task/member information.
  if(audience==="client"){
    const shareable=scrum?.publicFacts||[];
    const classify=(value:string)=>({confirmed:"Concluído ou confirmado",in_progress:"Em andamento",hypothesis:"Em avaliação",ai_recommendation:"Proposta"} as Record<string,string>)[value]||"A confirmar";
    const publicObjective=shareable.find(x=>x.kind==="objective");
    const publicObjectiveText=publicObjective?.description||publicObjective?.title||"";
    const published=Boolean(scrum?.publicFactsAvailable);
    const approvalNotice=published?"":"Informações ainda não disponíveis para divulgação.";
    const deliveries=shareable.filter(x=>x.kind==="deliverable");
    const counts={total:deliveries.length,done:deliveries.filter(x=>x.classification==="confirmed").length,doing:deliveries.filter(x=>x.classification==="in_progress").length};
    const remaining=counts.total-counts.done-counts.doing;
    const pendingLabel=deliveries.filter(f=>f.classification!=="confirmed"&&f.classification!=="in_progress").every(f=>f.id.startsWith("task:")&&f.description.endsWith("A fazer"))?"A fazer":"A fazer ou a confirmar";
    const factLabel=(f:ClientReportFact)=>f.id.startsWith("task:")?(f.classification==="confirmed"?"Concluída":f.classification==="in_progress"?"Em andamento":f.description.endsWith("A fazer")?"A fazer":"A confirmar"):f.id.startsWith("project-go-live:")?(f.classification==="confirmed"?"Realizada":"Prevista"):f.id.startsWith("project-start:")?"Previsto":f.id.startsWith("sprint:")?f.description.split(" · ")[1]||"A confirmar":f.id.startsWith("risk:")?f.description.split(" · ")[0].replace("Situação: ",""):f.id.startsWith("story:")?f.description.replace("Status da US: ",""):f.id.startsWith("decision:")?(({aberta:"Aberta",em_andamento:"Em andamento",concluida:"Concluída",cancelada:"Cancelada",closed:"Encerrada",done:"Concluída"} as Record<string,string>)[f.description.replace("Decisão registrada · ","")]||"A confirmar"):classify(f.classification);
    const groupLabel=(c:string)=>c==="hypothesis"?pendingLabel:c==="confirmed"?"Concluídas":classify(c);
    const riskPriority=(f:ClientReportFact)=>{const match=f.description.match(/criticidade\s*:\s*(cr[ií]tic[oa]|alt[oa]|moderad[oa]|baix[oa])/i);const label=(match?.[1]||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();return /critic/.test(label)?4:/^alt/.test(label)?3:/^moderad/.test(label)?2:/^baix/.test(label)?1:0;};
    const riskFacts=shareable.filter(x=>x.kind==="risk").sort((a,b)=>riskPriority(b)-riskPriority(a)||a.title.localeCompare(b.title,"pt-BR"));
    const milestones=shareable.filter(x=>x.kind==="milestone"&&!x.id.startsWith("story:"));
    const stories=shareable.filter(x=>x.kind==="milestone"&&x.id.startsWith("story:"));
    const dateLabel=(d:string)=>/^\d{4}-\d{2}-\d{2}/.test(d)?d.slice(0,10).split("-").reverse().join("/"):d;
    const parsed=milestones.map(m=>{
      const dates=m.description.match(/\d{4}-\d{2}-\d{2}/g)||[];
      const from=Date.parse(dates[0]||""),to=Date.parse(dates[1]||dates[0]||"");
      return {m,from,to,dates};
    }).sort((a,b)=>(Number.isFinite(a.from)?a.from:Infinity)-(Number.isFinite(b.from)?b.from:Infinity)||a.m.title.localeCompare(b.m.title,"pt-BR",{numeric:true}));
    const dated=parsed.filter(x=>Number.isFinite(x.from)&&Number.isFinite(x.to)&&x.to>=x.from);
    const min=dated.length?Math.min(...dated.map(x=>x.from)):0;
    const max=dated.length?Math.max(...dated.map(x=>x.to))+86400000:1;
    const refDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(scrum?.generated_at||Date.now()));
    const refTime=Date.parse(refDate);
    const refMarker=refTime>=min&&refTime<max?'<span class="today-marker" style="left:'+100*(refTime-min)/(max-min)+'%"></span>':'';
    const monthTicks=dated.length?Array.from({length:Math.min(120,Math.ceil((max-min)/2419200000)+2)},(_,i)=>{const d=new Date(min);d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+i);return d;}).filter(d=>d.getTime()>=min&&d.getTime()<max).map(d=>'<span class="month-tick" style="left:'+100*(d.getTime()-min)/(max-min)+'%">'+htmlEscape(new Intl.DateTimeFormat('pt-BR',{month:'short',year:'2-digit',timeZone:'UTC'}).format(d))+'</span>').join(''):'';
    const milestoneTone=(f:ClientReportFact)=>factLabel(f)==="Prazo vencido"?"red":factLabel(f)==="Cancelada"?"neutral":tone(f.classification);
    const tone=(c:string)=>c==="confirmed"?"green":c==="in_progress"?"blue":"amber";
    const metric=(label:string,n:number,variant="blue")=>'<div class="metric '+variant+'"><small>'+htmlEscape(label)+'</small><strong>'+n+'</strong></div>';
    const item=(f:ClientReportFact)=>'<article class="fact"><div class="fact-head"><strong>'+htmlEscape(f.title)+'</strong><span class="state '+(f.kind==="milestone"?milestoneTone(f):tone(f.classification))+'">'+htmlEscape(factLabel(f))+'</span></div>'+(f.description&&!f.id.startsWith("task:")&&!f.id.startsWith("decision:")&&(!f.id.startsWith("risk:")||f.description.includes(" · "))&&!/validar contexto|antes da divulga[cç][aã]o|informação interna/i.test(f.description)?'<p>'+htmlEscape(f.id.startsWith('decision:')?'':f.id.startsWith('risk:')?f.description.split(' · ').slice(1).join(' · '):f.description.replace(/\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:\d{2})?)?/g,dateLabel))+'</p>':'')+(f.due_date?'<small>Prazo: '+htmlEscape(dateLabel(f.due_date))+'</small>':'')+'</article>';
    const sections:Array<{id:string;label:string;title:string;body:string}>=[];
    const add=(id:string,label:string,title:string,body:string)=>{if(body)sections.push({id,label,title,body});};
    const executive=(scrum?.clientHealth?'<p class="health"><strong>'+htmlEscape(scrum.clientHealth.classification)+'</strong> · Saúde operacional aprovada · '+htmlEscape(dateLabel(scrum.clientHealth.referenceDate))+'</p>':'')+(scrum?.clientExecutiveComplement?.trim()?'<p class="narrative">'+htmlEscape(scrum.clientExecutiveComplement)+'</p>':'');
    add("executivo","Visão executiva","O que a liderança precisa saber",executive);

    add("indicadores","Indicadores","Situação das atividades do Kanban",counts.total?'<div class="metrics">'+metric("Atividades selecionadas",counts.total)+metric("Concluídas",counts.done,"green")+metric("Em andamento",counts.doing)+metric(pendingLabel,remaining,"amber")+'</div><div class="bar" role="img" aria-label="Distribuição de atividades"><span style="width:'+100*counts.done/counts.total+'%;background:#087b65"></span><span style="width:'+100*counts.doing/counts.total+'%;background:#1676ad"></span><span style="width:'+100*remaining/counts.total+'%;background:#b97518"></span></div><p class="muted">Distribuição por quantidade de atividades selecionadas. Não representa entregas funcionais, avanço físico, esforço ou aceite contratual.</p>':'');
    const benefits=shareable.filter(x=>x.kind==="benefit");
    add("resultados","Resultados","Resultados e atividades do período",(benefits.length?'<h4>Benefícios documentados</h4><div class="fact-grid">'+benefits.map(item).join("")+'</div>':'')+(deliveries.length?'<h4>Atividades de gestão e execução</h4>'+["confirmed","in_progress","hypothesis","ai_recommendation"].map(c=>{const group=deliveries.filter(x=>x.classification===c);return group.length?'<details class="group"><summary>'+htmlEscape(groupLabel(c))+' · '+group.length+'</summary><div class="fact-grid">'+group.map(item).join("")+'</div></details>':'';}).join(""):''));
    const roadmap=dated.length?'<div class="roadmap"><div class="road-axis"><span>'+dateLabel(new Date(min).toISOString().slice(0,10))+'</span><span>'+dateLabel(new Date(max-86400000).toISOString().slice(0,10))+'</span></div><div class="month-axis">'+monthTicks+'</div>'+dated.map(x=>'<div class="road-row"><div><strong>'+htmlEscape(x.m.title)+'</strong><small>'+htmlEscape(x.dates.map(dateLabel).join(" a "))+' · '+htmlEscape(factLabel(x.m))+'</small></div><div class="track"><span class="road-bar '+milestoneTone(x.m)+'" style="left:'+100*(x.from-min)/(max-min)+'%;width:'+100*(x.to-x.from+86400000)/(max-min)+'%"></span>'+refMarker+'</div></div>').join("")+'</div><p class="muted">Verde: concluído · Azul: em andamento · Âmbar: planejado · Vermelho: prazo vencido · Cinza: cancelado. Datas dos marcos selecionados. Linha tracejada: referência '+htmlEscape(dateLabel(refDate))+'.</p>':'';
    add("cronograma","Cronograma","Etapas e próximos marcos",roadmap+parsed.filter(x=>!dated.includes(x)).map(x=>item(x.m)).join("")+(stories.length?'<p class="muted">Histórias vinculadas às etapas selecionadas: '+stories.filter(st=>st.classification==="confirmed").length+' concluídas de '+stories.length+'.</p>':''));
    add("riscos","Pontos de atenção","Riscos e dependências",riskFacts.length?'<div class="fact-grid">'+riskFacts.map(item).join("")+'</div>':'');
    const steps=shareable.filter(x=>x.kind==="next_step");
    add("governanca","Governança","Prioridades, decisões e compromissos",steps.length?'<div class="fact-grid">'+steps.map(item).join("")+'</div>':'');
    const clientCss=`
    .client-report{max-width:1240px;padding-top:0}.client-report .masthead{background:#102d48;color:white;margin:0 -16px 20px;padding:14px 22px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.client-report .masthead .logo{width:118px;height:64px;background:#fff;border-radius:8px}.client-report .mastbrand{display:flex;align-items:center;gap:14px}.client-report .mastbrand small{display:block;color:#b8d1e5}.client-report .hero{background:linear-gradient(120deg,#102d48,#176084);color:white;border:0;padding:38px;min-height:245px;display:flex;flex-direction:column;justify-content:center}.client-report .hero h1,.client-report .hero .desc{color:white}.client-report .hero .eyebrow{color:#b4e2fb}.client-report .hero h1{font-size:clamp(26px,4vw,42px);max-width:900px}.client-report .chip{background:#fff;color:#19334b}.client-report .panel{padding:24px;margin:20px 0;border-radius:15px;scroll-margin-top:85px}.client-report .panel h3{color:#027bbb}.client-report .panel h2{font-size:23px}.client-report .metrics{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}.client-report .metric{border-top:3px solid #1676ad}.client-report .metric.green{border-top-color:#087b65}.client-report .metric.amber{border-top-color:#b97518}.client-report .report-nav{position:sticky;top:0;z-index:4;display:flex;flex-wrap:wrap;gap:6px;margin:14px 0;padding:10px;background:#fff;border:1px solid #dce5ef;border-radius:10px}.client-report .report-nav a{color:#174a73;text-decoration:none;padding:7px 10px;font-weight:600;font-size:12px}.client-report .report-nav a:hover{text-decoration:underline}.client-report .fact-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px}.client-report .fact{border:1px solid #dce5ef;border-radius:10px;padding:15px;background:#fbfdff;break-inside:avoid}.client-report .fact-head{display:flex;flex-wrap:wrap;gap:8px;align-items:start;justify-content:space-between}.client-report .fact-head strong{flex:1 1 150px;overflow-wrap:anywhere}.client-report .fact p{margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere}.client-report .state{font-size:11px;font-weight:700;border-radius:5px;padding:4px 7px}.client-report .state.green{color:#087b65;background:#e2f4ec}.client-report .state.blue{color:#145782;background:#e8f3fa}.client-report .state.amber{color:#92560e;background:#fff2dc}.client-report .group{margin:12px 0;padding:10px;border:1px solid #dce5ef;border-radius:9px}.client-report .group summary{cursor:pointer;font-weight:650;margin-bottom:8px}.client-report .roadmap{padding:12px;background:#f6f9fc;border-radius:10px}.client-report .today-marker{position:absolute;top:-4px;bottom:-4px;border-left:2px dashed #173a59;z-index:2}.client-report .month-axis{position:relative;margin-left:36%;height:20px;font-size:10px}.client-report .month-tick{position:absolute;white-space:nowrap;transform:translateX(-50%)}.client-report .road-axis{display:flex;justify-content:space-between;margin-left:36%;font-size:11px}.client-report .road-row{display:grid;grid-template-columns:35% 1fr;gap:10px;align-items:center;margin:14px 0;break-inside:avoid}.client-report .road-row small{display:block;color:#53687b}.client-report .track{height:20px;background:#e4ebf2;position:relative;border-radius:5px}.client-report .road-bar{position:absolute;height:100%;border-radius:4px}.client-report .road-bar.red{background:#b94a48}.client-report .road-bar.neutral{background:#8796a5}.client-report .state.red{background:#fbe8e7;color:#9f3434}.client-report .state.neutral{background:#edf1f4;color:#53687b}.client-report .road-bar.green{background:#087b65}.client-report .road-bar.blue{background:#1676ad}.client-report .road-bar.amber{background:#b97518}.client-report .health{border-left:4px solid #1676ad;padding:10px;background:#f4f8fc}.client-report .narrative{white-space:pre-wrap}.client-report .closing{background:#102d48;color:white;padding:24px;border-radius:12px}.client-report .foot{flex-wrap:wrap;gap:8px}.client-report .present-controls{display:none;gap:8px;align-items:center}.client-report.present .present-controls{display:flex;position:sticky;bottom:0;background:#fff;padding:12px;border:1px solid #dce5ef;z-index:5;justify-content:center}.client-report.present .slide:not(.active),.client-report.present .report-nav,.client-report.present .foot{display:none}.client-report.present .slide.active{min-height:65vh}.client-report button{background:#19496c;color:white;border:1px solid #48738e;border-radius:7px;padding:8px 12px;cursor:pointer}.client-report button:disabled{opacity:.5}.client-report .disclaimer{font-size:11px;color:#53687b;margin:12px 0}@media(max-width:550px){.client-report .hero,.client-report .panel{padding:18px}.client-report .metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.client-report .road-row{grid-template-columns:1fr}.client-report .road-axis{margin-left:0}.client-report .report-nav{position:static}}@media print{.client-report .masthead{background:#fff;color:#19334b;margin:0;padding:8px}.client-report .mastbrand small{color:#19334b}.client-report .hero,.client-report .closing{background:#fff;color:#19334b;border:1px solid #dce5ef;min-height:0}.client-report .hero h1,.client-report .hero .desc,.client-report .hero .eyebrow{color:#19334b}.client-report .report-nav,.client-report .present-controls,.client-report .masthead button{display:none!important}.client-report.present .slide{display:block!important;min-height:0!important}.client-report .fact-grid{grid-template-columns:1fr 1fr}.client-report .track,.client-report .road-bar,.client-report .bar,.client-report .state{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
    `;
    return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Status Report Cliente - '+htmlEscape(project.name)+'</title><style>'+css+clientCss+'</style></head><body><main class="wrap client-report" id="client-report"><div class="masthead"><div class="mastbrand"><img class="logo" src="'+logo+'" alt="Consult Services Tecnologia"><div><strong>CONSULT SERVICES TECNOLOGIA</strong><small>Commander · Status Report Cliente</small></div></div><div><button type="button" id="present-start">Apresentar</button> <button type="button" onclick="window.print()">Imprimir / PDF</button></div></div><header class="hero slide"><p class="eyebrow">STATUS REPORT · VISÃO EXECUTIVA</p><h1>'+htmlEscape(project.name)+'</h1>'+(project.clientName?'<p class="desc">Cliente: '+htmlEscape(project.clientName)+'</p>':'')+(publicObjectiveText?'<p class="desc">'+htmlEscape(publicObjectiveText)+'</p>':'')+'<div class="chips"><span class="chip">Referência: '+htmlEscape(period)+'</span><span class="chip">Emissão: '+htmlEscape(issueDate)+'</span></div></header><nav class="report-nav" aria-label="Seções">'+sections.map(x=>'<a href="#'+x.id+'">'+x.label+'</a>').join("")+'</nav>'+(!published?'<p class="disclaimer">'+approvalNotice+'</p>':'')+sections.map((x,i)=>'<section class="panel slide" id="'+x.id+'"><h3>'+String(i+1).padStart(2,"0")+' · '+x.label+'</h3><h2>'+x.title+'</h2>'+x.body+'</section>').join("")+'<section class="closing slide"><h2>Obrigado pela atenção</h2><p>Commander · Gestão de Projetos</p></section><footer class="foot"><span>CONSULT SERVICES TECNOLOGIA · Commander / Relatório Cliente</span><span>Emitido em '+htmlEscape(issueDate)+'</span></footer><div class="present-controls"><button id="prev" type="button">Anterior</button><span id="slide-count" aria-live="polite"></span><button id="next" type="button">Próximo</button><button id="exit" type="button">Sair</button></div></main><script>(function(){var root=document.getElementById("client-report"),slides=Array.from(root.querySelectorAll(".slide")),index=0;function show(n){index=Math.max(0,Math.min(slides.length-1,n));slides.forEach(function(s,i){s.classList.toggle("active",i===index)});document.getElementById("slide-count").textContent=(index+1)+" / "+slides.length;document.getElementById("prev").disabled=index===0;document.getElementById("next").disabled=index===slides.length-1;window.scrollTo(0,0)}function exit(){root.classList.remove("present");slides.forEach(function(s){s.classList.remove("active")})}document.getElementById("present-start").onclick=function(){root.classList.add("present");show(0)};document.getElementById("prev").onclick=function(){show(index-1)};document.getElementById("next").onclick=function(){show(index+1)};document.getElementById("exit").onclick=exit;document.addEventListener("keydown",function(e){if(!root.classList.contains("present"))return;if(e.key==="Escape")exit();if(e.key==="ArrowRight")show(index+1);if(e.key==="ArrowLeft")show(index-1)});var closed=[];window.addEventListener("beforeprint",function(){closed=Array.from(root.querySelectorAll("details:not([open])"));closed.forEach(function(d){d.open=true})});window.addEventListener("afterprint",function(){closed.forEach(function(d){d.open=false})})})();</script></body></html>';

  }
  const sprintById=new Map((scrum?.scrum.sprints||[]).map(sp=>[sp.id,sp]));
   const selectedSprintIds=new Set(sprintById.keys());
   const internalStories=(scrum?.internal?.stories||[]).filter(st=>!show("sprints")||!st.sprint_id||selectedSprintIds.has(st.sprint_id));
   const dateBR=(v:string|null|undefined)=>v?.match(/^\d{4}-\d{2}-\d{2}/)?v.slice(0,10).split("-").reverse().join("/"):v||"Não informado";
   const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(scrum?.generated_at||Date.now()));
   const sortedSprints=[...(scrum?.scrum.sprints||[])].sort((a,b)=>a.start_date.localeCompare(b.start_date)||a.name.localeCompare(b.name,"pt-BR",{numeric:true}));
   const missingOwner=internalStories.filter(st=>!st.responsible).length;
   const missingPoints=internalStories.filter(st=>st.story_points==null).length;
   const closedStories=internalStories.filter(st=>st.workflow_stage==="closed");
   const activeStories=internalStories.filter(st=>st.workflow_stage==="active");
   const metric=(label:string,value:string|number,note="")=>`<div class="metric"><small>${htmlEscape(label)}</small><strong>${htmlEscape(String(value))}</strong><em>${htmlEscape(note)}</em></div>`;
   const qualitySection=show("stories")&&scrum?.internal&&internalStories.length?`<section class="panel"><h2>Qualidade dos registros selecionados</h2><p class="muted">Completude cadastral, não desempenho da equipe.</p>${[
     ["US com responsável",internalStories.length-missingOwner],["US com estimativa",internalStories.length-missingPoints],["US com sprint",internalStories.filter(st=>st.sprint_id).length],["US com prazo",internalStories.filter(st=>st.due_date).length]
   ].map(([label,n])=>`<div class="quality-row" data-percent="${Math.round(Number(n)*100/internalStories.length)}" style="margin:9px 0"><div class="quality-label">${label} · ${n}/${internalStories.length} · ${Math.round(Number(n)*100/internalStories.length)}%</div><div style="height:7px;background:#edf2f7;border-radius:5px"><div style="height:7px;border-radius:5px;width:${Math.round(Number(n)*100/internalStories.length)}%;background:${Number(n)===internalStories.length?"#16876d":Number(n)*2<internalStories.length?"#b94a48":"#ce861a"}"></div></div></div>`).join("")}</section>`:"";
   const currentSprints=sortedSprints.filter(sp=>sp.start_date<=today&&sp.end_date>=today);
   const currentSection=show("sprints")&&currentSprints.length?`<section class="panel"><h2>Sprints vigentes na data da extração</h2>${currentSprints.map(sp=>`<div style="margin:12px 0;break-inside:avoid"><h2>${htmlEscape(sp.name)}</h2><p>${htmlEscape(sp.goal||"Meta não registrada")} · ${htmlEscape(dateBR(sp.start_date))} a ${htmlEscape(dateBR(sp.end_date))}</p><div class="metrics">${metric("US concluídas",sp.closed+" / "+sp.stories)}${metric("Canceladas",sp.cancelled??0)}${metric("Pontos entregues",sp.points_done+" / "+sp.points_planned)}${metric("Impedidas",sp.blocked)}${metric("Atrasadas",sp.overdue)}</div></div>`).join("")}</section>`:"";
   const overlaps=sortedSprints.flatMap((a,i)=>sortedSprints.slice(i+1).filter(b=>b.start_date<=a.end_date&&a.start_date<=b.end_date).map(b=>a.name+" / "+b.name));
   const alerts=[...(show("sprints")?sortedSprints.filter(sp=>sp.end_date<today&&sp.closed+(sp.cancelled??0)<sp.stories).map(sp=>sp.name+": prazo encerrado em "+dateBR(sp.end_date)+", "+(sp.stories-sp.closed-(sp.cancelled??0))+" US não concluídas ("+sp.overdue+" atrasadas). Revisar planejamento e impactos."):[]),...(show("stories")&&missingOwner?[`${missingOwner} US selecionadas sem responsável: revisar atribuição.`]:[]),...(show("stories")&&missingPoints?[`${missingPoints} US selecionadas sem estimativa: revisar planejamento.`]:[]),...(show("sprints")?currentSprints.filter(sp=>sp.closed+(sp.cancelled??0)<sp.stories).map(sp=>sp.name+": "+(sp.stories-sp.closed-(sp.cancelled??0))+" US ainda não encerradas; conferir prazo e capacidade."):[]),...(show("sprints")?overlaps.map(v=>"Períodos sobrepostos: "+v+". Confirmar se intencional."):[])];
   const sprintPointsMax=Math.max(1,...(scrum?.scrum.sprints||[]).map(sp=>sp.points_planned));
   const pointsChart=isInternal&&show("sprints")&&scrum?.scrum.sprints.length?`
    <div class="sprint-points-chart" aria-label="Story points planejados e concluídos por sprint">
      <h2>Complexidade x concluído por sprint</h2>
      <p class="muted">Azul: planejado · Verde: concluído (US CLOSED). Não equivale ao percentual físico do trabalho.</p>
      ${sortedSprints.map(sp=>`
      <div class="sprint-points-row" data-sprint-name="${htmlEscape(sp.name)}" data-planned="${sp.points_planned}" data-done="${sp.points_done}">
        <span>${htmlEscape(sp.name.split("|")[0].trim())}</span>
        <div class="sprint-points-bars" aria-hidden="true"><span class="sprint-points-planned" style="width:${100*sp.points_planned/sprintPointsMax}%"></span><span class="sprint-points-done" style="width:${100*sp.points_done/sprintPointsMax}%"></span></div>
        <strong>${sp.points_done} / ${sp.points_planned} pts</strong>
      </div>`).join("")}
      <p class="muted">Estimativas desconhecidas não são tratadas como zero de esforço. Histórias que continuam em outra sprint são pontuadas apenas uma vez.</p>
    </div>`: "";
   const internalStoryLines=internalStories.slice().sort((a,b)=>(sprintById.get(a.sprint_id||"")?.start_date||"9999").localeCompare(sprintById.get(b.sprint_id||"")?.start_date||"9999")||a.title.localeCompare(b.title,"pt-BR")).slice(0,100).map(st=>{
     const sp=st.sprint_id?sprintById.get(st.sprint_id):null;
     const continuation=st.description?.match(/Planejamento entre sprints:\s*([^\n]+)/)?.[1]?.split(". Esta US")[0]||"";
     const points=st.story_points===null||st.story_points===undefined?"Não estimada":st.story_points+" pts";
     const dateNote=st.due_date&&!sp?"Prazo da US: "+dateBR(st.due_date):st.due_date&&sp&&st.due_date>=sp.start_date&&st.due_date<=sp.end_date?"Prazo da US: "+dateBR(st.due_date):st.due_date&&sp?"Prazo da US "+dateBR(st.due_date)+" fora da janela da sprint; revisar":"Prazo individual não definido";
     return {id:st.id,title:st.title,sprint:sp?.name||"Sem Sprint",points,status:({new:"Nova",ready:"Pronta",active:"Em execução",resolved:"Resolvida",closed:"Concluída",review:"Em revisão",rework:"Retrabalho",rejected:"Rejeitada",cancelled:"Cancelada"} as Record<string,string>)[st.workflow_stage]||st.workflow_stage,responsible:teamOwnerLabel(st.responsible),details:(continuation?"Continuidade: "+continuation+" · ":"")+dateNote+(st.blocked?" · IMPEDIDA: "+st.blocker_reason:"")};
   });
   const scrumSection=show("sprints")&&scrum?.scrum.enabled&&scrum.scrum.sprints.length?`
   <section class="panel" style="margin:16px 0"><div class="scrum-overview"><h3>07 · Scrum</h3><h2>Panorama de Sprints</h2>
   <p class="empty">Indicadores calculados a partir do estado atual das US. Não representam a situação histórica do período escolhido.</p>
   <div class="metrics" style="margin:12px 0"><div class="metric"><small>SPRINTS</small><strong>${scrum.scrum.sprints.length}</strong></div>
   <div class="metric"><small>US SELECIONADAS</small><strong>${scrum.scrum.stories_total}</strong></div>
   <div class="metric"><small>TASKS SELECIONADAS</small><strong>${scrum.scrum.tasks_total}</strong><em>${scrum.scrum.tasks_done} concluídas</em></div></div></div>
   ${pointsChart}
    <div class="report-table-wrap"><table class="report-table sprint-summary-table"><thead><tr><th>Sprint</th><th>Período</th><th>US concluídas</th><th>Canceladas</th><th>Pontos concluídos</th><th>Atraso</th><th>Bloqueio</th></tr></thead><tbody>${sortedSprints.map(sp=>{const {state,color}=sprintReportState(sp,internalStories,today,true);return `<tr><td>${htmlEscape(sp.name)}<div style="color:${color};font-weight:600;margin-top:4px">${htmlEscape(state)}</div>${sp.status==="planned"&&sp.start_date>today&&sp.active>0?`<small>Execução antecipada: ${sp.active} US em andamento.</small>`:""}</td><td>${htmlEscape(dateBR(sp.start_date))} a ${htmlEscape(dateBR(sp.end_date))}</td><td>${sp.closed} / ${sp.stories}<div class="team-progress" style="height:6px;margin:5px 0"><span style="background:${color};width:${sp.stories?Math.min(100,sp.closed/sp.stories*100):0}%"></span></div></td><td>${sp.cancelled??0}</td><td>${sp.points_done} / ${sp.points_planned}</td><td>${sp.overdue}</td><td>${sp.blocked}</td></tr>`}).join("")}</tbody></table></div>
   </section>`: "";
  const internalSection=isInternal&&scrum?.internal&&(show("stories")||show("tasks"))?`
   <section class="panel" style="margin:16px 0"><h3>08 · Operação interna</h3><h2>US, Tasks e impedimentos</h2>
   ${internalStoryLines.length?`<div class="report-table-wrap"><table class="report-table team-stories-table"><thead><tr><th>User Story</th><th>Sprint principal</th><th>Pontos</th><th>Estado</th><th>Responsável</th><th>Prazo e continuidade</th></tr></thead><tbody>${internalStoryLines.map(st=>`<tr><td><div><strong>${htmlEscape(st.title)}</strong></div></td><td>${htmlEscape(st.sprint)}</td><td>${htmlEscape(st.points)}</td><td>${htmlEscape(st.status)}</td><td>${htmlEscape(st.responsible)}</td><td>${htmlEscape(st.details)}</td></tr>`).join("")}</tbody></table></div>`:`<p class="empty">Nenhuma US selecionada nas sprints do relatório.</p>`}
   <h2 style="margin-top:18px">Tasks de desenvolvimento</h2>
   ${list(scrum.internal.tasks.slice(0,35).map(t=>({title:t.title,note:t.state.toUpperCase()+" · "+(t.responsible||"Sem responsável")})),"Nenhuma Task de desenvolvimento cadastrada nesta extração. Isso não confirma ausência de trabalho em andamento.")}
   </section>`: "";
  if(noneSelected){
    return '<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Status Report Equipe</title><style>'+css+'</style></head><body><main class="wrap"><header class="hero"><h1>'+htmlEscape(project.name)+'</h1><p>Relatório Equipe · '+htmlEscape(period)+' · '+htmlEscape(issueDate)+'</p></header><section class="panel"><h2>'+(analysis?.nextSteps?.trim()?"Próximos passos registrados":"Nenhum conteúdo selecionado")+'</h2><p>'+htmlEscape(analysis?.nextSteps?.trim()||"Selecione registros antes da emissão.")+'</p></section></main></body></html>';
  }
  const teamOperational=cards.map(x=>({...x,...(scrum?.kanban.items||[]).find(c=>c.id===x.id),status:x.columnKey||x.status})).filter(c=>!c.sourceRef||!/^scrum[:_-]/i.test(c.sourceRef));
  const teamPending=teamOperational.filter(c=>!["done","concluida"].includes(c.status));
  const teamCompleted=teamOperational.length-teamPending.length;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Status Report — ${htmlEscape(project.name)}</title><style>${css}.team-report{max-width:1240px}.team-report .hero{background:#102d48;color:#fff;padding:28px;border-radius:14px}.team-report .hero h1,.team-report .hero .desc,.team-report .hero .eyebrow,.team-report .hero .topright{color:#fff}.team-report .hero .chip{background:#fff;color:#19334b}.team-report .panel{border-radius:12px;scroll-margin-top:90px}.team-report .metrics{grid-template-columns:repeat(auto-fit,minmax(145px,1fr))}.team-report .metric{border-top:3px solid #1676ad}.team-report .team-nav{display:flex;flex-wrap:wrap;gap:6px;position:sticky;top:0;z-index:4;background:#fff;padding:10px;border:1px solid #dce5ef;border-radius:10px;margin:14px 0}.team-report .team-nav a{color:#174a73;padding:6px 9px;text-decoration:none;font-size:12px;font-weight:600}.team-report .team-tools,.team-report .team-present-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0}.team-report .team-present-controls{display:none}.team-report button{background:#19496c;color:white;border:1px solid #48738e;border-radius:7px;padding:8px 12px;cursor:pointer}.team-report button:disabled{opacity:.5}.team-report.team-present .team-nav,.team-report.team-present .foot,.team-report.team-present .actions{display:none}.team-report.team-present .grid{display:contents}.team-report.team-present [data-team-slide]:not(.team-active){display:none!important}.team-report.team-present .team-present-controls{display:flex;position:sticky;bottom:0;justify-content:center;background:#fff;padding:12px;z-index:5}.team-report .team-progress{display:flex;height:10px;border-radius:6px;overflow:hidden;background:#e4ebf2;margin:12px 0}.team-report .team-progress span{display:block;height:100%}@media(max-width:550px){.team-report .hero{padding:18px}.team-report .team-nav{position:static}.team-report .metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}@media print{.team-report .hero{background:#fff;color:#19334b;border:1px solid #dce5ef}.team-report .hero h1,.team-report .hero .desc,.team-report .hero .eyebrow,.team-report .hero .topright{color:#19334b}.team-report .team-nav,.team-report .team-tools,.team-report .team-present-controls{display:none!important}.team-report.team-present [data-team-slide]:not(.team-active){display:revert!important}.team-report.team-present .grid{display:grid}.team-report.team-present .foot{display:flex}.team-report .team-progress{-webkit-print-color-adjust:exact;print-color-adjust:exact}}.team-report .team-group{margin:20px 0;scroll-margin-top:85px}.team-report .team-group-title{font-size:22px;color:#173a59;margin:12px 0;border-bottom:2px solid #dce5ef;padding-bottom:8px}.team-report .team-group>.panel{margin:12px 0}.team-report .hero{background:linear-gradient(120deg,#102d48,#176084);padding:30px}.team-report .team-nav a{border-radius:6px;background:#f2f6fa}.team-report .team-nav a:hover,.team-report .team-nav a:focus{background:#dcebf6}.team-report .team-group .metric{min-width:0}.team-report .team-group .report-table-wrap{overflow-x:auto}.team-report .team-group .report-table{min-width:620px}.team-report .team-group details>summary{cursor:pointer;font-weight:600;color:#173a59}.team-report .team-sprint-row{padding:10px 0;border-bottom:1px solid #e1e8f1;break-inside:avoid}.team-report .team-sprint-head{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}.team-report .team-sprint-row .team-progress{margin:7px 0}.team-report .team-group .team-progress{height:9px}.team-report.team-present .team-group.team-active{min-height:55vh}.team-report .team-alert-list li{padding:5px 0}@media print{.team-report .hero{background:#fff}.team-report .team-group .report-table{min-width:0}.team-report .team-group-title{break-after:avoid}.team-report .team-group.team-active{min-height:0!important}.team-report .team-group{display:block!important}.team-report .team-group .report-table-wrap{overflow:visible}}.team-report .team-compact-overview .metrics{grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:8px 0 16px}.team-report .team-compact-overview .metric{padding:10px}.team-report .team-compact-overview .metric strong{margin:5px 0 0}.team-report .team-compact-overview h3{margin-top:12px}.team-report .operational-kanban-table td{overflow-wrap:anywhere}@media(max-width:550px){.team-report .team-compact-overview .metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}@media print{.team-report .team-compact-overview .metrics{grid-template-columns:repeat(4,minmax(0,1fr))}}</style></head><body><main class="wrap team-report">
<header class="hero"><div class="top"><img class="logo" src="${logo}" alt="Consult Services Tecnologia"><div class="topright">RELATÓRIO ${isInternal?"GERENCIAL":"EXECUTIVO"}<br><small style="font-weight:400">MODELO INSTITUCIONAL · V4.2 PREVIEW</small></div></div><p class="eyebrow" style="margin-top:24px">GESTÃO DE PROJETOS</p><div class="rule"></div><span class="eyebrow">COMMANDER · STATUS REPORT</span><h1>${htmlEscape(project.name)}</h1><p class="desc">${htmlEscape(project.objective||"Objetivo do projeto não registrado.")}</p><div class="chips"><span class="chip">Período: ${htmlEscape(period)}</span><span class="chip">Emitido: ${htmlEscape(issueDate)}</span><span class="chip">Público: ${isInternal?"Equipe interna":"Cliente"}</span><span class="chip warning">Riscos ativos: ${atRisk.length}</span></div></header>
<div class="team-tools"><button type="button" id="team-start">Apresentar</button><button type="button" onclick="window.print()">Imprimir / PDF</button></div><nav class="team-nav" id="team-nav" aria-label="Seções do relatório"></nav>
${show("cards")||show("risks")||show("decisions")||show("stories")||show("sprints")?`<section class="team-group" id="team-overview" data-team-label="Visão gerencial"><h2 class="team-group-title">Visão gerencial</h2>${show("cards")||show("risks")||show("decisions")||show("stories")||show("sprints")?`<section class="panel"><h3>01 · Leitura gerencial</h3><h2>Resumo executivo</h2>${analysis?.executiveSummary?.trim()?`<div class="report-ai-text">${safeMarkdownHtml(analysis.executiveSummary)}</div><p class="muted">Análise Kairos baseada nos registros autorizados.</p>`:`<div class="rule-diagnosis"><h4>Diagnóstico automático por regras</h4><p>${htmlEscape([show("stories")?`${closedStories.length} de ${internalStories.length} US selecionadas concluídas; ${missingOwner} sem responsável e ${missingPoints} sem estimativa.`:"",show("sprints")?`${sortedSprints.filter(sp=>sp.end_date<today&&sp.closed+(sp.cancelled??0)<sp.stories).length} sprint(s) com prazo encerrado e US pendentes.`:"",show("risks")?`${atRisk.length} risco(s) ativo(s) na seleção.`:"",show("decisions")?`${undecided.length} decisão(ões) pendente(s).`:"",show("cards")?`${done} de ${total} cards concluídos.`:""].filter(Boolean).join(" "))}</p><p class="muted">Calculado a partir dos registros selecionados, sem IA generativa. Consulte os alertas gerenciais para as ações de revisão.</p></div>`}<p>Os indicadores de Scrum, Kanban e governança acima representam registros selecionados, não avanço físico do escopo.</p><p><strong>Para decisão:</strong> revisar os riscos e decisões pendentes abaixo antes de assumir compromissos com o próximo ciclo.</p></section>`:""}
${healthReportHtml(scrum)}
${show("stories")||show("cards")||show("risks")||show("decisions")?`<section class="panel team-compact-overview"><h2>Indicadores dos registros selecionados</h2>${show("stories")&&scrum?.internal?`<h3>Scrum</h3><div class="metrics">${metric("US",internalStories.length)}${metric("Concluídas",closedStories.length)}${metric("Em execução",activeStories.length)}${metric("Impedidas",internalStories.filter(st=>st.blocked).length)}</div>${internalStories.length?`<div class="team-progress" role="img" aria-label="Distribuição das US"><span style="background:#178c72;width:${closedStories.length/internalStories.length*100}%"></span><span style="background:#ce861a;width:${activeStories.length/internalStories.length*100}%"></span></div><p class="muted">${closedStories.length}/${internalStories.length} US concluídas · ${activeStories.length} em execução · ${internalStories.length-closedStories.length-activeStories.length} em outros estados.</p>`:""}<p class="muted">Pontos entregues / estimados: ${closedStories.reduce((n,st)=>n+Number(st.story_points||0),0)} / ${internalStories.reduce((n,st)=>n+Number(st.story_points||0),0)}.</p>`:""}${show("cards")?`<h3>Kanban</h3><div class="metrics">${metric("Atividades",teamOperational.length)}${metric("Concluídas",teamCompleted)}${metric("Pendentes",teamPending.length)}${metric("Atrasadas",teamPending.filter(c=>c.dueDate&&c.dueDate.slice(0,10)<today).length)}</div>`:""}${show("risks")||show("decisions")?`<h3>Governança</h3><div class="metrics">${show("risks")?metric("Riscos ativos",atRisk.length)+((scrum?.riskAssessments?.length)?metric("Riscos críticos",scrum.riskAssessments.filter(r=>["aberto","em_mitigacao"].includes(r.status.toLowerCase())&&r.severity==="Crítico").length)+metric("Riscos altos",scrum.riskAssessments.filter(r=>["aberto","em_mitigacao"].includes(r.status.toLowerCase())&&r.severity==="Alto").length):""):""}${show("decisions")?metric("Decisões pendentes",undecided.length):""}</div>`:""}<p class="muted">Contagens da seleção editorial, não avanço físico do projeto.</p></section>`:""}
${alerts.length?`<section class="panel"><h2>Alertas gerenciais · regras objetivas</h2><ul class="team-alert-list">${alerts.map(a=>`<li>${htmlEscape(a)}</li>`).join("")}</ul><p class="muted">Recomendações para revisão, não previsão de atraso.</p></section>`:""}
${qualitySection}
<div class="note">RELATÓRIO EXTRAÍDO DE DADOS CADASTRADOS. Contagens representam registros Kanban disponíveis no momento da geração, não o percentual físico de conclusão do projeto. Ausência de registros não comprova ausência de riscos ou impedimentos. O Kanban e a lista de riscos representam o estado atual, não um retrato retrospectivo. ${periodEvents===null?"Não há recorte temporal de eventos.":`Eventos registrados no período selecionado: ${periodEvents}. Esses eventos não equivalem a entregas concluídas.`}</div></section>`:""}
${(show("sprints")||show("cards"))&&Boolean(scrum)?`<section class="team-group" id="team-schedule" data-team-label="Cronograma e Sprints"><h2 class="team-group-title">Cronograma e Sprints</h2>${(show("sprints")||show("cards"))&&scrum?projectTimelineHtml(sortedSprints,internalStories,today,"Registros selecionados",true,scrum.project,scrum.kanban.items||[]):""}
${currentSection}
${scrumSection}</section>`:""}
${show("cards")?`<section class="team-group" id="team-kanban" data-team-label="Kanban"><h2 class="team-group-title">Kanban</h2>${show("cards")?`<section class="panel" style="grid-column:1/-1"><h3>02 · Fluxo de trabalho</h3><h2>Atividades operacionais / Kanban</h2>${operationalKanbanHtml(cards.map(x=>({...x,...(scrum?.kanban.items||[]).find(c=>c.id===x.id),status:x.columnKey||x.status})),today,scrum?.project||{},true,true)}</section>`:""}</section>`:""}
${Boolean(internalSection)?`<section class="team-group" id="team-scrum" data-team-label="Scrum · US e Tasks"><h2 class="team-group-title">Scrum · US e Tasks</h2>${internalSection}</section>`:""}
${show("risks")&&Boolean(scrum?.riskAssessments?.length)?`<section class="team-group" id="team-risks" data-team-label="Riscos"><h2 class="team-group-title">Riscos</h2>${show("risks")&&scrum?.riskAssessments?.length?riskReportHtml(scrum.riskAssessments,"internal"):""}
${show("risks")&&includeMitigationAnnex?riskMitigationAnnexHtml(scrum?.riskAssessments||[]):""}</section>`:""}
${show("decisions")||Boolean(analysis?.nextSteps?.trim())||(show("meetings")&&isInternal)?`<section class="team-group" id="team-governance" data-team-label="Governança"><h2 class="team-group-title">Governança</h2>${show("decisions")?`<section class="panel"><h3>04 · Governança</h3><h2>Decisões necessárias</h2>${list(undecided.map(x=>({title:x.title,note:x.status})),"Nenhuma decisão pendente registrada.")}</section>`:""}
${Boolean(analysis?.nextSteps?.trim())?`<section class="panel"><h3>05 · Perspectiva</h3><h2>Próximos passos</h2>${teamNextStepsHtml(analysis?.nextSteps||"",internalStories)}</section>`:""}
${show("meetings")&&isInternal?(scrum?.internal?.meetingSource==="local"?`<p class="note">Registros de reuniões de homologação local, não oficiais.</p>`:"")+meetingReportSection(scrum?.internal?.meetingLines||[]):""}</section>`:""}
${Boolean(periodMetrics)?`<section class="team-group" id="team-evolution" data-team-label="Movimentação do período"><h2 class="team-group-title">Movimentação do período</h2>${periodMetrics?`<section class="panel" style="margin-bottom:14px"><h3>Registros do período</h3><h2>Movimentação documentada</h2><div class="item">Atividades criadas <span>${periodMetrics.tasksCreated}</span></div><div class="item">Riscos registrados <span>${periodMetrics.risksRegistered}</span></div><div class="item">Decisões registradas <span>${periodMetrics.decisionsRegistered}</span></div><div class="item">Eventos de tarefas no histórico <span>${periodMetrics.activityEvents}</span></div><p class="empty">Datas filtram a criação de registros e os eventos registrados; situação de cartões, riscos e decisões é atual, não reconstrução histórica.</p></section>`:""}</section>`:""}
<footer class="foot"><span>CONSULT SERVICES TECNOLOGIA · Commander / Relatório Equipe</span><span>Registro gerado em ${htmlEscape(issueDate)}</span></footer>
<div class="team-present-controls"><button type="button" id="team-prev">Anterior</button><span id="team-count" aria-live="polite"></span><button type="button" id="team-next">Próximo</button><button type="button" id="team-exit">Sair</button></div></main><script>(function(){var root=document.querySelector(".team-report"),nav=document.getElementById("team-nav");if(!root||!nav)return;var slides=Array.from(root.querySelectorAll(":scope > header, :scope > .team-group"));var index=0;slides.forEach(function(el,i){el.setAttribute("data-team-slide","");if(!el.id)el.id="team-section-"+i;var h=el.querySelector("h2,h1");if(!h)return;var a=document.createElement("a");a.href="#"+el.id;a.textContent=i===0?"Capa":el.getAttribute("data-team-label")||h.textContent;nav.appendChild(a)});function show(n){index=Math.max(0,Math.min(slides.length-1,n));slides.forEach(function(el,i){el.classList.toggle("team-active",i===index)});document.getElementById("team-count").textContent=(index+1)+" / "+slides.length;document.getElementById("team-prev").disabled=index===0;document.getElementById("team-next").disabled=index===slides.length-1;window.scrollTo(0,0)}function exit(){root.classList.remove("team-present");slides.forEach(function(el){el.classList.remove("team-active")})}document.getElementById("team-start").onclick=function(){root.classList.add("team-present");show(0)};document.getElementById("team-prev").onclick=function(){show(index-1)};document.getElementById("team-next").onclick=function(){show(index+1)};document.getElementById("team-exit").onclick=exit;document.addEventListener("keydown",function(e){if(!root.classList.contains("team-present")||/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName))return;if(e.key==="Escape")exit();if(e.key==="ArrowRight"){e.preventDefault();show(index+1)}if(e.key==="ArrowLeft"){e.preventDefault();show(index-1)}});var closed=[];window.addEventListener("beforeprint",function(){closed=Array.from(root.querySelectorAll("details:not([open])"));closed.forEach(function(d){d.open=true})});window.addEventListener("afterprint",function(){closed.forEach(function(d){d.open=false})})})();</script></body></html>`;
}
function historicalDocument(data:ReportData,audience:ReportAudience,narrative:AiAnalysis|null,issued:string){
 if(audience==="internal"&&data.internalSelection&&Object.values(data.internalSelection).every(values=>values.length===0)){
  const hasNext=Boolean(narrative?.nextSteps?.trim());
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Status Report Equipe arquivado</title><style>'+css+'</style></head><body><main class="wrap"><header class="hero"><h1>'+htmlEscape(data.project.name)+'</h1><p>Relatório Equipe · '+htmlEscape(issued)+'</p></header><section class="panel"><h2>'+(hasNext?'Próximos passos registrados':'Nenhum conteúdo selecionado')+'</h2><p>'+htmlEscape(hasNext?narrative?.nextSteps||'':'Nenhum registro foi incluído nesta emissão.')+'</p></section></main></body></html>';
 }
 if(audience==="client"){
  const listPublic=(kind:string)=>{
    const values=(data.publicFacts||[]).filter(item=>item.kind===kind);
    return values.length?values.map(item=>'<div class="item"><div>'+htmlEscape(item.title)+'</div><span>'+htmlEscape(item.classification)+(item.due_date?' · '+htmlEscape(item.due_date):'')+'</span></div>').join(""):'<p class="empty">Nenhum conteúdo dessa categoria aprovado para divulgação.</p>';
  };
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório Cliente arquivado · '+htmlEscape(data.project.name)+'</title><style>'+css+'</style></head><body><main class="wrap">'
   +'<header class="hero"><h3>COMMANDER · RELATÓRIO CLIENTE ARQUIVADO</h3><h1>'+htmlEscape(data.project.name)+'</h1><p>Emitido: '+htmlEscape(issued)+'</p></header>'
   +'<div class="note">Documento histórico imutável. Valores compartilhados são registros do sistema, não confirmação de aceite ou entrega contratual.</div>'
   +(data.clientHealth?'<section class="panel"><h2>Saúde operacional aprovada</h2><p>'+htmlEscape(data.clientHealth.classification)+' · Referência '+htmlEscape(data.clientHealth.referenceDate)+'</p></section>':'')
   +(data.clientExecutiveComplement?.trim()?'<section class="panel"><h2>Acompanhamento executivo aprovado</h2><p style="white-space:pre-wrap">'+htmlEscape(data.clientExecutiveComplement)+'</p></section>':'')
   +((data.publicFacts||[]).some(x=>x.kind==="deliverable")?'<section class="panel"><h2>Atividades selecionadas</h2>'+listPublic('deliverable')+'</section>':'')
   +((data.publicFacts||[]).some(x=>x.kind==="next_step")?'<section class="panel"><h2>Decisões e encaminhamentos</h2>'+listPublic('next_step')+'</section>':'')
   +'<footer class="foot">Commander · Relatório Cliente arquivado</footer><div class="actions"><button onclick="window.print()">Salvar PDF / Imprimir</button></div></main></body></html>';
 }

 if(audience==="internal"&&data.internalSelection){
  const chosen=data.internalSelection;
  const entries:string[]=[healthReportHtml(data)];
  const item=(title:string,detail="")=>'<div class="item"><div>'+htmlEscape(title)+'</div><span>'+htmlEscape(detail)+'</span></div>';
  if(chosen.cards.length){
   entries.push('<section class="panel"><h2>Atividades operacionais / Kanban</h2>'+operationalKanbanHtml(data.kanban.items||[],data.generated_at,data.project,true)+'</section>');
  }
  if(chosen.sprints.length||chosen.cards.length){
   entries.push(projectTimelineHtml(data.scrum.sprints,data.internal?.stories||[],data.generated_at,"Registros selecionados",true,data.project,data.kanban.items||[]));
   entries.push('<section class="panel"><h2>Sprints selecionadas</h2>'+
    data.scrum.sprints.map(sp=>item(sp.name,sp.status+" · "+sp.start_date+" a "+sp.end_date)).join("")+'</section>');
  }
  if(chosen.stories.length&&data.internal){
   entries.push('<section class="panel"><h2>Histórias de Usuário selecionadas</h2>'+
    data.internal.stories.map(st=>item(st.title,st.workflow_stage)).join("")+'</section>');
  }
  if(chosen.tasks.length&&data.internal){
   entries.push('<section class="panel"><h2>Tasks selecionadas</h2>'+
    data.internal.tasks.map(task=>item(task.title,task.state)).join("")+'</section>');
  }
  if(chosen.risks.length&&data.riskAssessments?.length)entries.push(riskReportHtml(data.riskAssessments,"internal"));
  if(chosen.decisions.length)entries.push('<section class="panel"><h2>Decisões selecionadas</h2>'+
   data.governance.client_decisions.map(d=>item(d.title,d.status)).join("")+'</section>');
  if(chosen.meetings.length&&data.internal?.meetingLines?.length){
    entries.push(meetingReportSection(data.internal.meetingLines.filter(m=>chosen.meetings.includes(m.sourceReference))));
  }
  if(narrative?.nextSteps?.trim())entries.push('<section class="panel"><h2>Próximos passos</h2>'+teamNextStepsHtml(narrative.nextSteps,data.internal?.stories||[])+'</section>');
   if(chosen.risks.length&&data.riskAssessments?.length)entries.push(riskMitigationAnnexHtml(data.riskAssessments));
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Status Report Equipe arquivado</title><style>'+
   css+'</style></head><body><main class="wrap"><header class="hero"><h1>'+htmlEscape(data.project.name)+
   '</h1><p>Relatório Equipe · '+htmlEscape(issued)+'</p></header><p class="note">Emissão arquivada com seleção editorial preservada.</p>'+
   entries.join("")+'<footer class="foot">Commander · Emissão registrada</footer></main></body></html>';
 }
 const rows=data.scrum.sprints.map(sp=>'<div class="item"><div><b>'+htmlEscape(sp.name)+'</b><p>Período: '+htmlEscape(sp.start_date)+' a '+htmlEscape(sp.end_date)+'</p><p>US concluídas: '+sp.closed+'/'+sp.stories+' · Canceladas: '+(sp.cancelled??0)+' · Story points: '+sp.points_done+'/'+sp.points_planned+' · Atrasadas: '+sp.overdue+'</p></div><span>'+htmlEscape(sp.status)+'</span></div>').join("");
 const internal=audience==="internal"&&data.internal?'<section class="panel"><h2>Detalhamento interno</h2>'+data.internal.stories.map(st=>'<div class="item"><div>'+htmlEscape(st.title)+'</div><span>'+htmlEscape(st.workflow_stage)+' · '+htmlEscape(st.responsible||"Não atribuído")+'</span></div>').join("")+'</section>':"";
 const meetingHistory=audience==="internal"?meetingReportSection(data.internal?.meetingLines||[]):"";

 return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Emissão arquivada · '+htmlEscape(data.project.name)+'</title><style>'+css+'</style></head><body><main class="wrap"><header class="hero"><h3>COMMANDER · EMISSÃO ARQUIVADA</h3><h1>'+htmlEscape(data.project.name)+'</h1><p>'+htmlEscape(audience==="internal"?"Status Report Gerencial":"Status Report Executivo")+'</p><p>Emitido: '+htmlEscape(issued)+'</p></header>'+ (audience==="internal"?healthReportHtml(data):'') +'<div class="note">Documento histórico. Os dados abaixo são aqueles preservados na emissão e não serão recalculados ao abrir este arquivo.</div><section class="metrics"><div class="metric"><small>ATIVIDADES</small><strong>'+data.kanban.total+'</strong></div><div class="metric"><small>CONCLUÍDAS</small><strong>'+data.kanban.done+'</strong></div><div class="metric"><small>RISCOS ATIVOS</small><strong>'+data.governance.risks_open+'</strong></div><div class="metric"><small>DECISÕES PENDENTES</small><strong>'+data.governance.decisions_pending+'</strong></div></section><section class="panel"><h2>Histórico das Sprints</h2>'+(rows||'<p>Projeto sem Sprints registradas.</p>')+'</section><section class="panel"><h2>Entregas operacionais</h2>'+data.kanban.completed_titles.map(t=>'<div class="item">'+htmlEscape(t)+'</div>').join("")+'</section><section class="panel"><h2>Decisões registradas</h2>'+data.governance.client_decisions.map(d=>'<div class="item">'+htmlEscape(d.title)+' · '+htmlEscape(d.status)+'</div>').join("")+'</section>'+(data.riskAssessments?riskReportHtml(data.riskAssessments,"internal",{includeMitigationAnnex:true}):'<section class="panel"><h2>Histórico de riscos</h2><p>Avaliações estruturadas não foram preservadas nesta emissão antiga.</p></section>')+(narrative?'<section class="panel"><h2>Leitura Kairos registrada</h2><p>'+htmlEscape(narrative.executiveSummary)+'</p><p>'+htmlEscape(narrative.riskAnalysis)+'</p><p>'+htmlEscape(narrative.nextSteps)+'</p></section>':"")+meetingHistory+internal+'<footer class="foot">Commander · Emissão registrada</footer><div class="actions"><button onclick="window.print()">Imprimir ou salvar PDF</button></div></main></body></html>';
}
export default function StatusReportPage() {
 const [projects,setProjects]=useState<Project[]>([]);
 const [brandLogoData,setBrandLogoData]=useState("");
 const [brandName,setBrandName]=useState("Commander");
 useEffect(()=>{
  let active=true;
  void measuredFetch("/api/status-report/logo",{headers:getClientAuthHeaders(),cache:"no-store"})
   .then(async response=>{if(!response.ok)throw Error("Logo da empresa ativa indisponível");const payload=await response.json();if(!active)return;setBrandLogoData(payload.dataUri||"");setBrandName(payload.companyName||"Commander")})
   .catch(()=>{if(active){setBrandLogoData("");setBrandName("Commander")}});
  return()=>{active=false};
 },[]);

 const [projectId,setProjectId]=useState("");
 const [mobileReportPane,setMobileReportPane]=useState<"content"|"preview">("content");
 const [board,setBoard]=useState<Board|null>(null);
 const [audience,setAudience]=useState<ReportAudience>("client");
 const [internalSelection,setInternalSelection]=useState<InternalReportSelection|null>(null);
 const [clientFactIds,setClientFactIds]=useState<string[]|null>(null);
 const [clientCandidates,setClientCandidates]=useState<ClientReportFact[]|null>(null);
 const [clientCandidatesStatus,setClientCandidatesStatus]=useState("");
 const [teamNextSteps,setTeamNextSteps]=useState("");
 const [clientExecutiveComplement,setClientExecutiveComplement]=useState("");
 const [clientExecutiveApproved,setClientExecutiveApproved]=useState(false);
 const [approvedHealthKey,setApprovedHealthKey]=useState("");
 const [clientExecutiveGenerating,setClientExecutiveGenerating]=useState(false);
 const [clientExecutiveSource,setClientExecutiveSource]=useState("");
 const [clientExecutiveError,setClientExecutiveError]=useState("");
 const [scrumReport,setScrumReport]=useState<ReportData|null>(null);
 const [selectionCatalog,setSelectionCatalog]=useState<ReportData|null>(null);
 const [retryRevision,setRetryRevision]=useState(0);
 const [factsRevision,setFactsRevision]=useState(0);
 const [scrumStatus,setScrumStatus]=useState("Consultando indicadores do projeto...");
 const [history,setHistory]=useState<Array<{id:string;audience:string;created_at:string;generated_by_email:string|null}>>([]);
 const [historyId,setHistoryId]=useState("");
 const [historyData,setHistoryData]=useState<ReportData|null>(null);
 const [historyAudience,setHistoryAudience]=useState<ReportAudience>("client");
 const [historyNarrative,setHistoryNarrative]=useState<AiAnalysis|null>(null);
 const [historyIssued,setHistoryIssued]=useState("");
 const [issuing,setIssuing]=useState(false);
 const [risks,setRisks]=useState<Risk[]>([]);
 const [decisions,setDecisions]=useState<Decision[]>([]);
 const [status,setStatus]=useState("Selecione um projeto para gerar um relatório.");
 const [busy,setBusy]=useState(false);
 const [pdfBusy,setPdfBusy]=useState(false);
 const [includeMitigationAnnex,setIncludeMitigationAnnex]=useState(true);
 const [periodMode,setPeriodMode]=useState<"current"|"period">("current");
 const [start,setStart]=useState(()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),"01"].join("-")});
 const [end,setEnd]=useState(()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")});
 const [analysis,setAnalysis]=useState<AiAnalysis|null>(null);
 const [analysisRequest,setAnalysisRequest]=useState({key:"",revision:0});
 const [analysisLoading,setAnalysisLoading]=useState(false);
 const [analysisStatus,setAnalysisStatus]=useState("Selecione um projeto para solicitar a análise do Kairos.");
 const [periodEvents,setPeriodEvents]=useState<number|null>(null);
 const [periodMetrics,setPeriodMetrics]=useState<PeriodMetrics|null>(null);
 const period=periodMode==="current"?"Situação atual":`${start} a ${end}`;
 const analysisKey=[projectId,audience,periodMode,start,end].join("|");
 useEffect(()=>{if(!projectId){setScrumReport(null);return}let live=true;setScrumReport(null);setScrumStatus("Consultando indicadores do projeto...");
  void measuredFetch("/api/status-report/scrum?projectId="+encodeURIComponent(projectId)+"&audience="+audience,{headers:getClientAuthHeaders(),cache:"no-store"})
   .then(async r=>{const j=await r.json();if(!r.ok)throw Error(j.error||"Consulta indisponível");if(live){setScrumReport(j.data);setScrumStatus("Indicadores operacionais consultados.")}})
   .catch(e=>{if(live)setScrumStatus(e instanceof Error?e.message:"Falha ao consultar Scrum.")});
  return()=>{live=false};
 },[projectId,audience,factsRevision,retryRevision]);
 useEffect(()=>{if(!projectId)return;let live=true;void measuredFetch("/api/status-report/history?projectId="+encodeURIComponent(projectId),{headers:getClientAuthHeaders(),cache:"no-store"})
  .then(r=>r.json()).then(j=>{if(live)setHistory(j.data||[])}).catch(()=>{});return()=>{live=false};},[projectId]);
 useEffect(()=>{let mounted=true;void (async()=>{try{
  const res=await measuredFetch("/api/projects",{headers:getClientAuthHeaders(),cache:"no-store"});if(!res.ok)throw Error("Sem acesso à lista de projetos.");
  const payload=await res.json();if(mounted){const projects=(payload.data??[]) as Project[];setProjects(projects);setProjectId(payload.meta?.activeProjectId??projects[0]?.id??"");}
 }catch(e){if(mounted)setStatus(e instanceof Error?e.message:"Falha ao carregar projetos.");}})();return()=>{mounted=false}},[]);
 useEffect(()=>{if(!projectId)return;let cancelled=false;void(async()=>{setBusy(true);setBoard(null);try{
   const endpoints=["tasks","risks","decisions"].map(x=>measuredFetch(`/api/projects/${encodeURIComponent(projectId)}/${x}`,{headers:getClientAuthHeaders(),cache:"no-store"}));
   const responses=await Promise.all(endpoints);if(responses.some(x=>!x.ok))throw Error("Não foi possível consultar todos os registros do projeto. Relatório não gerado.");
   const payloads=await Promise.all(responses.map(x=>x.json()));if(cancelled)return;
   setBoard(payloads[0].data);setRisks(payloads[1].data??[]);setDecisions(payloads[2].data??[]);setStatus("Dados consultados; relatório pronto para exportação.");
  }catch(e){if(!cancelled)setStatus(e instanceof Error?e.message:"Erro ao consolidar dados.");}finally{if(!cancelled)setBusy(false);}})();return()=>{cancelled=true}},[projectId,retryRevision]);
 useEffect(()=>{if(!projectId||analysisRequest.key!==analysisKey){setAnalysisLoading(false);setAnalysis(null);setPeriodEvents(null);setPeriodMetrics(null);setAnalysisStatus(projectId?"Análise Kairos opcional. Os indicadores operacionais estão disponíveis.":"Selecione um projeto.");return;}if(periodMode==="period"&&(!start||!end||start>end)){setAnalysis(null);setAnalysisStatus("Corrija as datas do período.");return;}let cancelled=false;setAnalysis(null);setPeriodEvents(null);setPeriodMetrics(null);setAnalysisLoading(true);setAnalysisStatus("Kairos analisando os registros autorizados...");void(async()=>{try{const response=await measuredFetch("/api/status-report/analysis",{method:"POST",headers:getClientAuthHeaders({"Content-Type":"application/json"}),body:JSON.stringify({projectId,mode:periodMode,start,end,audience}),cache:"no-store"});const payload=await response.json();if(!response.ok)throw Error(payload.error||"Falha na análise.");if(!cancelled){setAnalysis(payload.data?.analysis??null);setPeriodEvents(payload.data?.periodEvents??null);setPeriodMetrics(payload.data?.periodMetrics??null);setAnalysisStatus(payload.data?.source==="ai"?"Análise Kairos gerada. Revise antes de enviar ao cliente.":payload.warning||"Análise de IA indisponível.");}}catch(e){if(!cancelled){setAnalysisStatus(e instanceof Error?e.message:"Falha na análise.");setAnalysis(null);}}finally{if(!cancelled)setAnalysisLoading(false);}})();return()=>{cancelled=true};},[projectId,periodMode,start,end,audience,analysisKey,analysisRequest.key,analysisRequest.revision]);
 const project=projects.find(x=>x.id===projectId);
 useEffect(()=>{setInternalSelection(null);setClientFactIds(null);setClientCandidates(null);setSelectionCatalog(null);setTeamNextSteps("");setClientExecutiveComplement("");setClientExecutiveApproved(false);setApprovedHealthKey("");setClientExecutiveSource("");setClientExecutiveError("");},[projectId]);
 // The selectable Scrum inventory is independent of the report audience.
 // Only authorized editors can retrieve the internal catalogue; public rendering
 // continues to use the server-generated, client-safe candidate projection.
 useEffect(()=>{
  if(!projectId)return;
  let active=true;setSelectionCatalog(null);
  void measuredFetch("/api/status-report/scrum?projectId="+encodeURIComponent(projectId)+"&audience=internal",
   {headers:getClientAuthHeaders(),cache:"no-store"})
   .then(async response=>{if(!response.ok)return null;const body=await response.json();return body.data as ReportData|null})
   .then(data=>{if(active)setSelectionCatalog(data)})
   .catch(()=>{if(active)setSelectionCatalog(null)});
  return()=>{active=false};
 },[projectId,retryRevision]);
 useEffect(()=>{
  if(!projectId)return;
  let live=true;setClientCandidates(null);setClientCandidatesStatus("Consultando conteúdo do projeto...");
  void measuredFetch("/api/status-report/client-candidates?projectId="+encodeURIComponent(projectId),
   {headers:getClientAuthHeaders(),cache:"no-store"})
   .then(async response=>{const payload=await response.json();if(!response.ok)throw Error(payload.error||"Conteúdo indisponível.");if(live){setClientCandidates(payload.data||[]);setClientCandidatesStatus("");}})
   .catch(error=>{if(live){setClientCandidatesStatus(error instanceof Error?error.message:"Falha ao consultar conteúdo.");}});
  return()=>{live=false};
 },[projectId,retryRevision]);
 const cards=useMemo(()=>board?.columns.flatMap(x=>x.cards)||[],[board]);

 const sourceCatalog=selectionCatalog??scrumReport;
 const availableInternal:InternalReportSelection={
  cards:cards.map(x=>x.id),risks:risks.map(x=>x.id),decisions:decisions.map(x=>x.id),
  sprints:sourceCatalog?.scrum.sprints.map(x=>x.id)||[],
  stories:sourceCatalog?.internal?.stories.map(x=>x.id)||[],
  tasks:sourceCatalog?.internal?.tasks.map(x=>x.id)||[],
  meetings:sourceCatalog?.internal?.meetingLines?.map(x=>x.sourceReference)||[],
 };
 const chosenInternal=internalSelection??availableInternal;
 const clientItems=clientSelectableFacts(clientCandidates||[]);
 // Single project-level selection is projected to each report audience.
 const isClientFactSelected=(fact:ClientReportFact):boolean=>{
  if(fact.kind==="deliverable"&&fact.id.startsWith("task:"))return chosenInternal.cards.includes(fact.id.slice(5));
  if(fact.kind==="milestone"&&fact.id.startsWith("sprint:"))return chosenInternal.sprints.includes(fact.id.slice(7));
  if(fact.kind==="next_step"&&fact.id.startsWith("decision:"))return chosenInternal.decisions.includes(fact.id.slice(9));
  if(fact.kind==="risk"){
   const ref=fact.id.startsWith("risk:")?fact.id:fact.source_reference;
   if(ref?.startsWith("risk:"))return chosenInternal.risks.includes(ref.slice(5));
  }
  return (clientFactIds??clientItems.map(x=>x.id)).includes(fact.id);
 };
 const chosenClientFactIds=clientItems.filter(isClientFactSelected).map(item=>item.id);
 const healthCandidate=sourceCatalog?.health;
 const healthKey=healthCandidate&&!healthCandidate.incomplete?projectId+"|"+healthCandidate.classification+"|"+healthCandidate.referenceDate+"|"+healthCandidate.version:"";
 const clientHealthApproved=Boolean(healthKey&&approvedHealthKey===healthKey);
 const clientHealth=clientHealthApproved&&healthCandidate?{classification:healthCandidate.classification,referenceDate:healthCandidate.referenceDate,version:healthCandidate.version}:undefined;
 const visibleClientReport=scrumReport&&audience==="client"?{
  ...scrumReport,
  publicFacts:selectClientReportFacts(clientCandidates||[],chosenClientFactIds),
  clientExecutiveComplement:clientExecutiveApproved?clientExecutiveComplement.trim():"",
  clientHealth,health:undefined,
  riskAssessments:[] // External risks are rendered exclusively as safe, selected client facts.
 }:scrumReport;
 const meetingGroups=groupReportMeetings(sourceCatalog?.internal?.meetingLines||[]);
 function toggleMeetingPoints(ids:string[],checked:boolean){
  const set=new Set(ids);setInternalSelection(previous=>{const base=previous??availableInternal;return {...base,meetings:checked?[...new Set([...base.meetings,...ids])]:base.meetings.filter(id=>!set.has(id))};});
 }
 const internalGroups:Array<{key:InternalReportSelectionKey;label:string;items:Array<{id:string;title:string}>}>=[
  {key:"cards",label:"Cards e entregas do Kanban",items:cards.map(x=>({id:x.id,title:x.title}))},
  {key:"risks",label:"Riscos",items:risks.map(x=>({id:x.id,title:x.title}))},
  {key:"decisions",label:"Decisões",items:decisions.map(x=>({id:x.id,title:x.title}))},
  {key:"sprints",label:"Sprints e suas US",items:(sourceCatalog?.scrum.sprints||[]).map(x=>({id:x.id,title:x.name+" · "+x.status+" · "+(sourceCatalog?.internal?.stories||[]).filter(st=>st.sprint_id===x.id).length+" US"}))},
  {key:"stories",label:"Histórias de Usuário",items:(sourceCatalog?.internal?.stories||[]).map(x=>({id:x.id,title:x.title+" · "+x.workflow_stage}))},
  {key:"tasks",label:"Tasks do Scrum",items:(sourceCatalog?.internal?.tasks||[]).map(x=>({id:x.id,title:x.title+" · "+x.state}))},
  {key:"meetings",label:"Compromissos e pendências das reuniões (somente Equipe)",items:(sourceCatalog?.internal?.meetingLines||[]).map(x=>({id:x.sourceReference,title:x.meetingTitle+" · "+x.title}))}
 ];
 function toggleInternalItem(key:InternalReportSelectionKey,id:string,checked:boolean){
  if(key==="sprints"||key==="stories"){
   const linkedStoryIds=key==="sprints"
    ?(sourceCatalog?.internal?.stories||[]).filter(st=>st.sprint_id===id).map(st=>st.id)
    :[id];
   const linked=new Set(linkedStoryIds);
   const linkedTasks=new Set((sourceCatalog?.internal?.tasks||[]).filter(t=>t.story_id&&linked.has(t.story_id)).map(t=>t.id));
   setInternalSelection(previous=>{
    const base=previous??availableInternal;
    return {...base,
      ...(key==="sprints"?{sprints:checked?[...new Set([...base.sprints,id])]:base.sprints.filter(value=>value!==id)}:{}),
      stories:checked?[...new Set([...base.stories,...linked])]:base.stories.filter(value=>!linked.has(value)),
      tasks:checked?[...new Set([...base.tasks,...linkedTasks])]:base.tasks.filter(value=>!linkedTasks.has(value))
    };
   });
   return;
  }
  setInternalSelection(previous=>{
   const base=previous??availableInternal;
   return {...base,[key]:checked?[...new Set([...base[key],id])]:base[key].filter(value=>value!==id)};
  });
 }
 const visibleCards=audience==="internal"?cards.filter(x=>chosenInternal.cards.includes(x.id)):cards;
 const visibleRisks=audience==="internal"?risks.filter(x=>chosenInternal.risks.includes(x.id)):risks;
 const visibleDecisions=audience==="internal"?decisions.filter(x=>chosenInternal.decisions.includes(x.id)):decisions;
 const selectedKanban={
   items:(scrumReport?.kanban.items||[]).filter(c=>chosenInternal.cards.includes(c.id)),
   total:visibleCards.length,
   todo:visibleCards.filter(c=>["todo","to_do","aberta"].includes(c.columnKey)||c.status==="aberta").length,
   doing:visibleCards.filter(c=>["doing","em_andamento"].includes(c.columnKey)||c.status==="em_andamento").length,
   done:visibleCards.filter(c=>["done","concluida"].includes(c.columnKey)||c.status==="concluida").length,
   overdue:visibleCards.filter(c=>c.dueDate&&c.dueDate<new Date().toISOString().slice(0,10)&&!["done","concluida"].includes(c.status)).length,
   completed_titles:visibleCards.filter(c=>["done","concluida"].includes(c.columnKey)||c.status==="concluida").slice(0,12).map(c=>c.title)
 };
 const visibleScrum=audience==="internal"&&scrumReport?{
  ...applyInternalReportSelection(scrumReport,chosenInternal),
  kanban:selectedKanban,
  governance:{...scrumReport.governance,
   risks_open:visibleRisks.filter(r=>["aberto","em_mitigacao"].includes(r.status)).length,
   decisions_pending:visibleDecisions.filter(d=>["aberta","em_andamento"].includes(d.status)).length,
   client_decisions:scrumReport.governance.client_decisions.filter(d=>visibleDecisions.some(x=>x.title===d.title))
  }
 }:visibleClientReport;
 const visibleNextSteps=audience==="internal"?teamNextSteps.trim():"";
 const visibleAnalysis=audience==="internal"?
  (visibleNextSteps||(!internalSelection&&analysis)?{
    executiveSummary:internalSelection?"":analysis?.executiveSummary||"",
    riskAnalysis:internalSelection?"":analysis?.riskAnalysis||"",
    nextSteps:visibleNextSteps||(!internalSelection?analysis?.nextSteps||"":"")
   }:null):analysis;
 const issueDate=new Date().toLocaleDateString("pt-BR");
 const reportHtml=project&&board&&scrumReport&&(audience!=="client"||clientCandidates!==null)?renumberReportSections(reportDocument(project,visibleCards,audience==="client"?risks.map(r=>({...r,owner:null,mitigation:null})):visibleRisks,visibleDecisions,period,issueDate,visibleAnalysis,audience==="internal"&&internalSelection?null:periodEvents,audience==="internal"&&internalSelection?null:periodMetrics,audience,visibleScrum,audience==="internal"&&includeMitigationAnnex,audience==="internal"?chosenInternal:undefined)):"";
 const documentHtml=reportHtml.replaceAll(BRAND_LOGO_URL,brandLogoData).replaceAll("CONSULT SERVICES TECNOLOGIA",htmlEscape(brandName)).replaceAll('alt="Consult Services Tecnologia"','alt="'+htmlEscape(brandName)+'"');
 async function issue():Promise<string|null>{
  if(!projectId||!scrumReport||!documentHtml||issuing||(audience==="client"&&clientCandidates===null))return null;
  if(audience==="client"&&clientExecutiveComplement.trim()&&!clientExecutiveApproved){setStatus("Revise e aprove o Complemento Executivo antes de emitir.");return null;}
  setIssuing(true);setStatus("Registrando emissão...");
  try{
   const r=await measuredFetch("/api/status-report/history",{method:"POST",headers:getClientAuthHeaders({"Content-Type":"application/json"}),body:JSON.stringify({projectId,audience,mode:periodMode,start,end,narrative:visibleAnalysis,...(audience==="internal"?{internalSelection:chosenInternal}:{clientFactIds:chosenClientFactIds,clientExecutiveComplement:clientExecutiveComplement.trim(),clientExecutiveApproved,clientHealthApproved,clientHealthClassification:clientHealth?.classification,clientHealthReferenceDate:clientHealth?.referenceDate})}),cache:"no-store"});
   const j=await r.json();if(!r.ok)throw Error(j.error||"Falha ao registrar emissão.");
   setStatus("Emissão registrada no histórico: "+j.data.id);
   setHistory(h=>[j.data,...h]);setHistoryId(j.data.id);
   return j.data.id as string;
  }catch(e){setStatus(e instanceof Error?e.message:"Falha ao registrar emissão.");return null;}finally{setIssuing(false)}
 }
 async function openHistory(id:string){
  setHistoryId(id);setHistoryData(null);setHistoryNarrative(null);
  if(!id)return;
  try{const r=await measuredFetch("/api/status-report/history?projectId="+encodeURIComponent(projectId)+"&id="+encodeURIComponent(id),{headers:getClientAuthHeaders(),cache:"no-store"});
  const j=await r.json();if(!r.ok)throw Error(j.error||"Emissão indisponível.");
  setHistoryData(j.data?.report_data||null);
  setHistoryAudience(j.data?.audience==="internal"?"internal":"client");
  setHistoryNarrative(j.data?.narrative||null);
  setHistoryIssued(j.data?.created_at||"");
  }catch(e){setStatus(e instanceof Error?e.message:"Falha ao consultar histórico.");}
 }
 function archivedHtml(){
  if(!historyData)return "";
  const content=historicalDocument(historyData,historyAudience,historyNarrative,historyIssued);
  const logo=brandLogoData?'<div class="top"><img class="logo" src="'+htmlEscape(brandLogoData)+'" alt="'+htmlEscape(brandName)+'"></div>':"";
  return content.replace('<header class="hero">','<header class="hero">'+logo);
 }
 async function exportHistory(format:"html"|"pdf"){
  if(!historyData)return;
  const html=archivedHtml();
  if(format==="pdf"){
   setPdfBusy(true);
   try{await downloadReportDocumentPdf(html,"status-report-arquivado-"+historyId+".pdf");setStatus("PDF da emissão arquivada gerado.");}
   catch(e){setStatus(e instanceof Error?e.message:"Não foi possível exportar PDF.");}
   finally{setPdfBusy(false);}
   return;
  }
  const blob=new Blob([html],{type:"text/html;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");link.href=url;link.download="status-report-arquivado-"+historyId+".html";link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),3000);
 }
 async function downloadPdf(){
  if(!documentHtml||!project||pdfBusy||busy)return;
  if(!brandLogoData){setStatus("Logo da empresa ativa indisponível. Verifique o whitelabel antes de exportar.");return;}
  setPdfBusy(true);
  try{
   const filename="status-report-"+(audience==="client"?"cliente":"equipe")+"-"+project.id+"-"+new Date().toISOString().slice(0,10)+".pdf";
   const pdfHtml=documentHtml;
   await downloadReportDocumentPdf(pdfHtml,filename);
   setStatus("PDF gerado, registrando emissão...");
   await issue();
  }catch(e){setStatus(e instanceof Error?e.message:"Não foi possível gerar o PDF.");}
  finally{setPdfBusy(false);}
 }
 async function download(){
  if(!documentHtml||!project)return;
  if(!brandLogoData){setStatus("A logo da empresa ativa não está disponível. Verifique o whitelabel antes de exportar.");return;}
  const issuedId=await issue();if(!issuedId)return;
  const blob=new Blob([documentHtml],{type:"text/html;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");
  link.href=url;link.download=`status-report-${project.id}-${new Date().toISOString().slice(0,10)}.html`;
  link.click();URL.revokeObjectURL(url);
 }

 return <main className="space-y-4">
 <header className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs uppercase tracking-wider text-(--text-secondary)">Commander · Kairos</p><h1 className="text-2xl font-semibold">Status Report do Projeto</h1><p className="text-sm text-(--text-secondary)">Relatório executivo para cliente ou gerencial para equipe, com dados de Scrum e Kanban.</p></div><Link className="rounded-lg border border-(--border) px-3 py-2 text-sm" href="/projects">Voltar aos projetos</Link></header>
 <section className="grid gap-3 rounded-xl border border-(--border) bg-(--bg-surface) p-4 md:grid-cols-[2fr_1fr_auto]">
 <label className="text-sm">Projeto<select className="mt-1 block w-full rounded-lg border border-(--border) bg-(--bg-surface) px-3 py-2" value={projectId} onChange={e=>setProjectId(e.target.value)}>{projects.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
 <div className="text-sm"><label className="block">Período de referência<select className="mt-1 block w-full rounded-lg border border-(--border) bg-(--bg-surface) px-3 py-2" value={periodMode} onChange={e=>setPeriodMode(e.target.value==="period"?"period":"current")}><option value="current">Situação atual</option><option value="period">Período personalizado</option></select></label>{periodMode==="period"&&<div className="mt-2 grid grid-cols-2 gap-2"><label>Início<input type="date" className="mt-1 block w-full rounded border p-2" value={start} max={end} onChange={e=>setStart(e.target.value)}/></label><label>Fim<input type="date" className="mt-1 block w-full rounded border p-2" value={end} min={start} onChange={e=>setEnd(e.target.value)}/></label></div>}</div>
 <div className="flex flex-wrap gap-2 self-end"><button type="button" onClick={()=>void download()} disabled={!documentHtml||busy||pdfBusy||issuing} className="workspace-button-secondary px-4 py-2 text-sm disabled:opacity-50">Baixar HTML</button><button type="button" onClick={()=>void downloadPdf()} disabled={!documentHtml||busy||pdfBusy||issuing} className="workspace-button-primary px-4 py-2 text-sm disabled:opacity-50">{pdfBusy?"Gerando PDF...":"Baixar PDF"}</button></div>
 </section>
 <section className="workspace-card space-y-3 p-4" aria-label="Seleção de público do relatório">
   <div><h2 className="text-base font-semibold">Público e conteúdo</h2>
     <p className="mt-1 text-xs text-(--text-secondary)">Os relatórios utilizam os mesmos fatos de origem e aplicam regras de visibilidade distintas.</p>
   </div>
   <div className="grid gap-2 sm:grid-cols-2">
     <button type="button" aria-pressed={audience==="client"} onClick={()=>setAudience("client")}
       className={audience==="client"?"rounded-lg border-2 border-(--accent) bg-(--accent-soft) p-4 text-left":"rounded-lg border border-(--border) p-4 text-left"}>
       <span className="block text-sm font-semibold">Cliente · Executivo</span>
       <span className="mt-1 block text-xs text-(--text-secondary)">Objetivos, entregas autorizadas, riscos relevantes, marcos e próximos passos.</span>
     </button>
     <button type="button" aria-pressed={audience==="internal"} onClick={()=>setAudience("internal")}
       className={audience==="internal"?"rounded-lg border-2 border-(--accent) bg-(--accent-soft) p-4 text-left":"rounded-lg border border-(--border) p-4 text-left"}>
       <span className="block text-sm font-semibold">Equipe · Gerencial</span>
       <span className="mt-1 block text-xs text-(--text-secondary)">Backlog, Sprints, US, Tasks, responsáveis, decisões e impedimentos.</span>
     </button>
   </div>
 </section>
 <section className="workspace-card flex flex-wrap items-center justify-between gap-3 p-4">
  <div><p className="text-sm font-semibold">Relatório selecionado: {audience==="client"?"Executivo · Cliente":"Gerencial · Equipe"}</p>
    <p className="mt-1 text-xs text-(--text-secondary)">Para alterar o público, utilize os dois cartões acima.</p>
  </div>
  <button type="button" className="workspace-button-primary px-4 py-2 text-sm disabled:opacity-50" disabled={!documentHtml||issuing} onClick={()=>void issue()}>{issuing?"Registrando...":"Registrar emissão no histórico"}</button>
 </section>
 <p role="status" aria-live="polite" className="workspace-card border-l-4 border-(--accent) p-3 text-sm">{status}</p>
 {!documentHtml&&projectId?<div role="alert" className="workspace-card flex flex-wrap items-center justify-between gap-3 p-3 text-sm text-(--warning)">
   <span>Prévia não disponível. {busy?"Carregando registros do projeto.":!scrumReport?scrumStatus:!board?"Dados do Kanban indisponíveis.": "Confira a origem dos dados antes de emitir."}</span>
   <button type="button" className="workspace-button-secondary px-3 py-2 text-xs" disabled={busy} onClick={()=>setRetryRevision(r=>r+1)}>Reconsultar dados</button>
  </div>:null}
 <section className="space-y-3" aria-label="Área de preparação e prévia do Status Report">
  <nav className="grid grid-cols-2 gap-2 xl:hidden" aria-label="Visualização do Status Report">
   <button type="button" aria-pressed={mobileReportPane==="content"} onClick={()=>setMobileReportPane("content")}
    className={mobileReportPane==="content"?"workspace-button-primary px-3 py-2 text-sm":"workspace-button-secondary px-3 py-2 text-sm"}>Conteúdo e aprovação</button>
   <button type="button" aria-pressed={mobileReportPane==="preview"} onClick={()=>setMobileReportPane("preview")}
    className={mobileReportPane==="preview"?"workspace-button-primary px-3 py-2 text-sm":"workspace-button-secondary px-3 py-2 text-sm"}>Prévia do relatório</button>
  </nav>
  <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
   <section aria-label="Seleção e aprovação do conteúdo"
    className={(mobileReportPane==="preview"?"hidden ":"")+"min-w-0 space-y-3 xl:sticky xl:top-4 xl:block xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:overscroll-contain xl:pr-1"}>
    <div className="workspace-card p-4">
     <h2 className="text-base font-semibold">1. Selecionar e revisar informações</h2>
     <p className="mt-1 text-sm text-(--text-secondary)">Selecione os fatos autorizados e confira as regras de divulgação antes de emitir.</p>
     <p className="mt-2 text-xs text-(--text-secondary)">Projeto: {project?.name||"Não selecionado"} · {audience==="client"?"Cliente":"Equipe"} · {periodMode==="current"?"Situação atual":"Período personalizado"}</p>
    </div>
    <section className="workspace-card space-y-3 p-4" aria-label="Seleção única de conteúdo do projeto">
      <h3 className="font-semibold">Conteúdo do projeto | Seleção única</h3>
      <p className="text-xs text-(--text-secondary)">Uma única escolha para Cliente e Equipe. Os mesmos registros ficam selecionados ao trocar o público. Cliente recebe somente a versão resumida e segura; detalhes reservados e reuniões internas aparecem exclusivamente no relatório Equipe. Não é necessário publicar ou despublicar.</p>
      <div className="flex flex-wrap gap-2">
       <button type="button" className="workspace-button-secondary px-3 py-2 text-xs" disabled={!board||!clientCandidates} onClick={()=>{setInternalSelection(availableInternal);setClientFactIds(clientItems.map(x=>x.id))}}>Selecionar todos</button>
       <button type="button" className="workspace-button-secondary px-3 py-2 text-xs" onClick={()=>{setInternalSelection({cards:[],risks:[],decisions:[],sprints:[],stories:[],tasks:[],meetings:[]});setClientFactIds([])}}>Limpar seleção</button>
      </div>
      {(["objective","benefit"] as const).map(kind=>{
       const choices=clientItems.filter(x=>x.kind===kind);
       const labels={objective:"Objetivos",benefit:"Benefícios"};
       return <details key={kind} className="rounded-lg border border-(--border) p-3">
        <summary className="cursor-pointer text-sm font-medium">{labels[kind]} ({choices.filter(isClientFactSelected).length}/{choices.length})</summary>
        <div className="mt-3 max-h-52 space-y-2 overflow-y-auto">
         {!choices.length?<p className="text-xs text-(--text-secondary)">Nenhum registro cadastrado.</p>:choices.map(item=><label key={item.id} className="flex items-start gap-2 text-xs">
          <input type="checkbox" checked={isClientFactSelected(item)} onChange={e=>setClientFactIds(prev=>{const base=prev??clientItems.map(x=>x.id);return e.target.checked?[...new Set([...base,item.id])]:base.filter(id=>id!==item.id)})}/>
          <span>{item.title}</span>
         </label>)}
        </div>
       </details>
      })}
      {internalGroups.filter(group=>group.key!=="meetings"||audience!=="internal").map(group=><details key={group.key} className="rounded-lg border border-(--border) p-3">
       <summary className="cursor-pointer text-sm font-medium">{group.label} ({chosenInternal[group.key].length}/{group.items.length})</summary>
       <div className="mt-3 max-h-52 space-y-2 overflow-y-auto">
        {!group.items.length?<p className="text-xs text-(--text-secondary)">Nenhum registro disponível nesta categoria.</p>:group.items.map(item=><label key={item.id} className="flex items-start gap-2 text-xs">
         <input type="checkbox" checked={chosenInternal[group.key].includes(item.id)} onChange={event=>toggleInternalItem(group.key,item.id,event.target.checked)}/>
         <span>{item.title}</span>
        </label>)}
       </div>
      </details>)}
      {audience==="internal"&&<details className="rounded-lg border border-(--border) p-3">
        <summary className="cursor-pointer text-sm font-medium">Reuniões realizadas ({meetingGroups.filter(m=>m.items.some(item=>chosenInternal.meetings.includes(item.sourceReference))).length}/{meetingGroups.length})</summary>
        <p className="mt-2 text-xs text-(--text-secondary)">{meetingGroups.flatMap(m=>m.items).filter(item=>item.category!=="summary"&&chosenInternal.meetings.includes(item.sourceReference)).length} encaminhamentos selecionados. Selecione o resumo da reunião e, quando disponíveis, seus compromissos e pendências.</p>
        <div className="my-2 flex flex-wrap gap-2"><button type="button" className="workspace-button-secondary px-3 py-2 text-xs" onClick={()=>toggleMeetingPoints(availableInternal.meetings,true)}>Selecionar todas as reuniões</button><button type="button" className="workspace-button-secondary px-3 py-2 text-xs" onClick={()=>toggleMeetingPoints(availableInternal.meetings,false)}>Limpar reuniões</button></div>
        {!meetingGroups.length&&<p className="text-xs text-(--text-secondary)">Nenhuma reunião registrada.</p>}
        <div className="space-y-2">{meetingGroups.map(m=>{const ids=m.items.map(item=>item.sourceReference);const count=ids.filter(id=>chosenInternal.meetings.includes(id)).length;return <div key={m.id} className="rounded-lg border border-(--border) p-3"><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={count===ids.length} ref={node=>{if(node)node.indeterminate=count>0&&count<ids.length}} onChange={e=>toggleMeetingPoints(ids,e.target.checked)}/><span className="font-medium">{m.title}<span className="block text-xs font-normal text-(--text-secondary)">{meetingDate(m.heldAt)} · {count}/{ids.length} registros selecionados{!m.items.some(item=>item.category!=="summary")?" · Sem encaminhamentos registrados":""}{m.localOnly?" · Homologação local":""}</span></span></label><details className="ml-5 mt-2"><summary className="cursor-pointer text-xs">Ver pontos da reunião</summary><div className="mt-2 space-y-2">{m.items.map(item=><label key={item.sourceReference} className="flex items-start gap-2 text-xs"><input type="checkbox" checked={chosenInternal.meetings.includes(item.sourceReference)} onChange={e=>toggleMeetingPoints([item.sourceReference],e.target.checked)}/><span><b>{item.category==="summary"?"Resumo":item.category==="commitment"?"Compromisso":"Pendência"}</b> · {item.title}{item.details&&<span className="block text-(--text-secondary)">{item.details}</span>}</span></label>)}</div></details></div>})}</div>
       </details>}
       {clientCandidatesStatus&&<p role="status" className="text-xs text-(--text-secondary)">{clientCandidatesStatus}</p>}
      <p className="text-xs text-(--text-secondary)">Os totais indicam selecionados/disponíveis. As escolhas controlam a prévia e a emissão do público selecionado.</p>
     </section>
    {audience==="client"&&<section className="workspace-card space-y-3 p-4" aria-label="Complemento Executivo do Cliente">
      <h3 className="text-sm font-semibold">Complemento Executivo | Cliente</h3>
      <p className="text-xs text-(--text-secondary)">Descreva avanços, alinhamentos e próximos compromissos. A sugestão do Kairos usa a última reunião oficial, mas exige revisão antes de entrar no relatório.</p>
      <div className="flex flex-wrap gap-2">
       <button type="button" className="workspace-button-secondary px-3 py-2 text-xs" disabled={!projectId||clientExecutiveGenerating}
        onClick={async()=>{
         setClientExecutiveGenerating(true);setClientExecutiveError("");setClientExecutiveApproved(false);
         try{
          const response=await measuredFetch("/api/status-report/client-executive-suggestion",{method:"POST",headers:getClientAuthHeaders({"Content-Type":"application/json"}),body:JSON.stringify({projectId}),cache:"no-store"});
          const payload=await response.json();
          if(!response.ok)throw Error(payload.error||"Não foi possível gerar o resumo.");
          setClientExecutiveComplement(payload.data.suggestion||"");
          setClientExecutiveSource("Baseado em: "+payload.data.meetingTitle+" · "+new Date(payload.data.meetingDate).toLocaleDateString("pt-BR"));
         }catch(error){setClientExecutiveError(error instanceof Error?error.message:"Falha ao consultar o Kairos.");}
         finally{setClientExecutiveGenerating(false);}
        }}>{clientExecutiveGenerating?"Gerando sugestão...":"Kairos: resumir última reunião"}</button>
       <button type="button" className="workspace-button-secondary px-3 py-2 text-xs" onClick={()=>{setClientExecutiveComplement("");setClientExecutiveApproved(false);setClientExecutiveSource("");setClientExecutiveError("");}}>Limpar complemento</button>
      </div>
      {clientExecutiveSource&&<p className="text-xs text-(--text-secondary)">{clientExecutiveSource}</p>}
      {clientExecutiveError&&<p role="alert" className="text-xs text-red-700">{clientExecutiveError}</p>}
      <textarea rows={6} maxLength={3000} className="workspace-input w-full" aria-label="Texto do Complemento Executivo"
       placeholder="Principais avanços, alinhamentos com o cliente e próximos compromissos confirmados..."
       value={clientExecutiveComplement} onChange={event=>{setClientExecutiveComplement(event.target.value);setClientExecutiveApproved(false);}}/>
      <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={clientExecutiveApproved}
       disabled={!clientExecutiveComplement.trim()} onChange={event=>setClientExecutiveApproved(event.target.checked)}/>
       Revisei este texto e autorizo sua inclusão no Status Report Cliente.</label>
      <div className="rounded-lg border border-(--border) p-3"><h4 className="text-sm font-medium">Saúde operacional para o cliente</h4><p className="mt-1 text-xs text-(--text-secondary)">{healthKey?healthCandidate?.classification+" · "+healthCandidate?.referenceDate:"Classificação completa indisponível para aprovação."}</p><label className="mt-2 flex items-start gap-2 text-xs"><input type="checkbox" checked={clientHealthApproved} disabled={!healthKey} onChange={e=>setApprovedHealthKey(e.target.checked?healthKey:"")}/> Autorizo divulgar somente a classificação e a data de referência, sem evidências internas.</label></div>
      <p className="text-xs text-(--text-secondary)">{clientExecutiveApproved?"Complemento aprovado para esta emissão.":"Texto em revisão. Não será incluído na prévia ou exportação até a aprovação."}</p>
    </section>}
    {audience==="internal"&&<section className="workspace-card space-y-2 p-4" aria-label="Próximos passos da equipe">
      <h3 className="text-sm font-semibold">Próximos passos da Equipe</h3>
      <p className="text-xs text-(--text-secondary)">Preencha ações acordadas e pendentes de execução. Este campo é editorial, não cria Tasks e não deve afirmar entregas concluídas sem evidência. Se ficar vazio, a seção não deve inventar próximos passos. Use uma ação por linha e informe Responsável: e Prazo: quando disponíveis. Os dados explícitos têm prioridade sobre a US vinculada.</p>
      <textarea rows={4} className="workspace-input w-full" placeholder="Ex.: Execução das sprints conforme alinhamento técnico. Responsável: Jefferson e Mathews. Prazo: 15/12/2026" value={teamNextSteps} onChange={e=>setTeamNextSteps(e.target.value)}/>
      <button type="button" className="workspace-button-secondary px-3 py-2 text-xs" onClick={()=>setTeamNextSteps("")}>Limpar próximos passos</button>
    </section>}
    {audience==="internal"&&<label className="workspace-card flex items-center gap-2 p-3 text-sm">
     <input type="checkbox" checked={includeMitigationAnnex} onChange={e=>setIncludeMitigationAnnex(e.target.checked)}/>
     Incluir anexo de mitigação completa no relatório da Equipe (HTML e PDF)
    </label>}
    <p role="status" className="text-xs text-(--text-secondary)">{scrumStatus}</p>
    <section className="workspace-card space-y-2 p-4" aria-label="Análise opcional do Kairos">
     <h3 className="text-sm font-semibold">Análise Kairos</h3>
     <p className="text-xs text-(--text-secondary)">A análise é opcional. Não publica informações nem registra emissão automaticamente.</p>
     <button type="button" className="workspace-button-secondary rounded-lg px-4 py-2 text-sm"
      disabled={!projectId||analysisLoading} onClick={()=>setAnalysisRequest(prev=>({key:analysisKey,revision:prev.revision+1}))}>
      {analysisLoading?"Analisando...":"Gerar análise Kairos"}
     </button>
     <p role="status" className="text-xs text-(--text-secondary)">{analysisStatus}</p>
    </section>
    <section className="workspace-card p-4" aria-label="Histórico de emissões">
     <h3 className="font-semibold">Histórico de emissões</h3>
     <p className="mt-1 text-xs text-(--text-secondary)">Cada emissão preserva os dados daquele momento. Histórico não é recalculado ao abrir.</p>
     <select aria-label="Consultar emissão" className="mt-2 w-full rounded border border-(--border) p-2 text-sm"
      value={historyId} onChange={e=>void openHistory(e.target.value)}>
      <option value="">Selecione uma emissão anterior</option>
      {history.map(h=><option value={h.id} key={h.id}>{new Date(h.created_at).toLocaleString("pt-BR")} · {h.audience==="client"?"Cliente":"Interno"} · {h.generated_by_email||"Usuário"}</option>)}
     </select>
     {historyData&&<div className="mt-3 rounded-lg bg-(--bg-muted) p-3 text-sm">
      <p><b>Projeto:</b> {historyData.project.name} · <b>Emitido:</b> {new Date(historyData.generated_at).toLocaleString("pt-BR")}</p>
      <p><b>Kanban:</b> {historyData.kanban.done} concluídas de {historyData.kanban.total} atividades</p>
      {historyAudience==="internal"&&<p><b>Sprints:</b> {historyData.scrum.sprints.length} · <b>US:</b> {historyData.scrum.stories_total} · <b>Tasks concluídas:</b> {historyData.scrum.tasks_done}/{historyData.scrum.tasks_total}</p>}
      <button type="button" onClick={()=>void exportHistory("html")} className="workspace-button-secondary mt-3 rounded-lg px-3 py-2 text-sm">Baixar HTML arquivado</button>
      {" "}
      <button type="button" disabled={pdfBusy} onClick={()=>void exportHistory("pdf")} className="workspace-button-primary mt-3 rounded-lg px-3 py-2 text-sm disabled:opacity-50">Baixar PDF arquivado</button>
     </div>}
    </section>
   </section>
   <section aria-label="Prévia do Status Report"
    className={(mobileReportPane==="content"?"hidden ":"")+"min-w-0 space-y-3 xl:sticky xl:top-4 xl:block"}>
    <div className="workspace-card flex flex-wrap items-center justify-between gap-2 p-4">
     <div>
      <h2 className="text-base font-semibold">2. Prévia do relatório</h2>
      <p className="mt-1 text-xs text-(--text-secondary)">Exibição do documento {audience==="client"?"Cliente · Executivo":"Equipe · Gerencial"}. Confira antes de emitir.</p>
     </div>
     <span className="rounded-lg border border-(--border) px-3 py-1.5 text-xs text-(--text-secondary)">Prévia, não emitida</span>
    </div>
    <p role="status" className="text-xs text-(--text-secondary)">{busy?"Consolidando dados...":status}</p>
    <div className="min-w-0 rounded-xl border border-(--border) bg-(--bg-muted) p-2 sm:p-3">
     {documentHtml?<iframe key={projectId+"|"+audience+"|"+periodMode+"|"+start+"|"+end}
      title="Prévia do Status Report" srcDoc={documentHtml} sandbox="allow-scripts"
      className="h-[min(950px,75vh)] min-h-[520px] w-full rounded-lg border border-(--border) bg-white xl:h-[calc(100vh-15rem)] xl:min-h-[580px]"/>:
      <div className="flex min-h-[420px] items-center justify-center rounded-lg border border-(--border) bg-(--bg-surface) p-8 text-center text-sm">Nenhuma prévia disponível. Verifique as fontes e os dados autorizados.</div>}
    </div>
    <p className="text-xs text-(--text-secondary)">As exportações HTML e PDF utilizam as informações autorizadas para o público selecionado. O histórico é registrado quando uma emissão é solicitada.</p>
   </section>
  </div>
 </section>
 </main>
}
