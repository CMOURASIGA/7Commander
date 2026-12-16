"use client";
import {IconActionButton} from "@/components/ui/icon-action-button";

import {measuredFetch} from "@/lib/client-performance";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Decision, DecisionStatus } from "@/types/decision";
import { getClientAuthHeaders } from "@/lib/client-auth";
import { useCentralPilotReadOnly } from "@/lib/use-central-pilot-read-only";
import { MarkdownContent } from "@/components/ui/markdown-content";
import { normalizeDecisionText } from "@/lib/decision-excerpt";
import { PageIntro, SectionLabel, StatusPill } from "@/components/ui/workspace-primitives";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {ActionIcon} from "@/components/ui/action-icon";
import {ProjectStakeholdersEditor} from "@/components/projects/project-stakeholders-editor";
import {ProjectOverview,riskSeverity} from "@/components/projects/project-overview";
import {prepareDocuments,type BatchItem} from "@/lib/document-ingest-batch";
import {uploadError} from "@/lib/document-ingest-policy";

const STATUS_LABELS: Record<DecisionStatus, string> = {
  aberta: "Aberta",
  em_andamento: "Em andamento",
  concluida: "Concluida",
  cancelada: "Cancelada",
};

const STATUS_OPTIONS: DecisionStatus[] = ["aberta", "em_andamento", "concluida", "cancelada"];

type ProjectSummary = {
  id: string;
  clientId: string | null;
  clientName: string | null;
  name: string;
  status: string;
  description: string;
  objective: string;
  plannedStartDate?:string|null;
  goLivePlanned?:string|null;
  goLiveRevised?:string|null;
  goLiveActual?:string|null;
  context: string;
  stakeholders: string;
  maturity: string;
  tags: string[];
  isActive: boolean;
};

type ClientSummary = {
  id: string;
  name: string;
  status: "ativo" | "inativo";
};

type ProjectMember = {
  id: string;
  memberEmail: string;
  role: "owner" | "editor" | "viewer";
  status: "invited" | "active" | "revoked";
};

type KnowledgeItem = {
  id: string;
  title: string;
  category: string;
  source: string;
  content: string;
  createdAt: string;
};

type DecisionHistoryItem = {
  id: string;
  previousStatus: DecisionStatus | null;
  newStatus: DecisionStatus;
  source: string;
  note: string;
  createdAt: string;
};

type RiskItem = {
  id: string;
  title: string;
  impact: string;
  probability: string;
  mitigation: string;
  owner: string;
  status: "aberto" | "em_mitigacao" | "mitigado" | "encerrado";
  decisionId: string | null;
  taskId: string | null;
  createdAt: string;
};

type RoutineKey = "ingestion" | "risks" | "knowledge" | "members" | "decisions";

