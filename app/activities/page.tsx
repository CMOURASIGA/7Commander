"use client";
import {IconActionButton} from "@/components/ui/icon-action-button";

import { AgileWorkspaceNav } from "@/components/scrum/agile-workspace-nav";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getClientAuthEmail, getClientAuthHeaders } from "@/lib/client-auth";
import { PageIntro, SectionLabel, StatusPill, SurfaceCard } from "@/components/ui/workspace-primitives";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useCentralPilotReadOnly } from "@/lib/use-central-pilot-read-only";
import { useKairosPanel } from "@/components/kairos/kairos-context";
import {ActionIcon} from "@/components/ui/action-icon";

type ProjectSummary = {
  id: string;
  name: string;
  status: string;
};

type TaskCard = {
  id: string;
  title: string;
  description: string;
  priority: "baixa" | "media" | "alta" | "critica";
  status: "aberta" | "em_andamento" | "concluida";
  responsible: string | null;
  dueDate: string | null;
  position: number;
  columnId: string;
  columnKey: "todo" | "doing" | "done";
  createdSource?: "user"|"kairos"|"unknown";
  creatorName?: string | null;
  labels: Array<{
    id: string;
    name: string;
    color: string;
  }>;
};

type TaskColumn = {
  id: string;
  key: "todo" | "doing" | "done";
  title: string;
  position: number;
  cards: TaskCard[];
};

type TaskBoard = {
  id: string;
  projectId: string;
  name: string;
  columns: TaskColumn[];
};

type AccessRole = "owner" | "editor" | "viewer" | "none";

type TaskLabel = { id: string; name: string; color: string };
type TaskMember = { id: string; memberEmail: string; role: string };
type TaskChecklistItem = { id: string; content: string; done: boolean };
type TaskChecklist = { id: string; title: string; items: TaskChecklistItem[] };
type TaskComment = { id: string; authorEmail: string; content: string; createdAt: string };
type TaskAttachment = { id: string; fileName: string; fileUrl: string; mimeType: string };
type TaskActivity = { id: string; actionType: string; actionDetail: string; actorEmail: string; createdAt: string };

type TaskDetail = {
  card: TaskCard;
  accessRole: AccessRole;
  dailySelected: boolean;
  labels: TaskLabel[];
  members: TaskMember[];
  checklists: TaskChecklist[];
  comments: TaskComment[];
  attachments: TaskAttachment[];
  activity: TaskActivity[];
};

/** Calendar-day difference avoids local timezone shifts for date-only deadlines. */
function daysToDelivery(value: string): number | null {
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [year, month, day] = date.split("-").map(Number);
  const deadline = Date.UTC(year, month - 1, day);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((deadline - today) / 86400000);
}

