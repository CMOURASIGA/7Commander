import type {ClientReportFact} from "@/lib/scrum/report-data";
import {executiveRiskTitle} from "@/lib/reports/risk-editorial";
import {getSupabaseServerClient} from "@/lib/supabase/server";
import {listTaskBoard} from "@/services/task-board-service";
import {loadReportData} from "@/lib/scrum/report-data";
import {listDecisions} from "@/services/decision-service";

type DB=NonNullable<ReturnType<typeof getSupabaseServerClient>>;
type Candidate=ClientReportFact;
const text=(value:unknown,max=180)=>String(value||"").trim().slice(0,max);
const status=(state:unknown):ClientReportFact["classification"]=>
 ["closed","done","concluida","resolved","concluido","completed"].includes(String(state).toLowerCase())?"confirmed":
 ["active","doing","em_andamento","in_progress"].includes(String(state).toLowerCase())?"in_progress":"hypothesis";
export async function getClientReportCandidates(db:DB,org:string,projectId:string,actor:{userId:string;userEmail:string|null}):Promise<Candidate[]>{
 const [project,risks,decisions,approvedFacts,board,report]=await Promise.all([
  db.from("projects").select("id,nome,objetivo").eq("id",projectId).eq("organization_id",org).maybeSingle(),
  db.from("risks").select("id,titulo,status").eq("project_id",projectId).eq("organization_id",org).limit(200),
  listDecisions(actor.userId,projectId),
  db.from("project_report_public_facts").select("id,kind,title,description,classification,due_date,source_reference").eq("project_id",projectId).eq("organization_id",org).eq("approved_for_client",true).limit(200),
  listTaskBoard({projectId,userId:actor.userId,userEmail:actor.userEmail}),
  loadReportData(db,org,projectId,"internal"),
 ]);
 if([project,risks,approvedFacts].some(x=>x.error)||!board)throw Error("Fontes de conteúdo do Cliente indisponíveis.");
 const candidates:Candidate[]=[];
 const add=(id:string,kind:ClientReportFact["kind"],title:string,classification:ClientReportFact["classification"],description="",source_reference?:string,due_date:string|null=null)=>{
  if(!title.trim())return;
  candidates.push({id,kind,title:text(title),description:text(description,kind==="objective"?3000:350),classification,due_date,source_reference:source_reference||id});
 };
 // Only public-oriented summaries. Never copy internal descriptions, notes, comments,
 // responsible names, impediments, risk mitigations or meeting transcripts.
 if(project.data?.objetivo)add("project:"+projectId,"objective",text(project.data.objetivo,180),"in_progress",text(project.data.objetivo,3000));
 // Entregas pertencem exclusivamente ao Kanban do Projeto (tasks), nunca ao Scrum.
 for(const x of board.columns.flatMap(column=>column.cards)){const task=report.kanban.items?.find(t=>t.id===x.id);add("task:"+x.id,"deliverable",x.title,status(x.columnKey),"Atividade do Kanban do Projeto · "+(({todo:"A fazer",doing:"Em andamento",done:"Concluída"} as Record<string,string>)[x.columnKey]||"Situação não classificada"),undefined,task?.dueDate||null);}
 // Project milestones remain available even without Scrum. Only actual registered dates.
 if(report.project.plannedStartDate)add("project-start:"+projectId,"milestone","Início previsto do projeto","hypothesis","Planejamento · "+report.project.plannedStartDate,undefined,report.project.plannedStartDate);
 const goLive=report.project.goLiveActual||report.project.goLiveRevised||report.project.goLivePlanned;
 if(goLive)add("project-go-live:"+projectId,"milestone",report.project.goLiveActual?"Implantação realizada":"Implantação prevista",report.project.goLiveActual?"confirmed":"hypothesis","Marco do projeto · "+goLive,undefined,goLive);
 // US são detalhes automáticos do marco escolhido, não entregas do Kanban.
 for(const sprint of report.scrum.sprints){
  const state=String(sprint.status).toLowerCase();
  const total=sprint.fullStories??sprint.stories,done=sprint.fullClosed??sprint.closed;
  const complete=["closed","completed","done"].includes(state)||(total>0&&done===total);
  const reference=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(report.generated_at));
  const overdue=!!sprint.end_date&&sprint.end_date.slice(0,10)<reference;
  const cancelled=["cancelled","canceled","cancelada"].includes(state);
  const running=["active","in_progress","doing","em_andamento"].includes(state)||sprint.active>0||sprint.resolved>0||done>0;
  const label=cancelled?"Cancelada":complete?(done<total?"Encerrada com pendências":sprint.fullCompletedLate?"Concluída com atraso":"Concluída"):overdue?"Prazo vencido":running?"Em execução":"Planejada";
  add("sprint:"+sprint.id,"milestone",sprint.name,cancelled?"hypothesis":complete?"confirmed":running?"in_progress":"hypothesis","Sprint · "+label+" · "+text(sprint.start_date,10)+" a "+text(sprint.end_date,10));

  for(const story of report.internal?.stories||[]){
   if(story.sprint_id!==sprint.id)continue;
   const stage=String(story.workflow_stage||"new").toLowerCase();
   const stageLabel=({new:"Nova",ready:"Pronta",active:"Em execução",resolved:"Aguardando validação",closed:"Concluída"} as Record<string,string>)[stage]||text(stage);
   const stageClassification=stage==="closed"?"confirmed":stage==="active"||stage==="resolved"?"in_progress":"hypothesis";
   add("story:"+story.id,"milestone","US: "+story.title,stageClassification,"Status da US: "+stageLabel,"sprint:"+sprint.id);
  }
 }
 for(const x of risks.data||[]){const risk=report.riskAssessments?.find(r=>r.id===x.id);const state=String(x.status||"").toLowerCase();const label=({aberto:"Aberto",em_mitigacao:"Em tratamento",mitigado:"Mitigado",encerrado:"Encerrado",fechado:"Encerrado",aceito:"Aceito",closed:"Encerrado"} as Record<string,string>)[state]||"A confirmar";add("risk:"+x.id,"risk",executiveRiskTitle(x.titulo),["mitigado","encerrado","fechado","closed"].includes(state)?"confirmed":state==="em_mitigacao"?"in_progress":"hypothesis","Situação: "+label+(risk&&risk.severity!=="Não avaliado"?" · Criticidade: "+risk.severity:""));}
 for(const x of decisions)add("decision:"+x.id,"next_step",x.title,status(x.status),"Decisão registrada · "+text(x.status));
 // Somente objetivos, benefícios e riscos editoriais complementam as fontes oficiais.\n // Entregas, Sprints e decisões são sempre lidas de seus próprios cadastros.
 for(const x of approvedFacts.data||[]){
  if(!["objective","benefit","risk"].includes(x.kind))continue;
  const classification=String(x.classification);
  candidates.push({
   id:"fact:"+x.id,kind:x.kind as ClientReportFact["kind"],title:text(x.title),
   description:text(x.description,3000),
   classification:(["confirmed","in_progress","hypothesis","ai_recommendation"].includes(classification)?classification:"hypothesis") as ClientReportFact["classification"],
   due_date:x.due_date||null,source_reference:x.source_reference||null
  });
 }
 // A versão editorial substitui a síntese automática da mesma origem, evitando duplicidade.
 const editorialSources=new Set((approvedFacts.data||[]).filter(x=>["objective","benefit","risk"].includes(x.kind)).map(x=>x.source_reference).filter(Boolean));
 return candidates.filter(item=>item.id.startsWith("fact:")||!editorialSources.has(item.source_reference));
}