function ProjectRoutine({
  title,
  description,
  badge,
  isOpen,
  onToggle,
  children,
}: {
  title: string;
  description: string;
  badge?: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="order-2 overflow-hidden rounded-xl border border-(--border) bg-(--bg-surface)">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-(--bg-muted)"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-(--accent-soft) text-sm font-bold text-(--accent)">
          {isOpen ? "-" : "+"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-(--text-primary)">{title}</span>
          <span className="mt-0.5 block text-xs text-(--text-secondary)">{description}</span>
        </span>
        {badge ? <span className="rounded-full bg-(--bg-muted) px-2 py-1 text-[13px] font-medium text-(--text-secondary)">{badge}</span> : null}
      </button>
      {isOpen ? <div className="border-t border-(--border) bg-(--bg-muted)/50 p-4">{children}</div> : null}
    </section>
  );
}

function KnowledgeContent({ content }: { content: string }) {
  if (content.trim()) {
    return <MarkdownContent content={content} className="mt-2" />;
  }

  const lines = content.split(/\r?\n/);
  return (
    <div className="mt-2 space-y-2 text-xs leading-5 text-(--text-primary)">
      {lines.map((line, index) => {
        const value = line.trim();
        if (!value) return <div key={`space-${index}`} className="h-1" />;
        if (/^#{1,6}\s+/.test(value)) {
          return <p key={index} className="font-semibold text-(--accent-strong)">{value.replace(/^#{1,6}\s+/, "")}</p>;
        }
        if (/^[-*+]\s+/.test(value)) {
          return <p key={index} className="pl-4 before:mr-2 before:content-['•']">{value.replace(/^[-*+]\s+/, "")}</p>;
        }
        if (/^\d+[.)]\s+/.test(value)) {
          return <p key={index} className="pl-4">{value}</p>;
        }
        return <p key={index}>{value}</p>;
      })}
    </div>
  );
}

export default function ProjectsPage() {
  const { readOnly, checking } = useCentralPilotReadOnly();
  const localReadOnly = process.env.NEXT_PUBLIC_COMMANDER_LOCAL_READ_ONLY === "true";
  const documentWriteBlocked = readOnly || checking || localReadOnly;
  const confirm = useConfirm();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [selectedClientIdForCreate, setSelectedClientIdForCreate] = useState<string>("");
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [openRoutine, setOpenRoutine] = useState<RoutineKey | null>(null);
  type ProjectTab = "overview"|"project"|"risks"|"decisions"|"documents"|"members"|"meetings"|"activities";
  const [activeTab,setActiveTab]=useState<ProjectTab>("overview");
  const [documentPreviewId,setDocumentPreviewId]=useState<string|null>(null);
  const [projectPickerOpen,setProjectPickerOpen]=useState(false);
  const [recordQuery,setRecordQuery]=useState("");
  const [recordFilter,setRecordFilter]=useState("");
  const [riskOwnerFilter,setRiskOwnerFilter]=useState("");
  const [editProjectOpen,setEditProjectOpen]=useState(false);
  const [createProjectOpen,setCreateProjectOpen]=useState(false);
  const selectTab=(tab:ProjectTab)=>{
    setRecordQuery("");setRecordFilter("");setRiskOwnerFilter("");
    setActiveTab(tab);
    const routine:Partial<Record<ProjectTab,RoutineKey>>={risks:"risks",decisions:"decisions",documents:"knowledge",members:"members"};
    setOpenRoutine(routine[tab]??null);
    const url=new URL(window.location.href);
    url.searchParams.set("tab",tab);
    window.history.pushState({commanderProjectTab:tab},"",url.toString());
  };
  // Deep links and browser back/forward preserve the selected project tab.
  useEffect(()=>{
    const allowed:ProjectTab[]=["overview","project","risks","decisions","documents","members","meetings","activities"];
    const sync=()=>{
      const requested=new URL(window.location.href).searchParams.get("tab");
      const tab=allowed.find(item=>item===requested)??"overview";
      setActiveTab(tab);
      const routine:Partial<Record<ProjectTab,RoutineKey>>={risks:"risks",decisions:"decisions",documents:"knowledge",members:"members"};
      setOpenRoutine(routine[tab]??null);
    };
    sync();
    window.addEventListener("popstate",sync);
    return()=>window.removeEventListener("popstate",sync);
  },[]);

  const [newProjectName, setNewProjectName] = useState("");
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [loading, setLoading] = useState(true);
  const [creatingDecision, setCreatingDecision] = useState(false);
  const [decisionDrawerOpen,setDecisionDrawerOpen]=useState(false);
  const [riskDrawerOpen,setRiskDrawerOpen]=useState(false);
  const [editingRiskId,setEditingRiskId]=useState<string|null>(null);
  const [editingDecisionId,setEditingDecisionId]=useState<string|null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [creatingProject, setCreatingProject] = useState(false);
  const [deletingProjectId,setDeletingProjectId] = useState<string|null>(null);
  const [manageProjectsOpen,setManageProjectsOpen] = useState(false);
  const [archivingProjectId,setArchivingProjectId] = useState<string|null>(null);
  const [savingProject, setSavingProject] = useState(false);
  const [projectStatus, setProjectStatus] = useState<string | null>(null);
  const [decisionStatusMessage, setDecisionStatusMessage] = useState<string | null>(null);
  const [decisionForm, setDecisionForm] = useState({
    title: "",
    context: "",
    reason: "",
    impact: "",
    status: "aberta" as DecisionStatus,
  });
  const [decisionHistoryById, setDecisionHistoryById] = useState<Record<string, DecisionHistoryItem[]>>({});
  const [historyLoadingId, setHistoryLoadingId] = useState<string | null>(null);
  const [ingestFiles,setIngestFiles]=useState<BatchItem[]>([]);
  const [preparingFiles,setPreparingFiles]=useState(false);
  const [ingestWarnings,setIngestWarnings]=useState<string[]>([]);
  const [ingestProject,setIngestProject]=useState<string|null>(null);
  const [allowEnrichment,setAllowEnrichment]=useState(false);
  const [ingestNotes, setIngestNotes] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [ingestStatus, setIngestStatus] = useState<string | null>(null);
  const [knowledgeItems, setKnowledgeItems] = useState<KnowledgeItem[]>([]);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [deletingKnowledgeId, setDeletingKnowledgeId] = useState<string | null>(null);
  const [risks, setRisks] = useState<RiskItem[]>([]);
  const [risksLoading, setRisksLoading] = useState(false);
  const [riskForm, setRiskForm] = useState({
    title: "",
    impact: "",
    probability: "",
    mitigation: "",
    owner: "",
    status: "aberto" as "aberto" | "em_mitigacao" | "mitigado" | "encerrado",
    decisionId: "",
    taskId: "",
  });
  const [riskStatusMessage, setRiskStatusMessage] = useState<string | null>(null);
  const [savingRisk, setSavingRisk] = useState(false);
  const [updatingRiskId, setUpdatingRiskId] = useState<string | null>(null);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [canManageMembers, setCanManageMembers] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"owner" | "editor" | "viewer">("viewer");
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [projectForm, setProjectForm] = useState({
    name: "",
    description: "",
    objective: "",
    plannedStartDate:"",
    goLivePlanned:"",
    goLiveRevised:"",
    goLiveActual:"",
    context: "",
    stakeholders: "",
    maturity: "",
    tags: "",
    status: "ativo",
    clientId: "",
  });

  const selectedProject = projects.find((item) => item.id === activeProjectId) ?? null;
  const previewDocument=knowledgeItems.find(item=>item.id===documentPreviewId)??null;

  async function loadProjects() {
    try {
      const response = await measuredFetch("/api/projects", {
        headers: getClientAuthHeaders(),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao carregar projetos.");
      const list = (payload?.data ?? []) as ProjectSummary[];
      setProjects(list);
      // Deep link from the management dashboard. Only select an authorized, listed project.
      const requestedId = new URLSearchParams(window.location.search).get("projectId");
      setActiveProjectId(current => {
        if (requestedId && list.some(p => p.id === requestedId)) return requestedId;
        return current && list.some(p => p.id === current) ? current : (payload?.meta?.activeProjectId ?? null);
      });
    } catch(error) {
      setProjectStatus(error instanceof Error ? error.message : "Não foi possível atualizar a lista de projetos.");
    }
  }

  async function loadClients() {
    try {
      const response = await measuredFetch("/api/clients", {
        headers: getClientAuthHeaders(),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao carregar clientes.");
      const list = (payload?.data ?? []) as ClientSummary[];
      setClients(list.filter((item) => item.status === "ativo"));
    } catch {
      setClients([]);
    }
  }

  async function loadDecisions(projectId?: string | null) {
    setLoading(true);
    try {
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
      const response = await measuredFetch(`/api/decisions${query}`, {
        headers: getClientAuthHeaders(),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao carregar decisoes.");
      setDecisions((payload?.data ?? []) as Decision[]);
    } catch {
      setDecisions([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProjects();
    void loadClients();
  }, []);

  async function handleArchiveProject(project: ProjectSummary) {
    if (readOnly || checking) return;
    if (project.status === "arquivado") return;
    const approved = await confirm({title:`Arquivar projeto "${project.name}"?`,
      description:"O histórico permanecerá preservado. O projeto ficará marcado como arquivado.",
      confirmLabel:"Arquivar projeto"});
    if(!approved)return;
    setArchivingProjectId(project.id);
    try {
      const r=await measuredFetch(`/api/projects/${project.id}`,{method:"PATCH",
        headers:getClientAuthHeaders({"Content-Type":"application/json"}),
        body:JSON.stringify({status:"arquivado"})});
      const json=await r.json();
      if(!r.ok)throw new Error(json.error||"Falha ao arquivar.");
      setArchivingProjectId(null);setProjectStatus("Projeto arquivado com histórico preservado.");
      void loadProjects();
    } catch(err) {setProjectStatus(err instanceof Error?err.message:"Erro ao arquivar.");}
    finally{setArchivingProjectId(null);}
  }

  async function handleDeleteProject(project: ProjectSummary) {
    if (readOnly || checking) return;
    const ok=await confirm({title:`Excluir projeto "${project.name}"?`,
      description:"Exclusão irreversível: riscos deste projeto e seu quadro Kanban vazio serão apagados. Se houver tarefas, conversas, decisões ou conhecimento, a exclusão será bloqueada para preservar o histórico.",
      confirmLabel:"Excluir projeto",tone:"danger"});
    if(!ok)return;
    const typed=window.prompt(`Digite o nome exato do projeto para confirmar:\\n${project.name}`);
    if(typed!==project.name){setProjectStatus("Exclusão cancelada: o nome informado não corresponde ao projeto.");return;}
    setDeletingProjectId(project.id);setProjectStatus(null);
    try{
      const response=await measuredFetch(`/api/projects/${project.id}`,{
        method:"DELETE",headers:getClientAuthHeaders({"Content-Type":"application/json"}),
        body:JSON.stringify({confirmName:typed})
      });
      const payload=await response.json();
      if(!response.ok)throw new Error(payload?.error||"Não foi possível excluir o projeto.");
      setProjectStatus(`Projeto "${project.name}" excluído.`);
      await loadProjects();
    }catch(err){setProjectStatus(err instanceof Error?err.message:"Falha ao excluir projeto.");}
    finally{setDeletingProjectId(null);}
  }

  async function handleCreateProject() {
    if (readOnly || checking) return;
    const name = newProjectName.trim();
    if (!name) return;

    setCreatingProject(true);
    try {
      const response = await measuredFetch("/api/projects", {
        method: "POST",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          clientId: selectedClientIdForCreate || null,
          name,
          status: "ativo",
          isActive: true,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao criar projeto.");
      setNewProjectName("");
      setSelectedClientIdForCreate("");setCreateProjectOpen(false);
      setCreatingProject(false);
      void loadProjects();
    } catch {
      // no-op
    } finally {
      setCreatingProject(false);
    }
  }

  async function loadMembers(projectId: string) {
    setMembersLoading(true);
    setInviteStatus(null);
    try {
      const response = await measuredFetch(`/api/projects/${projectId}/members`, {
        headers: getClientAuthHeaders(),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao carregar membros.");
      setMembers((payload?.data ?? []) as ProjectMember[]);
      setCanManageMembers(Boolean(payload?.meta?.canManageMembers));
    } catch {
      setMembers([]);
      setCanManageMembers(false);
    } finally {
      setMembersLoading(false);
    }
  }

  async function loadKnowledge(projectId: string | null) {
    if (!projectId) {
      setKnowledgeItems([]);
      return;
    }

    setKnowledgeLoading(true);
    try {
      const response = await measuredFetch(`/api/knowledge?projectId=${encodeURIComponent(projectId)}`, {
        headers: getClientAuthHeaders(),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao carregar conhecimento do projeto.");
      setKnowledgeItems((payload?.data ?? []) as KnowledgeItem[]);
    } catch {
      setKnowledgeItems([]);
    } finally {
      setKnowledgeLoading(false);
    }
  }

  async function loadRisks(projectId: string | null) {
    if (!projectId) {
      setRisks([]);
      return;
    }
    setRisksLoading(true);
    try {
      const response = await measuredFetch(`/api/projects/${projectId}/risks`, {
        headers: getClientAuthHeaders(),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao carregar riscos do projeto.");
      setRisks((payload?.data ?? []) as RiskItem[]);
    } catch {
      setRisks([]);
    } finally {
      setRisksLoading(false);
    }
  }

  async function handleActivateProject(projectId: string) {
    setEditProjectOpen(false);setRecordQuery("");setRecordFilter("");setRiskOwnerFilter("");
    const previousProjectId=activeProjectId;
    setActiveProjectId(projectId);
    const routines: Partial<Record<ProjectTab, RoutineKey>> = {risks:"risks",decisions:"decisions",documents:"knowledge",members:"members"};
    setOpenRoutine(routines[activeTab] ?? null);
    setProjectStatus(null);
    // Local project selection is UI-only. Persisting the active project would
    // mutate the shared production Supabase and is deliberately not permitted.
    if (localReadOnly) return;
    try {
      const response = await measuredFetch("/api/projects/active", {
        method: "PATCH",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ projectId }),
      });
      if (!response.ok) throw new Error("Não foi possível selecionar o projeto.");
    } catch (error) {
      setActiveProjectId(previousProjectId);
      setProjectStatus(error instanceof Error ? error.message : "Falha ao selecionar o projeto.");
    }
  }

  async function handleInviteMember() {
    if (documentWriteBlocked || !activeProjectId || !inviteEmail.trim() || inviting) return;
    setInviting(true);
    setInviteStatus(null);
    try {
      const response = await measuredFetch(`/api/projects/${activeProjectId}/members`, {
        method: "POST",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          email: inviteEmail.trim().toLowerCase(),
          role: inviteRole,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Falha ao convidar membro.");
      setInviteEmail("");
      setInviteRole("viewer");
      setInviteStatus("Convite enviado.");
      await loadMembers(activeProjectId);
    } catch (error) {
      setInviteStatus(error instanceof Error ? error.message : "Falha ao convidar membro.");
    } finally {
      setInviting(false);
    }
  }

  async function handleRevokeMember(memberId: string) {
    if (documentWriteBlocked || !activeProjectId || !memberId || removingMemberId) return;
    setRemovingMemberId(memberId);
    setInviteStatus(null);
    try {
      const response = await measuredFetch(`/api/projects/${activeProjectId}/members/${memberId}`, {
        method: "DELETE",
        headers: getClientAuthHeaders(),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || "Falha ao revogar membro.");
      await loadMembers(activeProjectId);
    } catch (error) {
      setInviteStatus(error instanceof Error ? error.message : "Falha ao revogar membro.");
    } finally {
      setRemovingMemberId(null);
    }
  }

  async function handleStatusChange(decisionId: string, status: DecisionStatus) {
    setUpdatingId(decisionId);
    try {
      const response = await measuredFetch(`/api/decisions/${decisionId}/status`, {
        method: "PATCH",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          status,
          source: "workspace",
          note: "Status alterado no workspace do projeto.",
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao atualizar status.");

      const updated = payload?.data as Decision;
      setDecisions((prev) => prev.map((item) => (item.id === decisionId ? updated : item)));
    } catch {
      // keep current state if request fails
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleCreateDecision() {
    if (!activeProjectId || !decisionForm.title.trim() || creatingDecision) return;
    setCreatingDecision(true);
    setDecisionStatusMessage(null);
    try {
      const response = await measuredFetch(editingDecisionId?`/api/decisions/${editingDecisionId}`:`/api/projects/${activeProjectId}/decisions`, {
        method: editingDecisionId?"PATCH":"POST",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          title: decisionForm.title.trim(),
          context: decisionForm.context.trim(),
          reason: decisionForm.reason.trim(),
          impact: decisionForm.impact.trim(),
          status: decisionForm.status,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Falha ao criar decisao.");
      setDecisionForm({
        title: "",
        context: "",
        reason: "",
        impact: "",
        status: "aberta",
      });
      setDecisionStatusMessage(editingDecisionId?"Decisão atualizada.":"Decisão criada.");
      setEditingDecisionId(null);
      setDecisionDrawerOpen(false);
      await loadDecisions(activeProjectId);
    } catch (error) {
      setDecisionStatusMessage(error instanceof Error ? error.message : "Falha ao criar decisao.");
    } finally {
      setCreatingDecision(false);
    }
  }

  async function loadDecisionHistory(decisionId: string) {
    setHistoryLoadingId(decisionId);
    try {
      const response = await measuredFetch(`/api/decisions/${decisionId}/history`, {
        headers: getClientAuthHeaders(),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Falha ao carregar historico.");
      setDecisionHistoryById((prev) => ({
        ...prev,
        [decisionId]: (payload?.data ?? []) as DecisionHistoryItem[],
      }));
    } catch {
      setDecisionHistoryById((prev) => ({ ...prev, [decisionId]: [] }));
    } finally {
      setHistoryLoadingId(null);
    }
  }

  async function selectDocuments(files:File[]) {
    if(!activeProjectId||documentWriteBlocked||ingesting||preparingFiles)return;
    setPreparingFiles(true);setIngestFiles([]);setIngestWarnings([]);setIngestStatus(null);setAllowEnrichment(false);setIngestProject(activeProjectId);
    try{const prepared=await prepareDocuments(files);setIngestFiles(prepared.items);setIngestWarnings(prepared.warnings);}
    catch{setIngestStatus("Não foi possível preparar os arquivos.");}
    finally{setPreparingFiles(false);}
  }
  async function handleIngestKnowledge() {
    if(documentWriteBlocked||!activeProjectId||ingestProject!==activeProjectId||ingesting||preparingFiles)return;
    const pending=ingestFiles.map((item,index)=>({item,index})).filter(({item})=>item.status!=="done");
    if(!pending.length)return;
    const projectId=activeProjectId;
    setIngesting(true);setIngestStatus("Iniciando importação...");
    let done=0,failed=0;
    try{
      for(const {item,index} of pending){
        try{
          const formData=new FormData();
          formData.append("file",item.file);formData.append("projectId",projectId);
          formData.append("enrichProject",allowEnrichment&&ingestFiles.length===1?"true":"false");
          if(ingestNotes.trim())formData.append("notes",ingestNotes.trim());
          const response=await measuredFetch("/api/knowledge/ingest",{method:"POST",headers:getClientAuthHeaders(),body:formData});
          const payload=await response.json().catch(()=>null);
          if(!response.ok||!payload?.data)throw Error(uploadError(response.status,payload?.error));
          done++;setIngestFiles(prev=>prev.map((x,i)=>i===index?{...x,status:"done",message:payload.data.warning||"Conteúdo importado."}:x));
        }catch(error){failed++;setIngestFiles(prev=>prev.map((x,i)=>i===index?{...x,status:"failed",message:error instanceof Error?error.message:"Falha na importação."}:x));}
        setIngestStatus((done+failed)+"/"+pending.length+" processados: "+done+" importados, "+failed+" com falha.");
      }
      await loadProjects();await loadKnowledge(projectId);
    }catch{setIngestStatus("Processamento finalizado. Não foi possível atualizar a lista; recarregue a página.");}
    finally{setIngesting(false);}
  }

  async function handleSaveProjectDetails() {
    if (documentWriteBlocked || !activeProjectId || savingProject) return;
    setSavingProject(true);
    setProjectStatus(null);
    try {
      const response = await measuredFetch(`/api/projects/${activeProjectId}`, {
        method: "PATCH",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          clientId: projectForm.clientId || null,
          name: projectForm.name.trim(),
          description: projectForm.description.trim(),
          objective: projectForm.objective.trim(),
          plannedStartDate:projectForm.plannedStartDate||null,
          goLivePlanned:projectForm.goLivePlanned||null,
          goLiveRevised:projectForm.goLiveRevised||null,
          goLiveActual:projectForm.goLiveActual||null,
          context: projectForm.context.trim(),
          stakeholders: projectForm.stakeholders.trim(),
          maturity: projectForm.maturity.trim(),
          tags: projectForm.tags
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
          status: projectForm.status,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Falha ao atualizar projeto.");
      setProjectStatus("Projeto atualizado com sucesso.");setEditProjectOpen(false);
      setSavingProject(false);
      void loadProjects();
    } catch (error) {
      setProjectStatus(error instanceof Error ? error.message : "Falha ao atualizar projeto.");
    } finally {
      setSavingProject(false);
    }
  }

  async function handleDeleteKnowledge(item: KnowledgeItem) {
    if (documentWriteBlocked || !activeProjectId || deletingKnowledgeId) return;
    const confirmed = await confirm({
      title: `Excluir "${item.title}"?`,
      description: "O conhecimento extraído será removido; o fluxo atual não mantém cópia do arquivo original para download.",
      confirmLabel: "Excluir",
      tone: "danger",
    });
    if (!confirmed) return;
    setDeletingKnowledgeId(item.id);
    try {
      const response = await measuredFetch(`/api/knowledge?id=${encodeURIComponent(item.id)}`, { method: "DELETE", headers: getClientAuthHeaders() });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Falha ao excluir documento.");
      await loadKnowledge(activeProjectId);
    } finally {
      setDeletingKnowledgeId(null);
    }
  }

  async function handleCreateRisk() {
    if (!activeProjectId || !riskForm.title.trim() || savingRisk) return;
    setSavingRisk(true);
    setRiskStatusMessage(null);
    try {
      const response = await measuredFetch(editingRiskId?`/api/risks/${editingRiskId}`:`/api/projects/${activeProjectId}/risks`, {
        method: editingRiskId?"PATCH":"POST",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          title: riskForm.title.trim(),
          impact: riskForm.impact.trim(),
          probability: riskForm.probability.trim(),
          mitigation: riskForm.mitigation.trim(),
          owner: riskForm.owner.trim(),
          status: riskForm.status,
          decisionId: riskForm.decisionId.trim() || null,
          taskId: riskForm.taskId.trim() || null,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Falha ao criar risco.");
      setRiskForm({
        title: "",
        impact: "",
        probability: "",
        mitigation: "",
        owner: "",
        status: "aberto",
        decisionId: "",
        taskId: "",
      });
      setRiskStatusMessage(editingRiskId?"Risco atualizado.":"Risco criado.");
      setEditingRiskId(null);
      setRiskDrawerOpen(false);
      await loadRisks(activeProjectId);
    } catch (error) {
      setRiskStatusMessage(error instanceof Error ? error.message : "Falha ao criar risco.");
    } finally {
      setSavingRisk(false);
    }
  }

  async function handleRiskStatusChange(riskId: string, status: RiskItem["status"]) {
    setUpdatingRiskId(riskId);
    setRiskStatusMessage(null);
    try {
      const response = await measuredFetch(`/api/risks/${riskId}`, {
        method: "PATCH",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ status }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Falha ao atualizar risco.");
      setRisks((prev) => prev.map((item) => (item.id === riskId ? (payload?.data as RiskItem) : item)));
    } catch (error) {
      setRiskStatusMessage(error instanceof Error ? error.message : "Falha ao atualizar risco.");
    } finally {
      setUpdatingRiskId(null);
    }
  }

  useEffect(() => {
    if (!selectedProject) return;
    setProjectForm({
      name: selectedProject.name ?? "",
      description: selectedProject.description ?? "",
      objective: selectedProject.objective ?? "",
      plannedStartDate:selectedProject.plannedStartDate||"",
      goLivePlanned:selectedProject.goLivePlanned||"",
      goLiveRevised:selectedProject.goLiveRevised||"",
      goLiveActual:selectedProject.goLiveActual||"",
      context: selectedProject.context ?? "",
      stakeholders: selectedProject.stakeholders ?? "",
      maturity: selectedProject.maturity ?? "",
      tags: (selectedProject.tags ?? []).join(", "),
      status: selectedProject.status ?? "ativo",
      clientId: selectedProject.clientId ?? "",
    });
  }, [selectedProject]);

  useEffect(() => {
    if (!activeProjectId || openRoutine !== "members") {
      setMembers([]);
      setCanManageMembers(false);
      return;
    }
    void loadMembers(activeProjectId);
  }, [activeProjectId, openRoutine]);

  useEffect(() => {
    if (activeProjectId && activeTab === "documents") void loadKnowledge(activeProjectId);
  }, [activeProjectId, activeTab]);

  useEffect(() => {
    if (activeProjectId && (openRoutine === "decisions" || activeTab === "overview")) void loadDecisions(activeProjectId);
  }, [activeProjectId, openRoutine, activeTab]);

  useEffect(() => {
    if (activeProjectId && (openRoutine === "risks" || activeTab === "overview")) void loadRisks(activeProjectId);
  }, [activeProjectId, openRoutine, activeTab]);
  useEffect(() => {
    if (activeProjectId && activeTab === "overview") void loadKnowledge(activeProjectId);
  }, [activeProjectId, activeTab]);

  const matches=(value:string)=>value.toLocaleLowerCase().includes(recordQuery.toLocaleLowerCase());
  const [riskPreview,setRiskPreview]=useState<string|null>(null);
  const [decisionPreview,setDecisionPreview]=useState<string|null>(null);
  const visibleRisks=risks.filter(r=>matches(r.title+" "+r.owner+" "+r.mitigation)&&(!recordFilter||riskSeverity(r)===recordFilter)&&(!riskOwnerFilter||r.owner===riskOwnerFilter));
  const visibleDecisions=decisions.filter(d=>matches(d.title+" "+d.context+" "+d.reason)&&(!recordFilter||d.status===recordFilter));
  const visibleDocuments=knowledgeItems.filter(d=>matches(d.title+" "+d.category+" "+d.source)&&(!recordFilter||d.category===recordFilter));
  return (
    <section className="space-y-3">
      {riskPreview&&activeTab==="risks"&&risks.filter(r=>r.id===riskPreview).map(r=><div key={r.id} className="fixed inset-0 z-50"><button aria-label="Fechar consulta" className="absolute inset-0 bg-black/40" onClick={()=>setRiskPreview(null)}/><aside role="dialog" aria-modal="true" aria-label="Consultar risco" className="relative ml-auto h-dvh w-full max-w-2xl overflow-y-auto bg-(--bg-surface) p-5 shadow-xl"><div className="flex justify-between gap-2"><h2 className="text-lg font-medium">{r.title}</h2><button className="workspace-button-secondary" onClick={()=>setRiskPreview(null)}>Fechar</button></div><p className="mt-3 text-sm">{riskSeverity(r)} · {r.owner||"Sem responsável"} · {r.status}</p><h3 className="mt-4 font-medium">Mitigação</h3><MarkdownContent content={r.mitigation||"Não definida"}/><p className="mt-3 text-xs">{r.decisionId?"Decisão vinculada. ":""}{r.taskId?"Atividade vinculada.":""}</p></aside></div>)}
      {decisionPreview&&activeTab==="decisions"&&decisions.filter(d=>d.id===decisionPreview).map(decision=><div key={decision.id} className="fixed inset-0 z-50"><button aria-label="Fechar consulta" className="absolute inset-0 bg-black/40" onClick={()=>setDecisionPreview(null)}/><aside role="dialog" aria-modal="true" aria-label="Consultar decisão" className="relative ml-auto h-dvh w-full max-w-2xl space-y-4 overflow-y-auto bg-(--bg-surface) p-5 shadow-xl"><div className="flex justify-between gap-2"><h2 className="text-lg font-medium">{decision.title}</h2><button className="workspace-button-secondary" onClick={()=>setDecisionPreview(null)}>Fechar</button></div><p className="text-xs">{STATUS_LABELS[decision.status]} · {new Date(decision.createdAt).toLocaleString("pt-BR")}</p><details open className="mt-2">
                <summary className="cursor-pointer text-sm font-medium text-(--accent)">Ver detalhes da decisão</summary>
                <div className="mt-3 space-y-4 text-sm">
                  <section><h4 className="mb-1 font-semibold">Contexto</h4><MarkdownContent content={decision.context||"Não informado."}/></section>
                  <section><h4 className="mb-1 font-semibold">Motivo e justificativa</h4><MarkdownContent content={normalizeDecisionText(decision.reason||"Não informado.").display}/>{normalizeDecisionText(decision.reason||"").hasEmbeddedReport&&<details className="mt-3 rounded-lg border border-(--border) p-3"><summary className="cursor-pointer text-xs text-(--accent)">Ver relatório de origem integral, preservado para auditoria</summary><MarkdownContent className="mt-3" content={decision.reason}/></details>}</section>
                  <section><h4 className="mb-1 font-semibold">Impacto esperado</h4><MarkdownContent content={decision.impact||"Não informado."}/></section>
                  {(decision.conversationId||decision.artifactId)&&<p className="text-xs text-(--text-secondary)">Origem: {decision.conversationId?"Conversa vinculada":""}{decision.conversationId&&decision.artifactId?" · ":""}{decision.artifactId?"Documento vinculado":""}</p>}
                </div>
              </details>
              <div className="mt-2">
                <IconActionButton icon="history" tone="neutral" label={"Consultar histórico de "+decision.title}
                   disabled={historyLoadingId===decision.id} onClick={()=>void loadDecisionHistory(decision.id)}/>
                {decisionHistoryById[decision.id]?.length ? (
                  <div className="mt-2 space-y-1 rounded-lg border border-(--border) bg-(--bg-muted) p-2 text-[13px] text-(--text-secondary)">
                    {decisionHistoryById[decision.id].map((item) => (
                      <p key={item.id}>
                        {new Date(item.createdAt).toLocaleString("pt-BR")} | {item.previousStatus ?? "inicio"} -&gt; {item.newStatus} | {item.source}
                        {item.note ? ` | ${item.note}` : ""}
                      </p>
                    ))}
                  </div>
                ) : null}
              </div>
            </aside></div>)}
      <PageIntro
        eyebrow="Commander"
        title="Projetos"
        description="Acompanhe escopo, riscos, decisões e entregas dos projetos."
        aside={
          <>
            <Link href="/" className="workspace-button-secondary inline-flex items-center gap-2"><ActionIcon name="arrow-left"/> Voltar ao início</Link>
            <StatusPill tone="accent">{projects.length} projetos</StatusPill>
            
            <button type="button" onClick={() => void loadDecisions(activeProjectId)} className="workspace-button-secondary">
              Atualizar
            </button>
          </>
        }
      />

      {selectedProject ? <section className="workspace-card sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 p-3" aria-label="Contexto do projeto ativo">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-(--text-secondary)">Projeto ativo · {selectedProject.clientName||"Cliente não vinculado"}</p>
          <h2 className="mt-1 text-lg font-semibold text-(--text-primary)">{selectedProject.name}</h2>
          <p className="mt-1 text-xs text-(--text-secondary)">Fase: {selectedProject.maturity||"Não informada"} · Status: {selectedProject.status}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="workspace-button-secondary text-xs" type="button" aria-expanded={projectPickerOpen} onClick={()=>setProjectPickerOpen(!projectPickerOpen)}>Trocar projeto ({projects.length})</button>
          <Link className="workspace-button-primary text-xs" href="/status-report">Status Report Executivo</Link>
        </div>
        {projectPickerOpen ? <div className="w-full rounded-lg border border-(--border) bg-(--bg-surface) p-3">
          <label className="text-xs font-semibold" htmlFor="project-switcher">Selecionar projeto</label>
          <select id="project-switcher" className="workspace-select mt-2 w-full" value={activeProjectId??""} onChange={event=>{setProjectPickerOpen(false);setDocumentPreviewId(null);if(event.target.value)void handleActivateProject(event.target.value);}}>
            {projects.map(project=><option key={project.id} value={project.id}>{project.name} · {project.clientName||"Sem cliente"}</option>)}
          </select>
        </div> : null}
      </section> : null}

      <nav aria-label="Quadros do projeto" className="workspace-card flex gap-1 overflow-x-auto px-2 py-1" role="tablist">
        {([["overview","Visão geral"],["project","Projeto"],["risks",`Riscos ${risks.length}`],["decisions",`Decisões ${decisions.length}`],["documents",`Documentos ${knowledgeItems.length}`],["members",`Equipe ${members.length}`],["meetings","Reuniões"],["activities","Atividades"]] as const).map(([key,label]) => (
          <button key={key} type="button" role="tab" aria-selected={activeTab===key}
            onClick={()=>selectTab(key)} className={activeTab===key?"shrink-0 whitespace-nowrap border-b-2 border-(--accent) px-3 py-2 text-xs font-semibold text-(--accent)":"shrink-0 whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-xs text-(--text-secondary) hover:text-(--accent)"}>{label}</button>
        ))}
      </nav>
      {activeTab==="overview" && selectedProject ? <ProjectOverview key={selectedProject.id}
        project={selectedProject} risks={risks} decisions={decisions} documents={knowledgeItems}
        risksLoading={risksLoading} decisionsLoading={loading} documentsLoading={knowledgeLoading}
        onOpenTab={selectTab} onOpenDocument={setDocumentPreviewId}
      /> : null}
      <article className="flex flex-col gap-3">
        {["risks","documents"].includes(activeTab)&&<div className="workspace-card grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_190px_auto]"><input aria-label="Pesquisar registros" placeholder={activeTab==="risks"?"Pesquisar risco":"Pesquisar documento"} value={recordQuery} onChange={e=>setRecordQuery(e.target.value)} className="workspace-input"/><select aria-label="Filtrar registros" value={recordFilter} onChange={e=>setRecordFilter(e.target.value)} className="workspace-select"><option value="">Todas as categorias</option>{(activeTab==="risks"?["Crítico","Alto","Moderado","Baixo","Não avaliado"]:Array.from(new Set(knowledgeItems.map(d=>d.category)))).map(v=><option key={v}>{v}</option>)}</select>{activeTab==="risks"&&<select aria-label="Responsável" value={riskOwnerFilter} onChange={e=>setRiskOwnerFilter(e.target.value)} className="workspace-select"><option value="">Todos os responsáveis</option>{Array.from(new Set(risks.map(r=>r.owner).filter(Boolean))).map(v=><option key={v}>{v}</option>)}</select>}</div>}
        <div className={activeTab==="project"?"mt-2 flex flex-wrap items-center justify-between gap-3":"hidden"}>
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-semibold text-(--text-primary)">
            Projeto em edição
            <select aria-label="Selecionar projeto" value={activeProjectId ?? ""}
              onChange={e=>{if(e.target.value)void handleActivateProject(e.target.value)}}
              className="workspace-select max-w-xl">
              <option value="">Selecione um projeto</option>
              {projects.map(p=><option key={p.id} value={p.id}>{p.name}{p.clientName ? ` — ${p.clientName}` : ""}</option>)}
            </select>
          </label>
          {!readOnly && !checking ? <button type="button" className="workspace-button-secondary text-xs" onClick={()=>setManageProjectsOpen(x=>!x)}
            aria-expanded={manageProjectsOpen}>{manageProjectsOpen?"Fechar gerenciamento":"Gerenciar projetos"}</button> : null}
          {!documentWriteBlocked&&<button className="workspace-button-primary" onClick={()=>setCreateProjectOpen(v=>!v)}>{createProjectOpen?"Cancelar":"+ Novo projeto"}</button>}
        </div>
        <div className={activeTab==="project"?"contents":"hidden"}>
         {!readOnly && !checking && manageProjectsOpen?<section className="mt-3 rounded-xl border border-(--border) p-4" aria-label="Gerenciamento de projetos">
          <h4 className="text-sm font-semibold">Gerenciamento de projetos</h4>
          <p className="mt-1 text-xs text-(--text-secondary)">Exclusão é definitiva e somente permitida a administradores. Projetos com histórico operacional devem ser arquivados.</p>
          <div className="mt-3 space-y-2">
            {projects.map(project=><div key={project.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border) py-2">
              <span className="text-sm">{project.name}</span>
              {project.status !== "arquivado" ? <IconActionButton icon="archive" tone="neutral" label={"Arquivar "+project.name} disabled={archivingProjectId===project.id} onClick={()=>void handleArchiveProject(project)}/> : <span className="text-xs">Arquivado</span>}
              <IconActionButton icon="trash" tone="danger" label={"Excluir "+project.name} disabled={deletingProjectId===project.id} onClick={()=>void handleDeleteProject(project)}/>
            </div>)}
          </div>
        </section>:null}
        {!readOnly && !checking && createProjectOpen ? <div className="workspace-card grid gap-2 p-3 md:grid-cols-[1fr_240px_auto]">
          <input
            value={newProjectName}
            onChange={(event) => setNewProjectName(event.target.value)}
            placeholder="Novo projeto (ex.: IA para restaurantes)"
            className="workspace-input flex-1"
          />
          <select
            value={selectedClientIdForCreate}
            onChange={(event) => setSelectedClientIdForCreate(event.target.value)}
            className="workspace-select"
          >
            <option value="">Sem cliente vinculado</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleCreateProject()}
            disabled={creatingProject}
            className="workspace-button-primary"
          >
            {creatingProject ? "Criando..." : "Criar projeto"}
          </button>
        </div> : null}



        </div>
         <div className={activeTab==="risks"?"contents":"hidden"}>
         {(!readOnly || localReadOnly)&&activeProjectId&&<div className="mb-3 flex justify-end"><button type="button" disabled={documentWriteBlocked} title={documentWriteBlocked?"Somente leitura":undefined} className="workspace-button-primary inline-flex items-center gap-2 px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50" onClick={()=>{setEditingRiskId(null);setRiskForm({title:"",impact:"",probability:"",mitigation:"",owner:"",status:"aberto",decisionId:"",taskId:""});setRiskDrawerOpen(true);}}><ActionIcon name="plus"/> Criar risco</button></div>}
         <ProjectRoutine title="Riscos do projeto"
          description={readOnly ? "Consulte os riscos do projeto sem alterar registros." : "Registre, acompanhe status e defina a mitigacao dos riscos operacionais."}
          badge={risks.length ? `${risks.length} registros` : undefined}
          isOpen={openRoutine === "risks"}
          onToggle={() => setOpenRoutine((current) => current === "risks" ? null : "risks")}
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">
            Riscos do projeto
          </p>
                    {riskStatusMessage ? <p className="text-xs text-(--text-primary)">{riskStatusMessage}</p> : null}

          <div className="space-y-2">
            {risksLoading ? (
              <p className="text-xs text-(--text-secondary)">Carregando riscos...</p>
            ) : visibleRisks.length === 0 ? (
              <p className="text-xs text-(--text-secondary)">Nenhum risco registrado para este projeto.</p>
            ) : (
              <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="border-b border-(--border) text-xs text-(--text-secondary)"><tr>{["Risco","Criticidade","Responsável","Impacto / probabilidade","Situação e ações"].map(h=><th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-(--border)">{visibleRisks.map(risk=><tr key={risk.id}><td className="p-2"><button className="text-left font-medium hover:underline" onClick={()=>setRiskPreview(risk.id)}>{risk.title}</button></td><td className="p-2"><span className={"rounded-full px-2 py-1 text-xs "+(riskSeverity(risk)==="Crítico"?"bg-(--danger-soft) text-(--danger)":riskSeverity(risk)==="Alto"?"bg-(--warning-soft) text-(--warning)":"bg-(--bg-muted)")}>{riskSeverity(risk)}</span></td><td className="p-2">{risk.owner||"Sem responsável"}</td><td className="p-2 text-xs">{risk.impact||"–"} / {risk.probability||"–"}</td><td className="p-2"><div className="cs-record-actions" role="group" aria-label={"Ações do risco "+risk.title}>
                      {(!readOnly || localReadOnly)&&<IconActionButton icon="pencil" tone="edit" label={"Editar risco "+risk.title} disabled={documentWriteBlocked} onClick={()=>{setEditingRiskId(risk.id);setRiskForm({title:risk.title,impact:risk.impact,probability:risk.probability,mitigation:risk.mitigation,owner:risk.owner,status:risk.status,decisionId:risk.decisionId||"",taskId:risk.taskId||""});setRiskDrawerOpen(true);}}/>}
                      <label className="sr-only" htmlFor={"risk-status-"+risk.id}>Status do risco {risk.title}</label>
                      <select id={"risk-status-"+risk.id} aria-label={"Alterar status do risco "+risk.title}
                        value={risk.status}
                        onChange={(event) => void handleRiskStatusChange(risk.id, event.target.value as RiskItem["status"])}
                        disabled={documentWriteBlocked || updatingRiskId === risk.id}
                        className="workspace-select cs-record-status"
                      >
                        <option value="aberto">Aberto</option>
                        <option value="em_mitigacao">Em mitigação</option>
                        <option value="mitigado">Mitigado</option>
                        <option value="encerrado">Encerrado</option>
                      </select>
                    </div></td></tr>)}</tbody></table></div>
            )}
          </div>
        </ProjectRoutine>
        {riskDrawerOpen&&!readOnly&&<div className="fixed inset-0 z-50">
          <button type="button" aria-label="Fechar cadastro de risco" onClick={()=>setRiskDrawerOpen(false)} className="absolute inset-0 bg-black/35"/>
          <aside role="dialog" aria-modal="true" aria-label="Criar risco" className="relative ml-auto h-dvh w-full max-w-2xl space-y-3 overflow-y-auto border-l border-(--border) bg-(--bg-surface) p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-(--border) pb-3">
              <h2 className="text-lg font-semibold">{editingRiskId?"Editar risco":"Criar risco do projeto"}</h2>
              <button type="button" aria-label="Fechar" className="workspace-button-secondary p-2" onClick={()=>setRiskDrawerOpen(false)}><ActionIcon name="x"/></button>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
            <input
              value={riskForm.title}
              onChange={(event) => setRiskForm((prev) => ({ ...prev, title: event.target.value }))}
              placeholder="Risco identificado"
              className="rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
            />
            <input
              value={riskForm.owner}
              onChange={(event) => setRiskForm((prev) => ({ ...prev, owner: event.target.value }))}
              placeholder="Dono do risco"
              className="rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
            />
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            <input
              value={riskForm.impact}
              onChange={(event) => setRiskForm((prev) => ({ ...prev, impact: event.target.value }))}
              placeholder="Impacto"
              className="rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
            />
            <input
              value={riskForm.probability}
              onChange={(event) => setRiskForm((prev) => ({ ...prev, probability: event.target.value }))}
              placeholder="Probabilidade"
              className="rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
            />
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            <input
              value={riskForm.decisionId}
              onChange={(event) => setRiskForm((prev) => ({ ...prev, decisionId: event.target.value }))}
              placeholder="Decision ID relacionado (opcional)"
              className="rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
            />
            <input
              value={riskForm.taskId}
              onChange={(event) => setRiskForm((prev) => ({ ...prev, taskId: event.target.value }))}
              placeholder="Task ID relacionado (opcional)"
              className="rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
            />
          </div>
          <textarea
            value={riskForm.mitigation}
            onChange={(event) => setRiskForm((prev) => ({ ...prev, mitigation: event.target.value }))}
            placeholder="Plano de mitigacao"
            className="min-h-20 w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={riskForm.status}
              onChange={(event) =>
                setRiskForm((prev) => ({ ...prev, status: event.target.value as RiskItem["status"] }))
              }
              className="rounded-lg border border-(--border) bg-white px-3 py-2 text-xs outline-none focus:border-(--accent)"
            >
              <option value="aberto">aberto</option>
              <option value="em_mitigacao">em_mitigacao</option>
              <option value="mitigado">mitigado</option>
              <option value="encerrado">encerrado</option>
            </select>
            <button
              type="button"
              onClick={() => void handleCreateRisk()}
              disabled={!activeProjectId || savingRisk}
              className="rounded-lg bg-(--accent) px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {savingRisk ? "Salvando risco..." : editingRiskId?"Salvar risco":"Criar risco"}
            </button>
          </div>

            {riskStatusMessage&&<p role="status" className="text-sm">{riskStatusMessage}</p>}
          </aside>
        </div>}

        </div>
         <div className={activeTab==="meetings"?"contents":"hidden"}>
         {activeProjectId&&<section className="order-2 rounded-xl border border-(--border) bg-(--bg-surface) p-4">
          <h2 className="text-sm font-semibold">Reuniões e acompanhamento</h2>
          <p className="mt-1 text-xs text-(--text-secondary)">Registre reuniões, compare compromissos e vincule decisões e entregas existentes sem duplicar atividades.</p>
          <Link className="workspace-button-secondary mt-3 inline-block rounded-lg px-3 py-2 text-sm" href={"/projects/"+encodeURIComponent(activeProjectId)+"/meetings"}>Abrir reuniões do projeto</Link>
        </section>}

        </div>
         <div className={activeTab==="documents"?"contents":"hidden"}>
         <section className="mb-3 rounded-xl border border-(--border) bg-(--bg-surface) p-4" aria-label="Envio de documentos do projeto">
           <div className="flex flex-wrap items-center justify-between gap-3">
             <div>
               <h2 className="text-sm font-semibold text-(--text-primary)">Documentos do projeto</h2>
               <p className="mt-1 text-xs text-(--text-secondary)">O fluxo atual importa conteúdo para o Kairos. O arquivo original ainda não fica disponível para download.</p>
             </div>
             <button type="button" className="workspace-button-primary disabled:cursor-not-allowed disabled:opacity-50"
               disabled={documentWriteBlocked || !activeProjectId}
               title={documentWriteBlocked ? "Upload bloqueado: este ambiente utiliza o Supabase oficial somente para leitura." : !activeProjectId ? "Selecione um projeto" : "Abrir formulário de ingestão"}
               aria-expanded={openRoutine === "ingestion"}
               onClick={() => setOpenRoutine(current=>current==="ingestion"?"knowledge":"ingestion")}>
               Adicionar documento
             </button>
           </div>
           {documentWriteBlocked ? <p role="status" className="mt-3 rounded-lg border border-(--border) bg-(--bg-muted) p-3 text-xs text-(--text-secondary)">
             Somente leitura: envio, exclusão e análise de novos documentos estão bloqueados para preservar os dados oficiais.
           </p> : null}
           {openRoutine === "ingestion" && !documentWriteBlocked ? <div className="mt-4 space-y-3 border-t border-(--border) pt-4">
             <p className="text-xs text-(--text-secondary)">A ingestão extrai conteúdo e pode atualizar campos do projeto. Não é armazenamento do arquivo original.</p>
             <label className="workspace-button-secondary inline-flex cursor-pointer text-xs">
               Selecionar arquivos ou ZIP
               <input type="file" multiple accept=".zip,.pdf,.docx,.txt,.md,.csv,.json,.xml,.yaml,.yml,.bpmn,.png,.jpg,.jpeg,.webp,.gif,.mp3,.wav,.m4a,.ogg,.webm" disabled={ingesting||preparingFiles} className="hidden" onChange={event=>{const files=Array.from(event.target.files??[]);event.target.value="";if(files.length)void selectDocuments(files)}}/>
             </label>
             <p className="text-xs">{preparingFiles?"Preparando arquivos...":ingestFiles.length+" arquivo(s) preparado(s). Limites: 4 MiB por arquivo, 32 MiB por ZIP, 100 arquivos / 64 MiB por lote."}</p>
              {ingestProject&&ingestProject!==activeProjectId?<p role="alert" className="text-xs">Selecione novamente os arquivos para este projeto.</p>:null}
              {ingestWarnings.length>0&&<ul className="max-h-40 overflow-auto text-xs">{ingestWarnings.map((warning,i)=><li key={i}>{warning}</li>)}</ul>}
              {ingestFiles.length>0&&<ul className="max-h-64 overflow-auto space-y-1 text-xs">{ingestFiles.map((item,i)=><li key={i} className="break-all">{item.label} · {item.status==="done"?"Importado":item.status==="failed"?"Falha":"Pendente"}{item.message?" · "+item.message:""}</li>)}</ul>}
              {ingestFiles.length===1&&<label className="text-xs"><input type="checkbox" checked={allowEnrichment} disabled={ingesting} onChange={e=>setAllowEnrichment(e.target.checked)}/> Permitir atualização automática dos campos do projeto</label>}
             <input className="workspace-input text-xs" value={ingestNotes} disabled={ingesting||preparingFiles} onChange={event=>setIngestNotes(event.target.value)}
               placeholder="Orientações opcionais para a extração"/>
             <button type="button" className="workspace-button-primary disabled:opacity-50" disabled={!ingestFiles.some(item=>item.status!=="done")||ingesting||preparingFiles||ingestProject!==activeProjectId}
               onClick={()=>void handleIngestKnowledge()}>{ingesting?"Processando...":ingestFiles.some(item=>item.status==="failed")?"Reprocessar pendentes e falhas":"Analisar e importar conteúdo"}</button>
             {ingestStatus ? <p role="status" className="text-xs">{ingestStatus}</p> : null}
           </div> : null}
         </section>
         <section className="rounded-xl border border-(--border) bg-(--bg-surface) p-4" aria-label="Conteúdo processado dos documentos">
           <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
             <h2 className="text-sm font-semibold">Conteúdo processado</h2>
             <span className="text-xs text-(--text-secondary)">{knowledgeItems.length} registros</span>
           </div>
          <p className="text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">
            Conhecimento ingerido no projeto
          </p>
          {knowledgeLoading ? (
            <p className="text-xs text-(--text-secondary)">Carregando documentos processados...</p>
          ) : visibleDocuments.length === 0 ? (
            <p className="text-xs text-(--text-secondary)">
              Nenhum documento/registro de conhecimento encontrado para este projeto.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b border-(--border) text-xs text-(--text-secondary)"><tr>{["Documento","Categoria","Origem","Data","Situação","Ações"].map(h=><th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-(--border)">{visibleDocuments.map(item=><tr key={item.id}><td className="p-2"><button className="text-left font-medium hover:underline" onClick={()=>setDocumentPreviewId(item.id)}>{item.title}</button></td><td className="p-2">{item.category}</td><td className="p-2">{item.source}</td><td className="p-2 whitespace-nowrap text-xs">{new Date(item.createdAt).toLocaleDateString("pt-BR")}</td><td className="p-2"><span className="rounded-full bg-(--success-soft) px-2 py-1 text-xs text-(--success)">Processado</span></td><td className="p-2"><div className="cs-record-actions" role="group" aria-label={"Ações do documento "+item.title}>
                    <IconActionButton icon="eye" tone="neutral" label={"Visualizar conteúdo de "+item.title} onClick={()=>setDocumentPreviewId(item.id)}/>
                    <IconActionButton icon="trash" tone="danger" label={"Excluir registro "+item.title} disabled={documentWriteBlocked || deletingKnowledgeId === item.id} onClick={()=>void handleDeleteKnowledge(item)}/>
                  </div></td></tr>)}</tbody></table></div>
            </div>
          )}
        </section>

        </div>
         <div className={activeTab==="project"?"contents":"hidden"}>
         {selectedProject ? (<div id="detalhes-projeto" className="order-1 workspace-card space-y-3 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">
              Detalhes do projeto ativo
            </p>
            {documentWriteBlocked ? <p className="text-xs text-(--text-secondary)">Somente leitura: informações disponíveis para consulta. A edição está desabilitada.</p> : null}
            <div className="flex justify-end">{!documentWriteBlocked&&<button type="button" className="workspace-button-secondary" onClick={()=>setEditProjectOpen(v=>!v)}>{editProjectOpen?"Voltar à consulta":"Editar projeto"}</button>}</div>
            {!editProjectOpen&&<div className="grid gap-3 lg:grid-cols-2">{[["Nome",selectedProject.name],["Cliente",selectedProject.clientName],["Descrição",selectedProject.description],["Objetivo",selectedProject.objective],["Contexto",selectedProject.context],["Fase",selectedProject.maturity],["Início planejado",selectedProject.plannedStartDate],["Go Live planejado",selectedProject.goLivePlanned],["Go Live revisado",selectedProject.goLiveRevised],["Go Live realizado",selectedProject.goLiveActual]].map(([label,value])=><div key={label} className="rounded-lg border border-(--border) p-3"><p className="text-xs text-(--text-secondary)">{label}</p><p className="mt-1 whitespace-pre-wrap text-sm">{value||"Não informado"}</p></div>)}<div className="lg:col-span-2"><ProjectStakeholdersEditor key={"read-"+activeProjectId} value={selectedProject.stakeholders} onChange={()=>{}} readOnly={true}/></div></div>}
            <fieldset disabled={documentWriteBlocked} className={editProjectOpen?"space-y-2":"hidden"}>
            <input
              value={projectForm.name}
              onChange={(event) => setProjectForm((prev) => ({ ...prev, name: event.target.value }))}
              placeholder="Nome do projeto"
              className="w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
            />
            <select
              value={projectForm.clientId}
              onChange={(event) => setProjectForm((prev) => ({ ...prev, clientId: event.target.value }))}
              className="w-full rounded-lg border border-(--border) bg-white px-3 py-2 text-xs outline-none focus:border-(--accent)"
            >
              <option value="">Sem cliente vinculado</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
            <textarea
              value={projectForm.description}
              onChange={(event) => setProjectForm((prev) => ({ ...prev, description: event.target.value }))}
              placeholder="Descricao"
              className="min-h-20 w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
            />
            <input
              value={projectForm.objective}
              onChange={(event) => setProjectForm((prev) => ({ ...prev, objective: event.target.value }))}
              placeholder="Objetivo"
              className="w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
            />
            <textarea
              value={projectForm.context}
              onChange={(event) => setProjectForm((prev) => ({ ...prev, context: event.target.value }))}
              placeholder="Contexto"
              className="min-h-20 w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
            />
            <section className="grid gap-3 rounded-lg border border-(--border) p-3 sm:grid-cols-2"><h3 className="font-semibold sm:col-span-2">Planejamento do projeto</h3><label className="text-sm">Início planejado<input type="date" className="mt-1 block w-full rounded border border-(--border) p-2" value={projectForm.plannedStartDate} onChange={e=>setProjectForm(prev=>({...prev,plannedStartDate:e.target.value}))}/></label><label className="text-sm">Go Live planejado<input type="date" className="mt-1 block w-full rounded border border-(--border) p-2" value={projectForm.goLivePlanned} onChange={e=>setProjectForm(prev=>({...prev,goLivePlanned:e.target.value}))}/></label><label className="text-sm">Go Live revisado<input type="date" className="mt-1 block w-full rounded border border-(--border) p-2" value={projectForm.goLiveRevised} onChange={e=>setProjectForm(prev=>({...prev,goLiveRevised:e.target.value}))}/></label><label className="text-sm">Go Live realizado<input type="date" className="mt-1 block w-full rounded border border-(--border) p-2" value={projectForm.goLiveActual} onChange={e=>setProjectForm(prev=>({...prev,goLiveActual:e.target.value}))}/></label></section>
            <ProjectStakeholdersEditor
              key={activeProjectId||"project"}
              value={projectForm.stakeholders}
              onChange={stakeholders=>{setProjectForm(prev=>({...prev,stakeholders}));setProjectStatus("Stakeholders alterados. Salve os detalhes do projeto para confirmar.");}}
              readOnly={documentWriteBlocked}
            />
            <div className="grid gap-2 md:grid-cols-3">
              <input
                value={projectForm.maturity}
                onChange={(event) => setProjectForm((prev) => ({ ...prev, maturity: event.target.value }))}
                placeholder="Maturidade"
                className="w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
              />
              <input
                value={projectForm.tags}
                onChange={(event) => setProjectForm((prev) => ({ ...prev, tags: event.target.value }))}
                placeholder="Tags separadas por virgula"
                className="w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
              />
              <select
                value={projectForm.status}
                onChange={(event) => setProjectForm((prev) => ({ ...prev, status: event.target.value }))}
                className="w-full rounded-lg border border-(--border) bg-white px-3 py-2 text-xs outline-none focus:border-(--accent)"
              >
                <option value="ativo">Ativo</option>
                <option value="pausado">Pausado</option>
                <option value="arquivado">Arquivado</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => void handleSaveProjectDetails()}
              disabled={savingProject}
              className="rounded-lg bg-(--accent) px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {savingProject ? "Salvando..." : "Salvar detalhes do projeto"}
            </button>
            </fieldset>
            {projectStatus ? <p className="text-xs text-(--text-primary)">{projectStatus}</p> : null}
          </div>
        ) : null}

        </div>
         <div className={activeTab==="members"?"contents":"hidden"}>
         {selectedProject ? (<ProjectRoutine title="Membros e compartilhamento"
            description="Convide pessoas e administre as permissoes de acesso deste projeto."
            badge={members.length ? `${members.length} membros` : undefined}
            isOpen={openRoutine === "members"}
            onToggle={() => setOpenRoutine((current) => current === "members" ? null : "members")}
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">
              Compartilhamento do projeto
            </p>
            <p className="text-xs text-(--text-secondary)">
              Convide pessoas por e-mail e controle o papel de acesso.
            </p>
            {canManageMembers ? (
              <div className="grid gap-2 md:grid-cols-[1fr_140px_auto]">
                <input
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="email@empresa.com"
                  className="w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
                />
                <select
                  value={inviteRole}
                  onChange={(event) => setInviteRole(event.target.value as "owner" | "editor" | "viewer")}
                  className="w-full rounded-lg border border-(--border) bg-white px-3 py-2 text-xs outline-none focus:border-(--accent)"
                >
                  <option value="viewer">viewer</option>
                  <option value="editor">editor</option>
                  <option value="owner">owner</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleInviteMember()}
                  disabled={documentWriteBlocked || inviting}
                  className="rounded-lg bg-(--accent) px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  {inviting ? "Enviando..." : "Convidar"}
                </button>
              </div>
            ) : (
              <p className="text-xs text-(--text-secondary)">
                Somente o owner pode gerenciar membros deste projeto.
              </p>
            )}
            <div className="space-y-2">
              {membersLoading ? (
                <p className="text-xs text-(--text-secondary)">Carregando membros...</p>
              ) : members.length === 0 ? (
                <p className="text-xs text-(--text-secondary)">Sem membros adicionais.</p>
              ) : (
                members.map((member) => (
                  <div
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--border) bg-white px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-medium text-(--text-primary)">{member.memberEmail}</p>
                      <p className="text-(--text-secondary)">
                        {member.role} | {member.status}
                      </p>
                    </div>
                    {canManageMembers && member.role !== "owner" ? (
                      <IconActionButton icon="user-minus" tone="danger" label={"Revogar acesso de "+member.memberEmail} disabled={documentWriteBlocked || removingMemberId === member.id} onClick={()=>void handleRevokeMember(member.id)}/>
                    ) : null}
                  </div>
                ))
              )}
            </div>
            {inviteStatus ? <p className="text-xs text-(--text-primary)">{inviteStatus}</p> : null}
          </ProjectRoutine>
        ) : null}
      </div>
         <div className={activeTab==="activities"?"rounded-xl border border-(--border) p-4":"hidden"}>
           <h2 className="text-sm font-semibold">Atividades do projeto</h2>
           <p className="mt-2 text-sm text-(--text-secondary)">Consulte e atualize atividades no quadro operacional existente, sem duplicar registros.</p>
           <Link href={activeProjectId?`/activities?projectId=${encodeURIComponent(activeProjectId)}`:"/activities"} className="workspace-button-secondary mt-3 inline-flex">Abrir atividades do projeto selecionado</Link>
         </div>
       </article>
       <div className={activeTab==="decisions"?"":"hidden"}>
       {(!readOnly || localReadOnly)&&activeProjectId&&<div className="mb-3 flex justify-end"><button type="button" disabled={documentWriteBlocked} title={documentWriteBlocked?"Somente leitura":undefined} className="workspace-button-primary inline-flex items-center gap-2 px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50" onClick={()=>{setEditingDecisionId(null);setDecisionForm({title:"",context:"",reason:"",impact:"",status:"aberta"});setDecisionDrawerOpen(true);}}><ActionIcon name="plus"/> Criar decisão</button></div>}
       <ProjectRoutine title="Decisoes do projeto"
        description={readOnly ? "Consulte o histórico das decisões operacionais." : "Crie, acompanhe o status e consulte o historico das decisoes operacionais."}
        badge={decisions.length ? `${decisions.length} registros` : undefined}
        isOpen={openRoutine === "decisions"}
        onToggle={() => setOpenRoutine((current) => current === "decisions" ? null : "decisions")}
      >
            <div className="workspace-card grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_190px]"><input className="workspace-input" aria-label="Pesquisar decisões" placeholder="Pesquisar decisões" value={recordQuery} onChange={e=>setRecordQuery(e.target.value)}/><select className="workspace-select" aria-label="Situação da decisão" value={recordFilter} onChange={e=>setRecordFilter(e.target.value)}><option value="">Todas as situações</option>{STATUS_OPTIONS.map(v=><option key={v} value={v}>{STATUS_LABELS[v]}</option>)}</select></div>
      {loading ? (
        <div className="rounded-xl border border-(--border) bg-(--bg-surface) p-4 text-sm text-(--text-secondary)">
          Carregando decisoes...
        </div>
      ) : visibleDecisions.length === 0 ? (
        <div className="rounded-xl border border-(--border) bg-(--bg-surface) p-4 text-sm text-(--text-secondary)">
          Nenhuma decisao registrada. Use o chat PM e clique em &quot;Salvar decisao&quot;.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-left text-sm"><thead className="border-b border-(--border) text-xs text-(--text-secondary)"><tr>{["Decisão","Data","Situação e ações"].map(h=><th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-(--border)">{visibleDecisions.map(decision=><tr key={decision.id}><td className="p-2"><button className="text-left font-medium hover:underline" onClick={()=>setDecisionPreview(decision.id)}>{decision.title}</button></td><td className="p-2 whitespace-nowrap text-xs">{new Date(decision.createdAt).toLocaleDateString("pt-BR")}</td><td className="p-2"><div className="cs-record-actions" role="group" aria-label={"Ações da decisão "+decision.title}>
                  {(!readOnly || localReadOnly)&&<IconActionButton icon="pencil" tone="edit" label={"Editar decisão "+decision.title} disabled={documentWriteBlocked} onClick={()=>{setEditingDecisionId(decision.id);setDecisionForm({title:decision.title,context:decision.context,reason:decision.reason,impact:decision.impact,status:decision.status});setDecisionDrawerOpen(true);}}/>}
                  <select aria-label={"Alterar status da decisão "+decision.title}
                    value={decision.status}
                    onChange={(event) => void handleStatusChange(decision.id, event.target.value as DecisionStatus)}
                    disabled={documentWriteBlocked || updatingId === decision.id}
                    className="workspace-select cs-record-status"
                  >
                    {STATUS_OPTIONS.map((status) => (
                      <option key={status} value={status}>{STATUS_LABELS[status]}</option>
                    ))}
                  </select>
                </div></td></tr>)}</tbody></table></div>
        </div>
      )}
       </ProjectRoutine>
       {decisionDrawerOpen&&!readOnly&&<div className="fixed inset-0 z-50">
         <button type="button" aria-label="Fechar cadastro de decisão" onClick={()=>setDecisionDrawerOpen(false)} className="absolute inset-0 bg-black/35"/>
         <aside role="dialog" aria-modal="true" aria-label="Criar decisão" className="relative ml-auto h-dvh w-full max-w-2xl overflow-y-auto border-l border-(--border) bg-(--bg-surface) p-5 shadow-2xl">
           <div className="flex items-center justify-between gap-3 border-b border-(--border) pb-3">
             <h2 className="text-lg font-semibold">{editingDecisionId?"Editar decisão":"Criar decisão do projeto"}</h2>
             <button type="button" aria-label="Fechar" className="workspace-button-secondary p-2" onClick={()=>setDecisionDrawerOpen(false)}><ActionIcon name="x"/></button>
           </div>
           <article className="rounded-xl border border-(--border) bg-(--bg-surface) p-4">
        <p className="text-sm font-semibold text-(--text-primary)">Nova decisao do projeto</p>
        <div className="mt-2 grid gap-2 md:grid-cols-2">
          <input
            value={decisionForm.title}
            onChange={(event) => setDecisionForm((prev) => ({ ...prev, title: event.target.value }))}
            placeholder="Titulo da decisao"
            className="rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
          />
          <select
            value={decisionForm.status}
            onChange={(event) => setDecisionForm((prev) => ({ ...prev, status: event.target.value as DecisionStatus }))}
            className="rounded-lg border border-(--border) bg-white px-3 py-2 text-xs outline-none focus:border-(--accent)"
          >
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <input
          value={decisionForm.context}
          onChange={(event) => setDecisionForm((prev) => ({ ...prev, context: event.target.value }))}
          placeholder="Contexto"
          className="mt-2 w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
        />
        <textarea
          value={decisionForm.reason}
          onChange={(event) => setDecisionForm((prev) => ({ ...prev, reason: event.target.value }))}
          placeholder="Motivo/justificativa"
          className="mt-2 min-h-20 w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
        />
        <input
          value={decisionForm.impact}
          onChange={(event) => setDecisionForm((prev) => ({ ...prev, impact: event.target.value }))}
          placeholder="Impacto esperado"
          className="mt-2 w-full rounded-lg border border-(--border) px-3 py-2 text-xs outline-none focus:border-(--accent)"
        />
        <button
          type="button"
          onClick={() => void handleCreateDecision()}
          disabled={!activeProjectId || creatingDecision}
          className="mt-2 rounded-lg bg-(--accent) px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
        >
          {creatingDecision ? "Salvando..." : editingDecisionId?"Salvar decisão":"Criar decisão"}
        </button>
        {decisionStatusMessage ? <p className="mt-2 text-xs text-(--text-primary)">{decisionStatusMessage}</p> : null}
      </article>


         </aside>
       </div>}
       </div>
       {previewDocument ? <div className="fixed inset-0 z-50">
         <button type="button" className="absolute inset-0 bg-black/35" aria-label="Fechar visualização de documento" onClick={()=>setDocumentPreviewId(null)}/>
         <aside role="dialog" aria-modal="true" aria-label="Conteúdo do documento" className="relative ml-auto h-dvh w-full max-w-2xl overflow-y-auto border-l border-(--border) bg-(--bg-surface) p-5 shadow-2xl">
           <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{previewDocument.title}</h2><p className="mt-1 text-xs text-(--text-secondary)">{previewDocument.category} · Conteúdo processado</p></div>
             <button className="workspace-button-secondary" type="button" onClick={()=>setDocumentPreviewId(null)}>Fechar</button></div>
           <div className="mt-5"><KnowledgeContent content={previewDocument.content}/></div>
         </aside>
       </div> : null}
     </section>
   );
}