export default function ActivitiesPage() {
  const confirm = useConfirm();
  const {readOnly:environmentReadOnly,checking:capabilitiesChecking}=useCentralPilotReadOnly();
  const { openPanel: openKairosPanel } = useKairosPanel();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [board, setBoard] = useState<TaskBoard | null>(null);
  const [accessRole, setAccessRole] = useState<AccessRole>("none");
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDescription, setNewTaskDescription] = useState("");
  const [creatingTask, setCreatingTask] = useState(false);
  const [createDrawerOpen,setCreateDrawerOpen] = useState(false);
  const [boardSearch,setBoardSearch] = useState("");
  const [boardPriority,setBoardPriority] = useState("");
  const [boardResponsible,setBoardResponsible] = useState("");
  const [deletingTaskId,setDeletingTaskId]=useState<string|null>(null);
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const handledDeepLink=useRef(false);
  const [taskDetail, setTaskDetail] = useState<TaskDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cardSaveState,setCardSaveState] = useState<"idle"|"saving"|"saved"|"error">("idle");
  const [cardSaveMessage,setCardSaveMessage] = useState("");
  const [statusChanging,setStatusChanging]=useState(false);
  const [statusChangeError,setStatusChangeError]=useState<string|null>(null);
  const [detailForm, setDetailForm] = useState({
    title: "",
    description: "",
    priority: "media" as "baixa" | "media" | "alta" | "critica",
    dueDate: "",
    responsible: "",
  });
  const [labelName, setLabelName] = useState("");
  const [labelColor, setLabelColor] = useState("#334155");
  const [memberEmail, setMemberEmail] = useState("");
  const [assignees,setAssignees]=useState<Array<{id:string;name:string;email:string}>>([]);
  const [assigneeError,setAssigneeError]=useState<string|null>(null);
  const [checklistTitle, setChecklistTitle] = useState("");
  useEffect(()=>{let live=true;async function loadAssignees(){try{const r=await fetch("/api/team/assignees",{headers:getClientAuthHeaders(),cache:"no-store"});const j=await r.json();if(!r.ok)throw new Error(j.error||"Falha ao buscar usuários");if(live){setAssignees(j.data||[]);setAssigneeError(null)}}catch(e){if(live)setAssigneeError(e instanceof Error?e.message:"Falha ao buscar equipe")}}void loadAssignees();return()=>{live=false}},[]);

  const [commentText, setCommentText] = useState("");
  const [commentPending,setCommentPending]=useState(false);
  const [commentError,setCommentError]=useState<string|null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState("");
  const [attachmentName, setAttachmentName] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [checklistItemInput, setChecklistItemInput] = useState<Record<string, string>>({});

  const canEdit = !environmentReadOnly&&!capabilitiesChecking&&(accessRole === "owner" || accessRole === "editor");
  const canEditDetail = !environmentReadOnly&&!capabilitiesChecking&&(taskDetail?.accessRole === "owner" || taskDetail?.accessRole === "editor");
  const currentUserEmail = getClientAuthEmail()?.toLowerCase() ?? "";
  const reusableLabels = useMemo(() => {
    const catalog = new Map<string, TaskLabel>();
    for (const column of board?.columns ?? []) {
      for (const card of column.cards) {
        for (const label of card.labels) {
          const key = label.name.trim().toLocaleLowerCase("pt-BR");
          if (key && !catalog.has(key)) catalog.set(key, label);
        }
      }
    }
    return [...catalog.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [board]);
  const [reusableLabelName, setReusableLabelName] = useState("");


  const selectedProject = useMemo(
    () => projects.find((project) => project.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );

  async function loadProjects() {
    const response = await fetch("/api/projects", { headers: getClientAuthHeaders() });
    if (!response.ok) {
      setProjects([]);
      setActiveProjectId(null);
      return;
    }

    const payload = await response.json();
    const items = (payload?.data ?? []) as ProjectSummary[];
    setProjects(items);
    const requestedProject=new URLSearchParams(window.location.search).get("projectId");
    setActiveProjectId(requestedProject&&items.some(p=>p.id===requestedProject)?requestedProject:(payload?.meta?.activeProjectId ?? items[0]?.id ?? null));
  }

  async function loadBoard(projectId: string) {
    setLoading(true);
    setStatus(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/tasks`, {
        headers: getClientAuthHeaders(),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao carregar quadro.");
      setBoard((payload?.data ?? null) as TaskBoard | null);
      setAccessRole((payload?.meta?.accessRole ?? "none") as AccessRole);
      if(!handledDeepLink.current){
        const params=new URLSearchParams(window.location.search);
        const targetTask=params.get("taskId");
        if(targetTask&&params.get("projectId")===projectId){
          handledDeepLink.current=true;
          const authorized=(payload?.data as TaskBoard|null)?.columns.some(col=>col.cards.some(card=>card.id===targetTask));
          if(authorized){
            setSelectedTaskId(targetTask);
            void loadTaskDetail(targetTask);
          }else setStatus("A atividade não está disponível neste projeto ou sua conta não possui acesso.");
        }
      }
    } catch (error) {
      setBoard(null);
      setAccessRole("none");
      setStatus(error instanceof Error ? error.message : "Erro ao carregar quadro.");
    } finally {
      setLoading(false);
    }
  }

  async function loadTaskDetail(taskId: string) {
    setDetailLoading(true);
    try {
      const response = await fetch(`/api/tasks/${taskId}/details`, {
        headers: getClientAuthHeaders(),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao carregar detalhes do card.");
      const detail = payload?.data as TaskDetail;
      setTaskDetail(detail);
      setDetailForm({
        title: detail.card.title ?? "",
        description: detail.card.description ?? "",
        priority: detail.card.priority ?? "media",
        dueDate: detail.card.dueDate ? detail.card.dueDate.slice(0, 10) : "",
        responsible: detail.card.responsible ?? "",
      });
    } catch (error) {
      setTaskDetail(null);
      setStatus(error instanceof Error ? error.message : "Erro ao carregar detalhes do card.");
    } finally {
      setDetailLoading(false);
    }
  }

  async function changeDetailCardStatus(columnKey:"todo"|"doing"|"done"){
    if(!selectedTaskId||!activeProjectId||!taskDetail||!canEditDetail||statusChanging)return;
    if(taskDetail.card.columnKey===columnKey)return;
    setStatusChanging(true);setStatusChangeError(null);
    try{
      const response=await fetch("/api/tasks/"+encodeURIComponent(selectedTaskId)+"/status",{
        method:"PATCH",headers:getClientAuthHeaders({"Content-Type":"application/json"}),
        body:JSON.stringify({projectId:activeProjectId,columnKey})
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw Error(result.error||"Não foi possível atualizar o status.");
      if(result.data?.columnKey!==columnKey||!result.data?.status)
        throw Error("O servidor não confirmou a mudança de status.");
      setTaskDetail(prev=>prev?{...prev,card:{...prev.card,columnKey,status:result.data.status}}:prev);
      setCardSaveState("saved");
      setCardSaveMessage("Status atualizado no Kanban. Os demais campos ainda precisam ser salvos separadamente.");
      window.dispatchEvent(new Event("7commander:tasks-changed"));
      void loadBoard(activeProjectId);
    }catch(error){setStatusChangeError(error instanceof Error?error.message:"Falha ao mudar status do card.");}
    finally{setStatusChanging(false);}
  }
  async function saveCard() {
    if(cardSaveState==="saving")return;
    setCardSaveState("saving");setCardSaveMessage("Salvando alterações...");
    try {
      await applyDetailAction({action:"update_core",title:detailForm.title,description:detailForm.description,priority:detailForm.priority,dueDate:detailForm.dueDate||null,responsible:detailForm.responsible||null});
      setCardSaveState("saved");setCardSaveMessage("Alterações salvas com sucesso.");
    }catch(error){setCardSaveState("error");setCardSaveMessage(error instanceof Error?error.message:"Falha ao salvar card.");}
  }
  async function submitComment(){
    if(commentPending||!canEditDetail)return;
    const value=commentText.trim();
    if(!value||value.length>4000){setCommentError("Informe um comentário de 1 a 4.000 caracteres.");return;}
    setCommentPending(true);setCommentError(null);
    try{
      await applyDetailAction({action:"add_comment",content:value});
      setCommentText("");
    }catch(error){
      setCommentError(error instanceof Error?error.message:"Não foi possível registrar o comentário.");
    }finally{setCommentPending(false);}
  }
  async function applyDetailAction(payload: Record<string, unknown>) {
    if (!selectedTaskId) return;
    setStatus(null);
    const response = await fetch(`/api/tasks/${selectedTaskId}/details`, {
      method: "POST",
      headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.error || "Falha ao atualizar card.");

    const detail = body?.data as TaskDetail;
    setTaskDetail(detail);
    setDetailForm({
      title: detail.card.title ?? "",
      description: detail.card.description ?? "",
      priority: detail.card.priority ?? "media",
      dueDate: detail.card.dueDate ? detail.card.dueDate.slice(0, 10) : "",
      responsible: detail.card.responsible ?? "",
    });
    window.dispatchEvent(new Event("7commander:tasks-changed"));
    if (activeProjectId) void loadBoard(activeProjectId);
  }

  useEffect(() => {
    async function bootstrap() {
      await loadProjects();
    }
    void bootstrap();
  }, []);

  useEffect(() => {
    if (!activeProjectId) {
      // An empty organization has no board to fetch. Avoid an endless spinner.
      setBoard(null);
      setAccessRole("none");
      setLoading(false);
      return;
    }
    setSelectedTaskId(null);
    setTaskDetail(null);
    void loadBoard(activeProjectId);
  }, [activeProjectId]);

  async function handleActivateProject(projectId: string) {
    setActiveProjectId(projectId);
    try {
      await fetch("/api/projects/active", {
        method: "PATCH",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ projectId }),
      });
    } catch {
      // no-op
    }
  }

  async function handleCreateTask() {
    if (!activeProjectId || !newTaskTitle.trim() || !canEdit || creatingTask) return;
    setCreatingTask(true);
    setStatus(null);
    try {
      const response = await fetch(`/api/projects/${activeProjectId}/tasks`, {
        method: "POST",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          title: newTaskTitle.trim(),
          description: newTaskDescription.trim(),
          columnKey: "todo",
          priority: "media",
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao criar atividade.");
      setNewTaskTitle("");
      setNewTaskDescription("");
      setCreateDrawerOpen(false);
      setStatus("Atividade criada com sucesso.");
      void loadBoard(activeProjectId);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Erro ao criar atividade.");
    } finally {
      setCreatingTask(false);
    }
  }

  async function deleteTask(taskId:string,title:string){
    if(!canEdit||deletingTaskId)return;
    const authorized=await confirm({
      title:"Excluir atividade?",
      description:'A atividade "'+title+'" será excluída definitivamente. Comentários, checklists, membros e anexos associados também serão removidos. Atividades ligadas a risco oficial ou Sprint são bloqueadas.',
      confirmLabel:"Excluir atividade",tone:"danger"
    });
    if(!authorized)return;
    setDeletingTaskId(taskId);setStatus(null);
    try{
      const response=await fetch("/api/tasks/"+encodeURIComponent(taskId),{method:"DELETE",headers:getClientAuthHeaders()});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||"Falha ao excluir atividade.");
      if(selectedTaskId===taskId)closeTaskDrawer();
      setStatus("Atividade excluída. Auditoria preservada.");window.dispatchEvent(new Event("7commander:tasks-changed"));
      if(activeProjectId)await loadBoard(activeProjectId);
    }catch(e){setStatus(e instanceof Error?e.message:"Falha ao excluir atividade.");}
    finally{setDeletingTaskId(null);}
  }

  async function moveTask(taskId: string, targetColumnId: string, targetPosition: number) {
    if (!canEdit) return;
    try {
      const response = await fetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          columnId: targetColumnId,
          position: targetPosition,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || "Falha ao mover atividade.");
      window.dispatchEvent(new CustomEvent("7commander:tasks-changed", { detail: { taskId, completed: Boolean(payload?.data?.columnKey === "done") || Boolean(payload?.data?.status === "concluida") || board?.columns.some(column => column.id === targetColumnId && column.key === "done") } }));
      if (activeProjectId) void loadBoard(activeProjectId);
      if (selectedTaskId === taskId) void loadTaskDetail(taskId);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Falha ao mover atividade.");
    }
  }

  function handleDragStart(taskId: string) {
    setDraggingTaskId(taskId);
  }

  async function handleDrop(column: TaskColumn) {
    if (!draggingTaskId || !canEdit) return;
    const nextPosition = column.cards.length;
    await moveTask(draggingTaskId, column.id, nextPosition);
    setDraggingTaskId(null);
  }

  function closeTaskDrawer() {
    setSelectedTaskId(null);
    setTaskDetail(null);
  }

  useEffect(() => {
    if (!selectedTaskId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeTaskDrawer();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedTaskId]);

  const filteredCards = (cards: NonNullable<typeof board>["columns"][number]["cards"]) => cards.filter(card => (!boardPriority || card.priority===boardPriority) && (!boardResponsible || (boardResponsible==="unassigned" ? !card.responsible?.trim() : card.responsible===boardResponsible)) && (card.title+" "+(card.description||"")).toLocaleLowerCase().includes(boardSearch.toLocaleLowerCase()));
  return (
    <section className="space-y-3">
      <AgileWorkspaceNav/>
      <PageIntro
        eyebrow="Commander"
        title="Atividades operacionais"
        description="Quadro Kanban por projeto com cards operacionais, responsáveis, checklists, anexos e histórico completo."
        aside={
          <>
            <Link href={activeProjectId?"/projects?projectId="+encodeURIComponent(activeProjectId):"/projects"} className="workspace-button-secondary inline-flex items-center gap-2"><ActionIcon name="arrow-left"/> Voltar ao projeto</Link>
            {canEdit && <button type="button" className="workspace-button-primary" onClick={()=>setCreateDrawerOpen(true)}>+ Nova atividade</button>}
            <button
              type="button"
              onClick={() => activeProjectId && void loadBoard(activeProjectId)}
              className="workspace-button-secondary"
            >
              Atualizar
            </button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Indicadores das atividades do projeto">
        {(()=>{
          const cards=board?.columns.flatMap(column=>column.cards)??[];
          const open=cards.filter(card=>card.columnKey!=="done"&&card.status!=="concluida");
          const late=open.filter(card=>card.dueDate?((daysToDelivery(card.dueDate)??0)<0):false);
          const unassigned=open.filter(card=>!card.responsible?.trim());
          const doing=open.filter(card=>card.columnKey==="doing"||card.status==="em_andamento");
          return [
            {label:"Atividades",value:cards.length,detail:"Cards do projeto selecionado"},
            {label:"Em andamento",value:doing.length,detail:"Execução em curso"},
            {label:"Atrasadas",value:late.length,detail:"Com vencimento anterior a hoje"},
            {label:"Sem responsável",value:unassigned.length,detail:"Cards abertos sem atribuição"},
          ].map(metric=><article key={metric.label} className="workspace-card p-3">
            <p className="text-xs text-(--text-secondary)">{metric.label}</p>
            <p className="mt-2 text-2xl font-semibold">{loading?"...":metric.value}</p>
            <p className="mt-1 text-xs text-(--text-secondary)">{metric.detail}</p>
          </article>);
        })()}
      </div>

      <SurfaceCard>
        <div className="flex flex-wrap items-center gap-3">
          <SectionLabel>Projeto ativo</SectionLabel>
          <select
            value={activeProjectId ?? ""}
            onChange={(event) => void handleActivateProject(event.target.value)}
            aria-label="Projeto ativo" className="workspace-select max-w-xl flex-1"
          >
            <option value="">Selecione um projeto</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name} ({project.status})
              </option>
            ))}
          </select>
          <span className="workspace-pill">
            Acesso: {accessRole}
          </span>
        </div>
      </SurfaceCard>

      <div className="workspace-card flex flex-wrap items-center gap-2 p-3">
        <input aria-label="Buscar atividade" placeholder="Buscar atividade" className="workspace-input min-w-[160px] flex-1" value={boardSearch} onChange={e=>setBoardSearch(e.target.value)}/>
        <select aria-label="Prioridade" className="workspace-select max-w-44" value={boardPriority} onChange={e=>setBoardPriority(e.target.value)}><option value="">Todas as prioridades</option>{["baixa","media","alta","critica"].map(p=><option key={p} value={p}>{({baixa:"Baixa",media:"Média",alta:"Alta",critica:"Crítica"} as Record<string,string>)[p]}</option>)}</select>
        <select aria-label="Responsável" className="workspace-select max-w-56" value={boardResponsible} onChange={e=>setBoardResponsible(e.target.value)}><option value="">Todos os responsáveis</option><option value="unassigned">Sem responsável</option>{Array.from(new Set(board?.columns.flatMap(c=>c.cards.map(t=>t.responsible||"")).filter(Boolean)??[])).map(email=><option key={email} value={email}>{assignees.find(p=>p.email===email)?.name||email}</option>)}</select>
      </div>
      {canEdit && createDrawerOpen ? <div className="fixed inset-0 z-50">
        <button aria-label="Fechar nova atividade" className="absolute inset-0 bg-black/40" onClick={()=>!creatingTask&&setCreateDrawerOpen(false)}/>
        <aside role="dialog" aria-modal="true" aria-label="Nova atividade" className="relative ml-auto h-dvh w-full max-w-lg overflow-y-auto border-l border-(--border) bg-(--bg-surface) p-5 shadow-2xl" onKeyDown={e=>{if(e.key==="Escape"&&!creatingTask)setCreateDrawerOpen(false)}}>
          <div className="flex items-center justify-between border-b border-(--border) pb-4"><h2 className="text-xl">Nova atividade</h2><button type="button" className="workspace-button-secondary" disabled={creatingTask} onClick={()=>setCreateDrawerOpen(false)}>Fechar</button></div>
          <form className="mt-4 space-y-4" onSubmit={e=>{e.preventDefault();void handleCreateTask()}}>
            <label className="block text-sm">Título<input autoFocus required value={newTaskTitle} onChange={e=>setNewTaskTitle(e.target.value)} className="workspace-input mt-1"/></label>
            <label className="block text-sm">Descrição<textarea value={newTaskDescription} onChange={e=>setNewTaskDescription(e.target.value)} className="workspace-textarea mt-1 w-full" rows={4}/></label>
            {status?<p role="status" className="text-sm text-(--text-secondary)">{status}</p>:null}
            <button type="submit" disabled={creatingTask||!newTaskTitle.trim()||!activeProjectId} className="workspace-button-primary">{creatingTask?"Criando...":"Criar atividade"}</button>
          </form>
        </aside></div>:null}

      {status ? (
        <p role="status" className={/falha|erro|exclus[aã]o bloqueada|indispon[ií]vel|n[aã]o foi poss[ií]vel|sem permiss[aã]o|n[aã]o est[aá] dispon[ií]vel/i.test(status)?"rounded-xl border border-(--danger) bg-(--danger-soft) px-3 py-2 text-sm font-semibold text-(--danger)":"workspace-card px-3 py-2 text-sm text-(--text-primary)"}>
          {status}
        </p>
      ) : null}

      {loading ? (
        <article className="workspace-card p-4 text-sm text-(--text-secondary)">
          Carregando quadro...
        </article>
      ) : board ? (
        <div className="grid gap-3 md:grid-cols-3">
          {board.columns.map((column) => (
            <article
              key={column.id}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => void handleDrop(column)}
              className="workspace-card-muted min-h-72 min-w-0 p-3"
            >
              <div className="flex items-center gap-2"><span className={"h-2 w-2 rounded-full "+(column.title.toLowerCase()==="done"?"bg-emerald-500":column.title.toLowerCase()==="doing"?"bg-amber-500":"bg-slate-400")}/><h3 className="text-sm font-medium">{({todo:"A fazer",doing:"Em andamento",done:"Concluído"} as Record<string,string>)[column.title.toLowerCase().replace(/\s/g,"")]||column.title}</h3><span className="ml-auto text-xs tabular-nums text-(--text-secondary)">{filteredCards(column.cards).length}/{column.cards.length}</span></div>
              <div className="mt-3 space-y-2">
                {filteredCards(column.cards).length === 0 ? (
                  <p className="workspace-empty-state px-3 py-4 text-center text-xs">
                    Sem cards
                  </p>
                ) : (
                  filteredCards(column.cards).map((card) => (
                    <div key={card.id} className="workspace-card w-full text-left text-sm">
                      <button
                        type="button"
                        draggable={canEdit}
                        onDragStart={() => handleDragStart(card.id)}
                        onClick={() => {
                          setSelectedTaskId(card.id);
                          void loadTaskDetail(card.id);
                        }}
                        className="w-full cursor-grab px-3 pt-3 text-left"
                      >
                        <p className="font-medium text-(--text-primary)">{card.title}</p>
                        {card.responsible ? (
                          <span
                            className="mt-2 inline-flex max-w-full items-center gap-1 rounded-full border border-(--border) bg-(--bg-surface) px-2 py-0.5 text-[11px] font-medium text-(--text-primary)"
                            title={`Responsável: ${assignees.find((person) => person.email.toLowerCase() === card.responsible?.toLowerCase())?.name || card.responsible}`}
                          >
                            <span aria-hidden="true">👤</span>
                            <span className="truncate">
                              {assignees.find((person) => person.email.toLowerCase() === card.responsible?.toLowerCase())?.name || card.responsible}
                            </span>
                          </span>
                        ) : null}
                        {card.dueDate ? (
                          <span
                            className="mt-2 inline-flex max-w-full items-center gap-1 rounded-full border border-(--border) bg-(--bg-surface) px-2 py-0.5 text-xs text-(--text-secondary)"
                            title="Data final de entrega"
                          >
                            <span aria-hidden="true">📅</span>
                            <span>Entrega: {card.dueDate.slice(0, 10).split("-").reverse().join("/")}</span>
                            {card.status !== "concluida" && daysToDelivery(card.dueDate) !== null && daysToDelivery(card.dueDate)! < 0 ? <strong className="text-(--danger)">• Atrasado</strong> : null}
                            {card.status !== "concluida" && daysToDelivery(card.dueDate) !== null && daysToDelivery(card.dueDate)! >= 0 && daysToDelivery(card.dueDate)! <= 3 ? <strong className="text-(--warning)">• Prazo próximo</strong> : null}
                          </span>
                        ) : null}
                        {card.labels.length ? (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {card.labels.map((label) => (
                              <span
                                key={label.id}
                                className="inline-flex max-w-full items-center rounded-full px-2 py-0.5 text-[13px] font-medium text-white"
                                style={{ backgroundColor: label.color }}
                                title={label.name}
                              >
                                <span className="truncate">{label.name}</span>
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {card.description ? (
                          <p className="mt-1 text-xs text-(--text-secondary)">{card.description}</p>
                        ) : null}
                        <span className={"mt-2 inline-block rounded-full px-2 py-1 text-xs font-medium "+(card.priority==="critica"?"bg-(--danger-soft) text-(--danger)":card.priority==="alta"?"bg-(--warning-soft) text-(--warning)":"bg-(--bg-muted) text-(--text-secondary)")}>{({baixa:"Baixa",media:"Média",alta:"Alta",critica:"Crítica"} as Record<string,string>)[card.priority]||card.priority}</span>
                        
                      </button>
                      <div className="flex flex-wrap items-center justify-end gap-2 px-3 pb-3">
                        <div className="cs-record-actions" role="group" aria-label={"Ações da atividade "+card.title}>
                          <button
                            type="button"
                            onClick={() =>
                              openKairosPanel({
                                projectId: activeProjectId,
                                seedMessage: `Analise riscos e proximos passos para o card "${card.title}".`,
                              })
                            }
                            className="kanban-kairos-chip"
                          >
                            Analisar com Kairos
                          </button>
                          <IconActionButton icon="eye" tone="neutral" label={"Visualizar atividade "+card.title} onClick={()=>{setSelectedTaskId(card.id);void loadTaskDetail(card.id);}}/>
                          {canEdit&&<IconActionButton icon="trash" tone="danger" label={"Excluir atividade "+card.title} disabled={deletingTaskId===card.id} onClick={()=>void deleteTask(card.id,card.title)}/>}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <article className="workspace-empty-state text-sm">
          Selecione um projeto para carregar o quadro.
        </article>
      )}

      {selectedTaskId ? (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            aria-label="Fechar detalhes"
            onClick={closeTaskDrawer}
            className="absolute inset-0 bg-black/25"
          />
          <aside className="relative ml-auto h-dvh w-full max-w-4xl overflow-y-auto border-l border-(--border) bg-(--bg-surface) p-4 shadow-2xl sm:p-6">
            {detailLoading ? (
              <p className="text-sm text-(--text-secondary)">Carregando detalhes...</p>
            ) : taskDetail ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-(--border) pb-4">
                  <h3 className="min-w-0 text-lg font-semibold text-(--text-primary)">Card: {taskDetail.card.title}</h3>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="workspace-pill">
                      {taskDetail.accessRole}
                    </span>
                    {canEditDetail&&<IconActionButton icon="trash" tone="danger" label={"Excluir "+taskDetail.card.title} disabled={deletingTaskId===selectedTaskId} onClick={()=>void deleteTask(taskDetail.card.id,taskDetail.card.title)}/>}
                    <button
                      type="button"
                      onClick={closeTaskDrawer}
                      className="workspace-button-secondary px-3 py-2 text-xs"
                    >
                      Fechar
                    </button>
                  </div>
                </div>

                <section aria-label="Dados principais do card" className="rounded-xl border border-(--border) bg-white p-4 space-y-3">
                  <h4 className="text-sm font-semibold">Dados principais e atribuição</h4>
                  <div className="grid gap-3 lg:grid-cols-2">
                  <input
                    value={detailForm.title}
                    onChange={(event) => setDetailForm((prev) => ({ ...prev, title: event.target.value }))}
                    className="w-full rounded-lg border border-(--border) px-3 py-2 text-sm outline-none focus:border-(--accent)"
                  />
                  <div>
                    <label htmlFor="task-responsible" className="mb-1 block text-xs font-medium">Responsável</label>
                    <select id="task-responsible" value={detailForm.responsible}
                      onChange={(event) => setDetailForm((prev) => ({ ...prev, responsible: event.target.value }))}
                      disabled={Boolean(assigneeError)}
                      className="w-full rounded-lg border border-(--border) px-3 py-2 text-sm outline-none focus:border-(--accent)">
                      <option value="">Sem responsável</option>
                      {detailForm.responsible && !assignees.some(u=>u.email===detailForm.responsible) ? <option value={detailForm.responsible} disabled>Responsável anterior: {detailForm.responsible}</option> : null}
                      {assignees.map(u=><option key={u.id} value={u.email}>{u.name} — {u.email}</option>)}
                    </select>
                    {assigneeError?<p role="alert" className="mt-1 text-xs text-red-600">{assigneeError}</p>:null}
                  </div>
                  <select
                    value={detailForm.priority}
                    onChange={(event) =>
                      setDetailForm((prev) => ({
                        ...prev,
                        priority: event.target.value as "baixa" | "media" | "alta" | "critica",
                      }))
                    }
                    className="w-full rounded-lg border border-(--border) bg-white px-3 py-2 text-sm outline-none focus:border-(--accent)"
                  >
                    <option value="baixa">baixa</option>
                    <option value="media">media</option>
                    <option value="alta">alta</option>
                    <option value="critica">critica</option>
                  </select>
                  <div>
                    <label htmlFor="task-detail-status" className="mb-1 block text-xs font-medium">Status do card</label>
                    <select id="task-detail-status" aria-label="Status do card"
                      value={taskDetail.card.columnKey}
                      disabled={!canEditDetail||statusChanging}
                      onChange={event=>void changeDetailCardStatus(event.target.value as "todo"|"doing"|"done")}
                      className="w-full rounded-lg border border-(--border) bg-white px-3 py-2 text-sm outline-none focus:border-(--accent)">
                      <option value="todo">TO DO · A fazer</option>
                      <option value="doing">DOING · Em andamento</option>
                      <option value="done">DONE · Concluída</option>
                    </select>
                    <p className="mt-1 text-xs text-(--text-secondary)">{statusChanging?"Atualizando status...":"A mudança de status é salva imediatamente e registrada no histórico."}</p>
                    {statusChangeError?<p role="alert" className="mt-1 text-xs font-semibold text-(--danger)">{statusChangeError}</p>:null}
                  </div>
                  <input
                    type="date"
                    value={detailForm.dueDate}
                    onChange={(event) => setDetailForm((prev) => ({ ...prev, dueDate: event.target.value }))}
                    className="w-full rounded-lg border border-(--border) px-3 py-2 text-sm outline-none focus:border-(--accent)"
                  />
                </div>
                <textarea
                  value={detailForm.description}
                  onChange={(event) => setDetailForm((prev) => ({ ...prev, description: event.target.value }))}
                  placeholder="Descricao detalhada"
                  className="min-h-24 w-full rounded-lg border border-(--border) px-3 py-2 text-sm outline-none focus:border-(--accent)"
                />
                {canEditDetail ? (
                  <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-(--border) bg-(--bg-muted) px-3 py-2 text-sm text-(--text-primary)">
                    <input
                      type="checkbox"
                      checked={taskDetail.dailySelected}
                      onChange={(event) => void applyDetailAction({ action: "set_daily_selection", selected: event.target.checked })}
                    />
                    Incluir na Daily
                  </label>
                ) : null}
                {canEditDetail ? (
                  <button
                    type="button"
                    onClick={() => void saveCard()}
                    disabled={cardSaveState==="saving"}
                    className="rounded-lg bg-(--accent) px-4 py-2 text-sm font-medium text-white"
                  >
                    {cardSaveState==="saving"?"Salvando...":"Salvar alterações"}
                  </button>
                ) : null}

                <p role="status" aria-live="polite" className={cardSaveState==="error"?"rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800":cardSaveState==="saved"?"rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800":"text-sm text-(--text-secondary)"}>{cardSaveMessage}</p>

                </section>
                <div className="grid gap-4 xl:grid-cols-2">
                  <div className="min-w-0 space-y-3 rounded-xl border border-(--border) bg-(--bg-muted) p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">Etiquetas</p>
                    <div className="flex flex-wrap gap-2">
                      {taskDetail.labels.map((label) => (
                        <span
                          key={label.id}
                          className="inline-flex items-center gap-2 rounded-full px-2 py-1 text-xs text-white"
                          style={{ backgroundColor: label.color }}
                        >
                          {label.name}
                          {canEditDetail ? (
                            <IconActionButton icon="x" tone="danger" label={"Remover etiqueta "+label.name} onClick={()=>void applyDetailAction({action:"remove_label",labelId:label.id})}/>
                          ) : null}
                        </span>
                      ))}
                    </div>
                    {canEditDetail && reusableLabels.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor="existing-task-label" className="text-xs text-(--text-secondary)">Reaproveitar etiqueta:</label>
                        <select
                          id="existing-task-label"
                          value={reusableLabelName}
                          onChange={(event) => setReusableLabelName(event.target.value)}
                          className="min-w-0 flex-1 rounded-lg border border-(--border) bg-(--bg-surface) px-2 py-2 text-xs"
                        >
                          <option value="">Selecione uma etiqueta existente</option>
                          {reusableLabels.filter(label => !taskDetail.labels.some(current => current.name.toLocaleLowerCase("pt-BR") === label.name.toLocaleLowerCase("pt-BR"))).map(label => (
                            <option key={label.name.toLocaleLowerCase("pt-BR")} value={label.name}>{label.name}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!reusableLabelName}
                          onClick={() => {
                            const selected = reusableLabels.find(label => label.name === reusableLabelName);
                            if (!selected) return;
                            void applyDetailAction({ action: "add_label", name: selected.name, color: selected.color }).then(() => setReusableLabelName(""));
                          }}
                          className="rounded-lg border border-(--border) px-3 py-2 text-xs disabled:opacity-50"
                        >Aplicar</button>
                      </div>
                    ) : null}
                    {canEditDetail ? (
                      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_72px_auto]">
                        <input
                          value={labelName}
                          onChange={(event) => setLabelName(event.target.value)}
                          placeholder="Nome da etiqueta"
                          className="rounded-lg border border-(--border) px-3 py-2 text-xs"
                        />
                        <input
                          type="color"
                          value={labelColor}
                          onChange={(event) => setLabelColor(event.target.value)}
                          className="h-9 w-full rounded-lg border border-(--border)"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void applyDetailAction({
                              action: "add_label",
                              name: labelName,
                              color: labelColor,
                            }).then(() => setLabelName(""))
                          }
                          className="rounded-lg bg-(--accent) px-3 py-2 text-xs font-medium text-white"
                        >
                          Adicionar
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <div className="min-w-0 space-y-3 rounded-xl border border-(--border) bg-(--bg-muted) p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">Membros</p>
                    {taskDetail.members.map((member) => (
                      <div key={member.id} className="flex min-w-0 items-center justify-between gap-2 rounded border border-(--border) bg-white px-2 py-1 text-xs">
                        <span className="min-w-0 truncate">{member.memberEmail}</span>
                        {canEditDetail ? (
                          <IconActionButton icon="user-minus" tone="danger" label={"Remover membro "+member.memberEmail} onClick={()=>void applyDetailAction({action:"remove_member",memberId:member.id})}/>
                        ) : null}
                      </div>
                    ))}
                    {canEditDetail ? (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          value={memberEmail}
                          onChange={(event) => setMemberEmail(event.target.value)}
                          placeholder="membro@empresa.com"
                          className="min-w-0 flex-1 rounded-lg border border-(--border) px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void applyDetailAction({ action: "add_member", memberEmail }).then(() => setMemberEmail(""))
                          }
                          className="rounded-lg bg-(--accent) px-3 py-2 text-xs font-medium text-white"
                        >
                          Adicionar
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-(--border) bg-(--bg-muted) p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">Checklist</p>
                  {taskDetail.checklists.map((checklist) => (
                    <div key={checklist.id} className="rounded border border-(--border) bg-white p-2">
                      <p className="text-xs font-medium text-(--text-primary)">{checklist.title}</p>
                      <div className="mt-2 space-y-1">
                        {checklist.items.map((item) => (
                          <label key={item.id} className="flex items-center gap-2 text-xs text-(--text-primary)">
                            <input
                              type="checkbox"
                              checked={item.done}
                              disabled={!canEditDetail}
                              onChange={(event) =>
                                void applyDetailAction({
                                  action: "toggle_checklist_item",
                                  itemId: item.id,
                                  done: event.target.checked,
                                })
                              }
                            />
                            <span>{item.content}</span>
                          </label>
                        ))}
                      </div>
                      {canEditDetail ? (
                        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                          <input
                            value={checklistItemInput[checklist.id] ?? ""}
                            onChange={(event) =>
                              setChecklistItemInput((prev) => ({ ...prev, [checklist.id]: event.target.value }))
                            }
                            placeholder="Novo item"
                            className="min-w-0 flex-1 rounded-lg border border-(--border) px-2 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void applyDetailAction({
                                action: "add_checklist_item",
                                checklistId: checklist.id,
                                content: checklistItemInput[checklist.id] ?? "",
                              }).then(() =>
                                setChecklistItemInput((prev) => ({ ...prev, [checklist.id]: "" })),
                              )
                            }
                            className="rounded bg-(--accent) px-2 py-1 text-xs text-white"
                          >
                            +
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                  {canEditDetail ? (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        value={checklistTitle}
                        onChange={(event) => setChecklistTitle(event.target.value)}
                        placeholder="Titulo da checklist"
                        className="min-w-0 flex-1 rounded-lg border border-(--border) px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void applyDetailAction({ action: "add_checklist", title: checklistTitle }).then(() =>
                            setChecklistTitle(""),
                          )
                        }
                        className="rounded-lg bg-(--accent) px-3 py-2 text-xs font-medium text-white"
                      >
                        Criar
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="grid gap-4 xl:grid-cols-2">
                  <div className="min-w-0 space-y-3 rounded-xl border border-(--border) bg-(--bg-muted) p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">Comentarios</p>
                    {taskDetail.comments.map((comment) => (
                      <div key={comment.id} className="min-w-0 rounded border border-(--border) bg-white px-3 py-3 text-xs">
                        <p className="font-medium text-(--text-primary)">{comment.authorEmail}</p>
                        {editingCommentId === comment.id ? (
                          <>
                            <textarea value={editingCommentText} onChange={(event) => setEditingCommentText(event.target.value)} className="mt-2 min-h-16 w-full rounded border border-(--border) px-2 py-1 text-xs" />
                            <div className="mt-2 flex gap-2">
                              <button type="button" onClick={() => void applyDetailAction({ action: "update_comment", commentId: comment.id, content: editingCommentText }).then(() => { setEditingCommentId(null); setEditingCommentText(""); })} className="rounded bg-(--accent) px-2 py-1 text-xs font-medium text-white">Salvar</button>
                              <button type="button" onClick={() => { setEditingCommentId(null); setEditingCommentText(""); }} className="rounded border border-(--border) px-2 py-1 text-xs">Cancelar</button>
                            </div>
                          </>
                        ) : (
                          <>
                            <p className="mt-1 text-(--text-primary)">{comment.content}</p>
                            {canEditDetail && currentUserEmail === comment.authorEmail.toLowerCase() ? (
                              <div className="mt-2 flex gap-2">
                                <IconActionButton icon="pencil" tone="edit" label={"Editar comentário de "+comment.authorEmail} onClick={()=>{setEditingCommentId(comment.id);setEditingCommentText(comment.content);}}/>
                                <IconActionButton icon="trash" tone="danger" label={"Excluir comentário de "+comment.authorEmail} onClick={() =>
                                    void (async () => {
                                      const confirmed = await confirm({
                                        title: "Excluir comentario?",
                                        description: "Essa acao nao pode ser desfeita.",
                                        confirmLabel: "Excluir",
                                        tone: "danger",
                                      });
                                      if (confirmed) await applyDetailAction({ action: "delete_comment", commentId: comment.id });
                                    })()
                                  }/>
                              </div>
                            ) : null}
                          </>
                        )}
                      </div>
                    ))}
                    {canEditDetail ? (
                      <>
                        <textarea
                          value={commentText}
                          onChange={(event) => setCommentText(event.target.value)}
                          placeholder="Novo comentario"
                          className="min-h-16 w-full rounded-lg border border-(--border) px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={()=>void submitComment()}
                          disabled={commentPending||!commentText.trim()}
                          className="workspace-button-primary px-3 py-2 text-xs"
                        >
                          {commentPending?"Registrando...":"Comentar"}
                        </button>
                        {commentError?<p role="alert" className="text-xs font-semibold text-(--danger)">{commentError}</p>:null}
                      </>
                    ) : null}
                  </div>

                  <div className="min-w-0 space-y-3 rounded-xl border border-(--border) bg-(--bg-muted) p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">Anexos</p>
                    {taskDetail.attachments.map((attachment) => (
                      <a
                        key={attachment.id}
                        href={attachment.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="block rounded border border-(--border) bg-white px-2 py-2 text-xs text-(--text-primary)"
                      >
                        {attachment.fileName}
                      </a>
                    ))}
                    {canEditDetail ? (
                      <>
                        <input
                          value={attachmentName}
                          onChange={(event) => setAttachmentName(event.target.value)}
                          placeholder="Nome do anexo"
                          className="w-full rounded-lg border border-(--border) px-3 py-2 text-xs"
                        />
                        <input
                          value={attachmentUrl}
                          onChange={(event) => setAttachmentUrl(event.target.value)}
                          placeholder="URL do anexo"
                          className="w-full rounded-lg border border-(--border) px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void applyDetailAction({
                              action: "add_attachment",
                              fileName: attachmentName,
                              fileUrl: attachmentUrl,
                            }).then(() => {
                              setAttachmentName("");
                              setAttachmentUrl("");
                            })
                          }
                          className="rounded-lg bg-(--accent) px-3 py-2 text-xs font-medium text-white"
                        >
                          Registrar anexo
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-(--border) bg-(--bg-muted) p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">Historico de atividade</p>
                  {taskDetail.activity.map((entry) => (
                    <p key={entry.id} className="rounded border border-(--border) bg-white px-2 py-1 text-xs text-(--text-primary)">
                      {new Date(entry.createdAt).toLocaleString("pt-BR")} | {entry.actorEmail} | {entry.actionDetail}
                    </p>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-(--text-secondary)">Selecione um card para ver detalhes.</p>
            )}
          </aside>
        </div>
      ) : null}
    </section>
  );
}
