"use client";
import { parseRiskDrafts, type RiskDraft } from "@/lib/kairos-risk-parser";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChatMessage, ConversationMeta } from "@/types/chat";
import { getClientAuthHeaders } from "@/lib/client-auth";
import { useKairosAuth } from "@/components/auth/kairos-auth-provider";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm-dialog";

/**
 * Nucleo unico de interacao com o Kairos: mensagens, projeto ativo, captura
 * de voz (com deteccao de silencio e modo continuo), leitura em audio (TTS)
 * e o fluxo "Direcionar resposta" (decisao/risco/conhecimento/atividade).
 *
 * Usado por /chat, /voice e pelo painel flutuante (components/kairos) — as
 * tres superficies compartilham exatamente a mesma capacidade; o que muda
 * entre elas e so o layout.
 */

export type ProjectOption = { id: string; name: string; status: string };

type KairosProjectMeta = {
  id: string | null;
  name: string | null;
  confidence: number;
  action: "created" | "reused" | "suggest_new" | "none";
  suggestedName?: string;
};

export type MessageSource = "voice" | "text";

export type KairosMessage = ChatMessage & { source?: MessageSource };

export type VoiceState = "inativo" | "ouvindo" | "processando" | "respondendo" | "pausado" | "erro";
export type VoiceUiState = "idle" | "listening" | "processing" | "paused";

export type SaveKind = "decision" | "risk" | "knowledge" | "task" | "meeting" | "story" | "story-task";
export type SaveDialog = { kind: SaveKind | "choose"; message: KairosMessage } | null;
export type TaskDraft = { id: string; title: string; description: string; selected: boolean };

function removeMarkdown(value: string): string {
  return value.replace(/[*_`#]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Encontra marcadores numerados (1., 2., 3.) em sequencia crescente comecando
 * em 1, em qualquer lugar do texto -- nao so no inicio de linha. O Kairos
 * frequentemente devolve listas como um paragrafo corrido ("1. Item um. 2.
 * Item dois...") sem quebra de linha real entre os itens; um regex ancorado
 * em inicio de linha (^) nunca encontra o segundo item nesse formato e o
 * parser cai no fallback de "atividade unica" mesmo quando ha varias.
 * Validar a sequencia (1, depois 2, depois 3...) evita casar decimais como
 * "R$ 2,50" ou "3.14" como se fossem itens de lista.
 */
function matchSequentialNumberedItems(content: string): RegExpMatchArray[] {
  const candidates = [...content.matchAll(/(?:^|[\s.])(\d{1,2})[.)]\s+(?=\S)/g)];
  const startIndex = candidates.findIndex((item) => Number(item[1]) === 1);
  if (startIndex === -1) return [];

  const sequence = [candidates[startIndex]];
  for (let i = startIndex + 1; i < candidates.length; i += 1) {
    const expected = Number(sequence[sequence.length - 1][1]) + 1;
    if (Number(candidates[i][1]) === expected) sequence.push(candidates[i]);
    else break;
  }
  return sequence;
}

function splitTitleAndDescription(raw: string): { title: string; description: string } {
  const trimmed = raw.trim();
  const boldMatch = trimmed.match(/^\*\*([^*]+)\*\*\s*[-:–]?\s*/);
  if (boldMatch) {
    return {
      title: removeMarkdown(boldMatch[1]).replace(/[.:]\s*$/, ""),
      description: removeMarkdown(trimmed.slice(boldMatch[0].length)),
    };
  }
  const sentenceEnd = trimmed.search(/[.\n]/);
  const title = sentenceEnd > 0 ? trimmed.slice(0, sentenceEnd) : trimmed;
  return {
    title: removeMarkdown(title).replace(/[.:]\s*$/, ""),
    description: removeMarkdown(trimmed.slice(title.length)),
  };
}

const NON_ACTIONABLE_HEADINGS=/^(avancos|avanços|pendencias|pendências|compromissos|riscos?( e impedimentos)?|proximos passos|próximos passos|situacao geral|situação geral|resumo|status report|panorama|conclusao|conclusão)$/i;
const ACTION_VERBS=/\b(entregar|implementar|validar|gerar|revisar|criar|atualizar|corrigir|desenvolver|configurar|disponibilizar|testar|documentar|integrar|migrar|preparar|aprovar|publicar|concluir|executar|levantar|definir|mapear|enviar|verificar|solicitar|construir|produzir|finalizar|encaminhar|entrega(?:r|rá)|deverá|precisa(?:rá)?|implementarão)\b/i;
function actionableTask(draft:TaskDraft):boolean {
 const title=removeMarkdown(draft.title).replace(/[.:]\s*$/,"");
 if(!title||NON_ACTIONABLE_HEADINGS.test(title))return false;
 const deliverable=/\b(entrega|implementa(?:ção|cao)|valida(?:ção|cao)|corre(?:ção|cao)|gera(?:ção|cao)|configura(?:ção|cao)|migra(?:ção|cao)|documenta(?:ção|cao)|testes?|integra(?:ção|cao))\b/i;
 return ACTION_VERBS.test(title+" "+draft.description)||deliverable.test(title);
}
function filterActionableDrafts(drafts:TaskDraft[]):TaskDraft[] {
 const seen=new Set<string>();
 return drafts.filter(d=>{
  if(!actionableTask(d))return false;
  const normalized=removeMarkdown(d.title).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
  if(seen.has(normalized))return false;
  seen.add(normalized);return true;
 });
}
export function getDecisionExcerpt(content:string):string {
 const lines=content.replace(/\r\n/g,"\n").split("\n");
 const start=lines.findIndex(line=>/^\s*(?:#{1,6}\s*)?(?:\*\*)?decis(?:ã|a)o(?:\s+(?:sugerida|proposta|para registrar))?(?:\*\*)?\s*:?\s*$/i.test(line.trim()));
 if(start<0)return "";
 const selected:string[]=[];
 for(const line of lines.slice(start+1)){
  if(/^\s*#{1,6}\s+/.test(line)&&selected.length)break;
  if(/^\s*#{1,6}\s+/.test(line)&&!selected.length)break;
  if(/^\s*(?:\*\*)?(?:risco|pendências|proximos passos|próximos passos|status report)(?:\*\*)?\s*:/i.test(line))break;
  selected.push(line);
  if(selected.join("\n").length>3000)break;
 }
 return selected.join("\n").trim().slice(0,3000);
}

export function getTaskDrafts(content: string): TaskDraft[] {
  const numberedItems = [...content.matchAll(/^\s*(\d+)[.)]\s+(.+)$/gm)];

  if (numberedItems.length > 1) {
    return filterActionableDrafts(numberedItems.map((item, index) => {
      const start = (item.index ?? 0) + item[0].length;
      const end = numberedItems[index + 1]?.index ?? content.length;
      const description = content.slice(start, end)
        .replace(/^\s*[-*]\s*/gm, "")
        .replace(/^\s*#{1,6}\s*/gm, "")
        .trim();

      return {
        id: `task-${item[1]}`,
        title: removeMarkdown(item[2]).replace(/[.:]\s*$/, "") || `Atividade ${item[1]}`,
        description: removeMarkdown(description),
        selected: true,
      };
    }));
  }

  const inlineNumberedItems = matchSequentialNumberedItems(content);
  if (inlineNumberedItems.length > 1) {
    return filterActionableDrafts(inlineNumberedItems.map((item, index) => {
      const start = (item.index ?? 0) + item[0].length;
      const end = inlineNumberedItems[index + 1]?.index ?? content.length;
      const { title, description } = splitTitleAndDescription(content.slice(start, end));
      return {
        id: `task-inline-${item[1]}`,
        title: title || `Atividade ${item[1]}`,
        description,
        selected: true,
      };
    }));
  }

  const boldItems = [...content.matchAll(/^\s*\*\*([^*\n]+)\*\*\s*$/gm)]
    .filter((item) => !/^(atividades|proximos passos|próximos passos|contexto|diagnostico|diagnóstico)\b/i.test(removeMarkdown(item[1]).replace(/:\s*$/, "")));

  if (boldItems.length > 1) {
    return filterActionableDrafts(boldItems.map((item, index) => {
      const start = (item.index ?? 0) + item[0].length;
      const end = boldItems[index + 1]?.index ?? content.length;
      const description = content.slice(start, end)
        .replace(/^\s*[-*]\s*/gm, "")
        .trim();

      return {
        id: `task-bold-${index + 1}`,
        title: removeMarkdown(item[1]).replace(/:\s*$/, "") || `Atividade ${index + 1}`,
        description: removeMarkdown(description),
        selected: true,
      };
    }));
  }

  // Itens de lista com titulo em negrito e descricao na mesma linha, ex.:
  // "- **Definicao de Objetivos**: Estabelecer metas claras para o projeto."
  // O padrao acima (boldItems) exige o negrito sozinho na linha; aqui o
  // negrito e seguido de ": descricao" no mesmo `- `/`* ` item de lista.
  const bulletBoldItems = [...content.matchAll(/^\s*[-*]\s*\*\*([^*\n]+)\*\*\s*:?\s*(.*)$/gm)];

  if (bulletBoldItems.length > 1) {
    return filterActionableDrafts(bulletBoldItems.map((item, index) => ({
      id: `task-bullet-${index + 1}`,
      title: removeMarkdown(item[1]).replace(/[.:]\s*$/, "") || `Atividade ${index + 1}`,
      description: removeMarkdown(item[2] ?? ""),
      selected: true,
    })));
  }

  // Report sections frequently contain concrete actions as bullet items.
  // The heading itself is never treated as a Task.
  const actionBullets=[...content.matchAll(/^\s*[-*]\s+(?!\*\*)(.+)$/gm)]
    .map((m,index)=>({id:"task-action-"+(index+1),
      title:removeMarkdown(m[1]).split(/[.;]/)[0].trim().slice(0,180),
      description:removeMarkdown(m[1]),selected:true}));
  const concreteBullets=filterActionableDrafts(actionBullets);
  if(concreteBullets.length)return concreteBullets;

  // A report is knowledge/meeting input, not a single enormous Kanban task.
  if((content.match(/^\s*#{1,6}\s+/gm)||[]).length>=2 || content.length>1200)return [];
  return filterActionableDrafts([{
    id: "task-1",
    title: getSuggestedTitle(content, "task"),
    description: content,
    selected: true,
  }]);
}

export function getSuggestedTitle(content: string, kind: SaveKind): string {
  if (kind === "knowledge" || kind === "task") {
    return content.replace(/[#*_`]/g, "").replace(/\s+/g, " ").trim().slice(0, 180) || "Registro do Kairos";
  }

  const sectionPattern = kind === "decision"
    ? /(?:#{1,6}\s*decis(?:a|ã)o\s+(?:sugerida|proposta|para registrar)|decis(?:a|ã)o\s+proposta\s*:)[\s\S]*?(?=\n#{1,6}\s|$)/i
    : /(?:#{1,6}\s*risco\s+(?:identificado|sugerido|para registrar)|sugest(?:a|ã)o\s+de\s+risco\s+operacional\s*:|riscos?\s+identificados?\s*:)[\s\S]*?(?=\n#{1,6}\s|$)/i;
  const section = content.match(sectionPattern)?.[0] ?? "";
  const titled = section.match(/(?:titulo|título)\s*:\s*([^\n]+)/i)?.[1]?.trim();
  if (titled) return titled.replace(/^[-*]\s*/, "").slice(0, 180);

  const firstItem = section.match(/^\s*[-*]\s+(.+)$/m)?.[1]?.trim();
  return (firstItem || section.replace(/#{1,6}[^\n]*/, "").trim() || "Registro operacional").slice(0, 180);
}

export function hasSaveSuggestion(content: string, kind: SaveKind): boolean {
  const pattern = kind === "decision"
    ? /(?:#{1,6}\s*decis(?:a|ã)o\s+(?:sugerida|proposta|para registrar)|decis(?:a|ã)o\s+proposta\s*:)/i
    : /(?:#{1,6}\s*risco\s+(?:identificado|sugerido|para registrar)|sugest(?:a|ã)o\s+de\s+risco\s+operacional\s*:|riscos?\s+identificados?\s*:)/i;
  return pattern.test(content);
}

export function createConversationId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}`;
}

/**
 * As mensagens em si ja sao persistidas no servidor (/api/conversations),
 * mas o cliente perdia a referencia de "qual e a conversa em andamento
 * deste projeto" a cada carregamento novo da pagina -- so sobrevivia
 * enquanto o React continuasse montado (navegacao dentro do app), nao a
 * um F5 ou a uma nova aba. Guardamos esse ponteiro por projeto no
 * localStorage para retomar a mesma conversa ao reabrir o projeto,
 * mesmo depois de fechar e voltar.
 */
function lastConversationKey(projectId: string): string {
  return `kairos:lastConversation:${projectId}`;
}

function writeLastConversationId(projectId: string, conversationId: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(lastConversationKey(projectId), conversationId);
  } catch {
    // localStorage indisponivel (modo privado, quota etc.) -- a conversa
    // continua salva no servidor, so nao retoma automaticamente.
  }
}

function clearLastConversationId(projectId: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(lastConversationKey(projectId));
  } catch {
    // ignore
  }
}

function chooseMimeType(): string {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return "audio/webm";
}

export function toVoiceUiState(state: VoiceState): VoiceUiState {
  if (state === "ouvindo") return "listening";
  if (state === "processando" || state === "respondendo") return "processing";
  if (state === "pausado") return "paused";
  return "idle";
}

function addSessionEvent(setter: React.Dispatch<React.SetStateAction<string[]>>, text: string) {
  setter((prev) => [text, ...prev].slice(0, 8));
}

type UseKairosCoreOptions = {
  /** Pre-seleciona um projeto ao montar (ex.: aberto a partir de um card do Kanban). */
  initialProjectId?: string | null;
  /** Pre-preenche o campo de texto ao montar. */
  initialInput?: string;
};

export function useKairosCore(options?: UseKairosCoreOptions) {
  const auth = useKairosAuth();
  const { showToast } = useToast();
  const confirm = useConfirm();

  const [conversationId, setConversationId] = useState<string>(createConversationId);
  const [isNewConversation, setIsNewConversation] = useState(true);
  const [messages, setMessages] = useState<KairosMessage[]>([]);
  const [conversations, setConversations] = useState<ConversationMeta[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(options?.initialProjectId ?? null);
  const [icebreakers, setIcebreakers] = useState<string[]>([]);

  const [input, setInput] = useState(options?.initialInput ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [voiceState, setVoiceState] = useState<VoiceState>("inativo");
  const [isBusy, setIsBusy] = useState(false);
  const [continuousMode, setContinuousMode] = useState(true);
  const [sessionMemory, setSessionMemory] = useState<string[]>([]);

  const [voiceLoadingId, setVoiceLoadingId] = useState<string | null>(null);
  const [voicePlayingId, setVoicePlayingId] = useState<string | null>(null);

  const [saveDialog, setSaveDialog] = useState<SaveDialog>(null);
  const [decisionLoadingId, setDecisionLoadingId] = useState<string | null>(null);
  const [decisionSavedIds, setDecisionSavedIds] = useState<Record<string, boolean>>({});
  const [riskLoadingId, setRiskLoadingId] = useState<string | null>(null);
  const [riskSavedIds, setRiskSavedIds] = useState<Record<string, boolean>>({});
  const [knowledgeLoadingId, setKnowledgeLoadingId] = useState<string | null>(null);
  const [knowledgeSavedIds, setKnowledgeSavedIds] = useState<Record<string, boolean>>({});
  const [taskLoadingId, setTaskLoadingId] = useState<string | null>(null);
  const [decisionTitleError, setDecisionTitleError] = useState<string | null>(null);
  const [riskTitleError, setRiskTitleError] = useState<string | null>(null);
  const [knowledgeTitleError, setKnowledgeTitleError] = useState<string | null>(null);
  const [knowledgeContentError, setKnowledgeContentError] = useState<string | null>(null);
  const [decisionForm, setDecisionForm] = useState({ title: "", context: "", reason: "", impact: "", artifactId: "" });
  const [riskForm, setRiskForm] = useState({ title: "", impact: "", probability: "", mitigation: "", owner: "" });
  const [riskDrafts,setRiskDrafts] = useState<RiskDraft[]>([]);
  const [knowledgeForm, setKnowledgeForm] = useState({ title: "", category: "registro do Kairos", content: "" });
  const [taskForm, setTaskForm] = useState({ columnKey: "todo", priority: "media", dueDate: "" });
  const [meetingForm,setMeetingForm]=useState({title:"",heldAt:new Date().toISOString().slice(0,16),participants:"",objective:"",summary:"",advances:"",decisions:"",commitments:"",pendingItems:"",risks:"",nextFollowUp:"",sourceArtifactId:""});
  const [storyForm,setStoryForm]=useState({title:"",description:"",acceptanceCriteria:"",featureId:"",sprintId:"",responsible:"",priority:"media",startDate:"",dueDate:""});
  const [storyTaskForm,setStoryTaskForm]=useState({storyId:"",title:"",description:"",responsible:""});
  const [scrumChoices,setScrumChoices]=useState<{features:Array<{id:string;title:string}>;sprints:Array<{id:string;name:string;status:string}>;stories:Array<{id:string;title:string}>;members:Array<{email:string;name:string}>}>({features:[],sprints:[],stories:[],members:[]});
  const [destinationLoadingId,setDestinationLoadingId]=useState<string|null>(null);

  const [taskDrafts, setTaskDrafts] = useState<TaskDraft[]>([]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const silenceFrameRef = useRef<number | null>(null);
  const lastSoundAtRef = useRef<number>(Date.now());
  const recordingStartedAtRef = useRef<number>(Date.now());
  const busyRef = useRef(false);
  const voiceStateRef = useRef<VoiceState>("inativo");

  const canLoadWorkspace = !auth.loading && (!auth.required || Boolean(auth.user));
  const hasMessages = useMemo(() => messages.length > 0, [messages.length]);
  const selectedConversation = conversations.find((item) => item.id === conversationId) ?? null;
  const selectedProject = projects.find((item) => item.id === activeProjectId) ?? null;
  const activeProject = selectedProject;
  const voiceUiState = toVoiceUiState(voiceState);
  const canSend = Boolean(activeProjectId) && (isNewConversation || Boolean(selectedConversation?.projectId));

  useEffect(() => { busyRef.current = isBusy; }, [isBusy]);
  useEffect(() => { voiceStateRef.current = voiceState; }, [voiceState]);

  const refreshConversations = useCallback(async () => {
    const response = await fetch("/api/conversations", { headers: getClientAuthHeaders() });
    if (!response.ok) return;
    const payload = await response.json();
    setConversations((payload?.data ?? []) as ConversationMeta[]);
  }, []);

  const loadMessages = useCallback(async (targetConversationId: string) => {
    const response = await fetch(`/api/conversations/${targetConversationId}/messages`, {
      headers: getClientAuthHeaders(),
    });
    if (!response.ok) return;
    const payload = await response.json();
    setMessages((payload?.data ?? []) as KairosMessage[]);
  }, []);

  const reloadProjects = useCallback(async () => {
    try {
      const [activeRes, listRes] = await Promise.all([
        fetch("/api/projects/active", { headers: getClientAuthHeaders() }),
        fetch("/api/projects", { headers: getClientAuthHeaders() }),
      ]);
      if (activeRes.ok) {
        const payload = await activeRes.json();
        if (!options?.initialProjectId) setActiveProjectId(payload?.data?.id ?? null);
      }
      if (listRes.ok) {
        const payload = await listRes.json();
        setProjects((payload?.data ?? []) as ProjectOption[]);
      }
    } catch {
      // mantem selecao local se a rede falhar
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!canLoadWorkspace) return;
    let active = true;

    async function bootstrap() {
      setLoadingHistory(true);
      const [profileResponse] = await Promise.all([
        fetch("/api/kairos/profile", { headers: getClientAuthHeaders() }),
        reloadProjects(),
        refreshConversations(),
      ]);
      if (!active) return;
      if (profileResponse.ok) {
        const payload = await profileResponse.json();
        setIcebreakers((payload?.data?.icebreakers ?? []) as string[]);
      }
      setLoadingHistory(false);
    }

    void bootstrap();
    return () => {
      active = false;
      if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
      if (silenceFrameRef.current) cancelAnimationFrame(silenceFrameRef.current);
      if (audioContextRef.current) void audioContextRef.current.close();
      if (streamRef.current) streamRef.current.getTracks().forEach((track) => track.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canLoadWorkspace]);

  useEffect(() => {
    if (!conversationId || isNewConversation) return;
    void loadMessages(conversationId);
  }, [conversationId, isNewConversation, loadMessages]);

  // New sessions start with a blank chat. Saved conversations remain accessible
  // through the history list, never auto-reused as official project records.
  const restoredProjectRef = useRef<string | null>(null);

  function clearVoiceCaptureResources() {
    if (silenceFrameRef.current) { cancelAnimationFrame(silenceFrameRef.current); silenceFrameRef.current = null; }
    if (audioContextRef.current) { void audioContextRef.current.close(); audioContextRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach((track) => track.stop()); streamRef.current = null; }
  }

  function stopCurrentAudio() {
    if (!audioRef.current) return;
    audioRef.current.pause();
    audioRef.current.currentTime = 0;
    audioRef.current = null;
    setVoicePlayingId(null);
  }

  const startNewConversation = useCallback(() => {
    if (activeProjectId) clearLastConversationId(activeProjectId);
    setConversationId(createConversationId());
    setMessages([]);
    setIsNewConversation(true);
    setError(null);
  }, [activeProjectId]);

  const selectConversation = useCallback((item: ConversationMeta) => {
    setConversationId(item.id);
    setActiveProjectId(item.projectId);
    setIsNewConversation(false);
    setError(item.projectId ? null : "Conversa antiga sem projeto vinculado. Inicie uma nova conversa.");
    if (item.projectId) writeLastConversationId(item.projectId, item.id);
  }, []);

  const activateProject = useCallback(async (projectId: string) => {
    if (!projectId) {
      setError("Selecione um projeto antes de continuar.");
      return;
    }
    if (projectId !== activeProjectId && !isNewConversation && hasMessages) {
      const confirmed = await confirm({
        title: "Trocar de projeto?",
        description: "Trocar o projeto inicia uma nova conversa com o Kairos. O histórico atual continua salvo, mas deixa de aparecer aqui.",
        confirmLabel: "Trocar projeto",
        cancelLabel: "Continuar aqui",
      });
      if (!confirmed) return;
      startNewConversation();
      addSessionEvent(setSessionMemory, "Nova conversa iniciada para evitar mistura de contextos entre projetos.");
    }
    // A conversation ID belongs to a single project even when the UI has no
    // messages loaded yet. Never reuse a saved ID after changing project.
    if(projectId!==activeProjectId){
      setConversationId(createConversationId());
      setMessages([]);
      setIsNewConversation(true);
      setError(null);
      restoredProjectRef.current=null;
    }
    setActiveProjectId(projectId);
    try {
      await fetch("/api/projects/active", {
        method: "PATCH",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ projectId }),
      });
      addSessionEvent(setSessionMemory, `Projeto ativo alterado para ${projects.find((item) => item.id === projectId)?.name ?? "novo contexto"}.`);
    } catch {
      // mantem selecao local se a rede falhar
    }
  }, [activeProjectId, confirm, hasMessages, projects, startNewConversation]);

  async function playTTS(text: string, messageId?: string): Promise<void> {
    const response = await fetch("/api/voice", {
      method: "POST",
      headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ text }),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload?.error || "Falha ao gerar audio de resposta.");
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audioRef.current = audio;
    if (messageId) setVoicePlayingId(messageId);
    await audio.play();
    await new Promise<void>((resolve) => {
      audio.onended = () => { URL.revokeObjectURL(url); if (audioRef.current === audio) audioRef.current = null; setVoicePlayingId(null); resolve(); };
      audio.onerror = () => { URL.revokeObjectURL(url); if (audioRef.current === audio) audioRef.current = null; setVoicePlayingId(null); resolve(); };
    });
  }

  const handleListen = useCallback(async (message: KairosMessage) => {
    if (message.role !== "assistant") return;
    if (voicePlayingId === message.id) { stopCurrentAudio(); return; }
    setError(null);
    stopCurrentAudio();
    setVoiceLoadingId(message.id);
    try {
      await playTTS(message.content, message.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Falha ao gerar ou reproduzir audio.", "error");
    } finally {
      setVoiceLoadingId(null);
    }
     
  }, [voicePlayingId, showToast]);

  const sendMessage = useCallback(async (rawText: string, source: MessageSource, opts?: { speak?: boolean }) => {
    const value = rawText.trim();
    if (!value || loading) return;
    if (!activeProjectId) {
      setError("Selecione um projeto antes de iniciar a conversa.");
      return;
    }
    if (!isNewConversation && selectedConversation?.projectId && selectedConversation.projectId!==activeProjectId) {
      setError("A conversa selecionada pertence a outro projeto. Inicie uma nova conversa no projeto atual.");
      return;
    }
    if (!isNewConversation && !selectedConversation?.projectId) {
      setError("Histórico legado sem projeto. Inicie uma nova conversa para falar com o Kairos.");
      return;
    }

    const activeConversationId = conversationId || createConversationId();
    setConversationId(activeConversationId);

    const userMessage: KairosMessage = {
      id: `${Date.now()}-user`,
      conversationId: activeConversationId,
      role: "user",
      content: value,
      specialist: "core",
      createdAt: new Date().toISOString(),
      source,
    };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setLoading(true);
    setIsBusy(true);
    setVoiceState("processando");
    addSessionEvent(setSessionMemory, source === "voice" ? "Mensagem de voz transcrita e adicionada ao histórico." : "Mensagem enviada ao histórico.");

    const responseWarning = window.setTimeout(() => {
      showToast("O Kairos ainda está processando. Aguarde a resposta sem reenviar a solicitação.", "info");
    }, 20000);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          message: value,
          conversationId: activeConversationId,
          selectedSpecialist: "core",
          projectId: activeProjectId,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao processar mensagem.");

      const assistantMessage = { ...(payload?.data?.message as KairosMessage), source };
      setMessages((prev) => [...prev, assistantMessage]);
      setIsNewConversation(false);
      if (activeProjectId) writeLastConversationId(activeProjectId, activeConversationId);
      await refreshConversations();
      addSessionEvent(setSessionMemory, "Resposta operacional gerada para o projeto ativo.");

      const projectMeta = payload?.data?.project as KairosProjectMeta | undefined;
      if (projectMeta?.action === "created" || projectMeta?.action === "reused") {
        if (projectMeta.id) {
          setActiveProjectId(projectMeta.id);
          writeLastConversationId(projectMeta.id, activeConversationId);
        }
        await reloadProjects();
        addSessionEvent(setSessionMemory, `Contexto sincronizado com ${projectMeta.name ?? "o projeto ativo"}.`);
      }

      if (opts?.speak) {
        setVoiceState("respondendo");
        await playTTS(assistantMessage.content, assistantMessage.id);
      }
      setVoiceState("pausado");

      if (continuousMode && opts?.speak) {
        window.setTimeout(() => {
          if (!busyRef.current && voiceStateRef.current !== "erro") void startListening();
        }, 450);
      }
    } catch (err) {
      setVoiceState("erro");
      const messageText = err instanceof Error ? err.message : "Erro inesperado.";
      if (source === "voice") {
        setError(messageText);
      } else {
        showToast(messageText, "error");
      }
      addSessionEvent(setSessionMemory, "Falha ao processar a interação atual.");
    } finally {
      window.clearTimeout(responseWarning);
      setLoading(false);
      setIsBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProjectId, conversationId, continuousMode, isNewConversation, loading, refreshConversations, reloadProjects, selectedConversation, showToast]);

  async function transcribeAudio(blob: Blob): Promise<string> {
    const formData = new FormData();
    formData.append("audio", blob, "voice-input.webm");
    const response = await fetch("/api/voice/transcribe", { method: "POST", headers: getClientAuthHeaders(), body: formData });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.error || "Erro na transcricao de audio.");
    return payload?.data?.transcript?.trim() || "";
  }

  async function processRecordedAudio(blob: Blob) {
    try {
      const transcribed = await transcribeAudio(blob);
      if (!transcribed) throw new Error("Nao foi possivel entender o audio.");
      await sendMessage(transcribed, "voice", { speak: true });
    } catch (err) {
      setVoiceState("erro");
      setError(err instanceof Error ? err.message : "Falha no ciclo de voz.");
    }
  }

  const startListening = useCallback(async () => {
    if (isBusy || voiceState === "ouvindo") return;
    if (!activeProjectId) { setError("Selecione um projeto antes de iniciar a captura de voz."); return; }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream, { mimeType: chooseMimeType() });
      lastSoundAtRef.current = Date.now();
      recordingStartedAtRef.current = Date.now();

      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.fftSize);

      const detectSilence = () => {
        analyser.getByteTimeDomainData(dataArray);
        let sum = 0;
        for (const value of dataArray) { const centered = (value - 128) / 128; sum += centered * centered; }
        const rms = Math.sqrt(sum / dataArray.length);
        if (rms > 0.02) lastSoundAtRef.current = Date.now();
        const now = Date.now();
        const recordingForMs = now - recordingStartedAtRef.current;
        const silenceForMs = now - lastSoundAtRef.current;
        if (recorder.state === "recording" && recordingForMs > 1200 && silenceForMs > 1400) { recorder.stop(); return; }
        silenceFrameRef.current = requestAnimationFrame(detectSilence);
      };

      recorder.ondataavailable = (event) => { if (event.data.size > 0) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        clearVoiceCaptureResources();
        void processRecordedAudio(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      silenceFrameRef.current = requestAnimationFrame(detectSilence);
      setVoiceState("ouvindo");
      addSessionEvent(setSessionMemory, "Microfone ativado para captura de voz.");
    } catch (err) {
      setVoiceState("erro");
      setError(err instanceof Error ? err.message : "Nao foi possivel iniciar o microfone.");
      clearVoiceCaptureResources();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBusy, voiceState, activeProjectId]);

  function pauseListening() {
    if (voiceState === "pausado") { void startListening(); return; }
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    recorder.stop();
    setVoiceState("pausado");
    addSessionEvent(setSessionMemory, "Captura de voz pausada manualmente.");
  }

  function finishSession() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === "recording") recorder.stop();
    clearVoiceCaptureResources();
    stopCurrentAudio();
    setVoiceState("inativo");
    setIsBusy(false);
    addSessionEvent(setSessionMemory, "Sessão de voz encerrada.");
  }

  async function handleTextSubmit() {
    if (!input.trim() || isBusy || loading) return;
    await sendMessage(input, "text");
  }

  function resetFieldErrors() {
    setDecisionTitleError(null);
    setRiskTitleError(null);
    setKnowledgeTitleError(null);
    setKnowledgeContentError(null);
  }

  function openSaveDialog(kind: SaveKind, message: KairosMessage) {
    resetFieldErrors();
    if (kind === "decision") {
      setDecisionForm({ title: getSuggestedTitle(message.content, kind), context: "", reason: getDecisionExcerpt(message.content), impact: "", artifactId: "" });
    } else if (kind === "risk") {
      const parsed = parseRiskDrafts(message.content);
      setRiskDrafts(parsed);
      setRiskForm({ title: parsed.length ? "" : getSuggestedTitle(message.content, kind), impact: "", probability: "", mitigation: "", owner: "" });
    } else if (kind === "knowledge") {
      setKnowledgeForm({ title: getSuggestedTitle(message.content, kind), category: "registro do Kairos", content: message.content });
    } else if(kind==="meeting"){
      setMeetingForm({title:"Reunião de acompanhamento",heldAt:new Date().toISOString().slice(0,16),participants:"",objective:"",summary:message.content,advances:"",decisions:"",commitments:"",pendingItems:"",risks:"",nextFollowUp:"",sourceArtifactId:""});
    } else if(kind==="story"){
      setStoryForm({title:"",description:message.content.slice(0,7000),acceptanceCriteria:"",featureId:"",sprintId:"",responsible:"",priority:"media",startDate:"",dueDate:""});
    } else if(kind==="story-task"){
      setStoryTaskForm({storyId:"",title:"",description:message.content.slice(0,7000),responsible:""});
    } else {
      setTaskDrafts(getTaskDrafts(message.content));
      setTaskForm({ columnKey: "todo", priority: "media", dueDate: "" });
    }
    if(["story","story-task"].includes(kind)&&activeProjectId){
      void (async()=>{
        try{
          const headers=getClientAuthHeaders();
          const key=encodeURIComponent(activeProjectId);
          const [backlog,projects,members]=await Promise.all([
            fetch("/api/scrum/backlog-items?projectId="+key,{headers,cache:"no-store"}),
            fetch("/api/scrum?projectId="+key,{headers,cache:"no-store"}),
            fetch("/api/scrum/project-members?projectId="+key,{headers,cache:"no-store"})
          ]);
          const stories=await fetch("/api/scrum/stories?projectId="+key,{headers,cache:"no-store"});
          if(!backlog.ok||!projects.ok||!members.ok||!stories.ok)throw Error("Seletores de Scrum indisponíveis");
          const [b,p,m,t]=await Promise.all([backlog.json(),projects.json(),members.json(),stories.json()]);
          setScrumChoices({
            features:(b.data||[]).filter((x:{item_type:string})=>x.item_type==="feature").map((x:{id:string;title:string})=>({id:x.id,title:x.title})),
            sprints:(p.data?.sprints||[]).filter((x:{status:string})=>x.status!=="closed"),
            stories:(t.data?.stories||[]).filter((x:{workflow_stage:string})=>x.workflow_stage!=="closed"),
            members:m.data||[]
          });
        }catch{setScrumChoices({features:[],sprints:[],stories:[],members:[]});showToast("Não foi possível carregar as opções de Scrum do projeto.","error")}
      })();
    }
    setSaveDialog({ kind, message });
  }

  function openDirectionPicker(message: KairosMessage) {
    resetFieldErrors();
    setSaveDialog({ kind: "choose", message });
  }

  function closeSaveDialog() { setSaveDialog(null); }

  async function handleSaveDecision() {
    if (!saveDialog || saveDialog.kind !== "decision" || !activeProjectId) return;
    if (!decisionForm.title.trim()) { setDecisionTitleError("Informe o titulo da decisao."); return; }
    if (!decisionForm.reason.trim()) { showToast("Informe apenas a decisão específica, sem copiar o relatório completo.", "error"); return; }
    setDecisionTitleError(null);
    setDecisionLoadingId(saveDialog.message.id);
    try {
      const response = await fetch("/api/decisions", {
        method: "POST",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          title: decisionForm.title.trim(),
          context: decisionForm.context.trim(),
          reason: decisionForm.reason.trim(),
          impact: decisionForm.impact.trim() || `Registrada via Kairos (${saveDialog.message.specialist})`,
          status: "aberta",
          projectId: activeProjectId,
          conversationId,
          artifactId: decisionForm.artifactId.trim() || null,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao salvar decisao.");
      setDecisionSavedIds((prev) => ({ ...prev, [saveDialog.message.id]: true }));
      setSaveDialog(null);
      showToast("Decisao registrada no projeto.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Falha ao salvar decisao.", "error");
    } finally {
      setDecisionLoadingId(null);
    }
  }

  async function handleSaveRisk() {
    if (!saveDialog || saveDialog.kind !== "risk" || !activeProjectId || riskLoadingId) return;
    const records = riskDrafts.length
      ? riskDrafts.filter(x=>x.selected).map(x=>({title:x.title.trim(),impact:(x.impact??x.description).trim(),probability:(x.probability??"").trim(),mitigation:(x.mitigation??"").trim(),owner:(x.owner??"").trim()}))
      : [{title:riskForm.title.trim(),impact:riskForm.impact.trim(),probability:riskForm.probability.trim(),mitigation:riskForm.mitigation.trim(),owner:riskForm.owner.trim()}];
    if (!records.length || records.some(x=>!x.title)){setRiskTitleError("Selecione ao menos um risco e preencha todos os títulos selecionados.");return;}
    const normalize=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase().replace(/\s+/g," ");
    if(new Set(records.map(x=>normalize(x.title))).size!==records.length){setRiskTitleError("Há títulos duplicados na seleção. Revise antes de cadastrar.");return;}
    setRiskTitleError(null);
    setRiskLoadingId(saveDialog.message.id);
    let created=0,duplicates=0;
    const projectId=activeProjectId;
    const endpoint="/api/projects/"+encodeURIComponent(projectId)+"/risks";
    try {
      const existingResponse=await fetch(endpoint,{headers:getClientAuthHeaders(),cache:"no-store"});
      if(!existingResponse.ok)throw Error("Não foi possível verificar riscos existentes.");
      const existing=await existingResponse.json();
      if(!Array.isArray(existing.data))throw Error("Lista de riscos indisponível.");
      const titles=new Set<string>(existing.data.map((r:{title:string})=>normalize(r.title)));
      for (const risk of records) {
        if(titles.has(normalize(risk.title))){duplicates++;setRiskDrafts(prev=>prev.map(item=>normalize(item.title)===normalize(risk.title)?{...item,selected:false}:item));continue;}
        const response=await fetch(endpoint,{method:"POST",headers:getClientAuthHeaders({"Content-Type":"application/json"}),body:JSON.stringify({...risk,status:"aberto"})});
        const payload=await response.json();
        if(!response.ok)throw Error(payload?.error||"Falha ao criar risco.");
        created++;titles.add(normalize(risk.title));
        setRiskDrafts(prev=>prev.map(item=>normalize(item.title)===normalize(risk.title)?{...item,selected:false}:item));
      }
      setRiskSavedIds(prev=>({...prev,[saveDialog.message.id]:true}));
      setSaveDialog(null);
      showToast(created+" risco(s) cadastrado(s); "+duplicates+" já existente(s), sem duplicação.","success");
    } catch(error) {
      showToast(created+" cadastrado(s), "+duplicates+" já existente(s). "+(error instanceof Error?error.message:"Falha no registro.")+" Revise os itens restantes antes de tentar novamente.","error");
    } finally {setRiskLoadingId(null);}
  }

  async function handleSaveKnowledge() {
    if (!saveDialog || saveDialog.kind !== "knowledge" || !activeProjectId) return;
    const titleMissing = !knowledgeForm.title.trim();
    const contentMissing = !knowledgeForm.content.trim();
    if (titleMissing || contentMissing) {
      setKnowledgeTitleError(titleMissing ? "Informe um titulo." : null);
      setKnowledgeContentError(contentMissing ? "Informe o conteudo que sera guardado." : null);
      return;
    }
    setKnowledgeTitleError(null);
    setKnowledgeContentError(null);
    setKnowledgeLoadingId(saveDialog.message.id);
    try {
      const response = await fetch("/api/knowledge", {
        method: "POST",
        headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          title: knowledgeForm.title.trim(),
          category: knowledgeForm.category.trim() || "registro do Kairos",
          content: knowledgeForm.content.trim(),
          source: "kairos_core",
          projectId: activeProjectId,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Erro ao guardar conhecimento.");
      setKnowledgeSavedIds((prev) => ({ ...prev, [saveDialog.message.id]: true }));
      setSaveDialog(null);
      showToast("Conhecimento guardado no projeto.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Falha ao guardar conhecimento.", "error");
    } finally {
      setKnowledgeLoadingId(null);
    }
  }

  async function handleSaveTask() {
    if (!saveDialog || saveDialog.kind !== "task" || !activeProjectId) return;
    const selectedTasks = taskDrafts.filter((task) => task.selected && task.title.trim());
    if (selectedTasks.length === 0) { showToast("Selecione ao menos uma atividade com titulo.", "error"); return; }
    setTaskLoadingId(saveDialog.message.id);
    try {
      // Check the existing authorized board before creating any card. If the
      // check fails, fail closed rather than risk duplicating a prior action.
      const boardResponse=await fetch(`/api/projects/${activeProjectId}/tasks`,{headers:getClientAuthHeaders(),cache:"no-store"});
      if(!boardResponse.ok)throw new Error("Não foi possível verificar atividades existentes.");
      const boardPayload=await boardResponse.json();
      const titles=new Set<string>((boardPayload.data?.columns??[]).flatMap((col:{cards:Array<{title:string}>})=>col.cards.map(card=>card.title.trim().toLocaleLowerCase("pt-BR"))));
      const duplicate=selectedTasks.find(task=>titles.has(task.title.trim().toLocaleLowerCase("pt-BR")));
      if(duplicate)throw new Error("Já existe uma atividade com este título no projeto: "+duplicate.title+". Revise antes de salvar.");
      for (const task of selectedTasks) {
        const response = await fetch(`/api/projects/${activeProjectId}/tasks`, {
          method: "POST",
          headers: getClientAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            title: task.title.trim(),
            description: task.description.trim(),
            columnKey: taskForm.columnKey,
            priority: taskForm.priority,
            dueDate: taskForm.dueDate || null,
          }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload?.error || "Erro ao criar atividade no Kanban.");
      }
      setSaveDialog(null);
      showToast(selectedTasks.length === 1 ? "Atividade criada no Kanban." : `${selectedTasks.length} atividades criadas no Kanban.`, "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Falha ao criar atividade no Kanban.", "error");
    } finally {
      setTaskLoadingId(null);
    }
  }

  async function handleSaveStructuredDestination(){
    if(!saveDialog||!activeProjectId||destinationLoadingId)return;
    const kind=saveDialog.kind;
    if(kind!=="meeting"&&kind!=="story"&&kind!=="story-task")return;
    setDestinationLoadingId(saveDialog.message.id);
    try{
      const headers=getClientAuthHeaders({"Content-Type":"application/json"});
      const key=encodeURIComponent(activeProjectId);
      let endpoint="",body:Record<string,unknown>={};
      if(kind==="meeting"){
        if(!meetingForm.title.trim()||!meetingForm.heldAt)throw Error("Título e data da reunião são obrigatórios.");
        endpoint="/api/projects/"+key+"/meetings";
        body={...meetingForm,heldAt:new Date(meetingForm.heldAt).toISOString(),
          nextFollowUp:meetingForm.nextFollowUp?new Date(meetingForm.nextFollowUp).toISOString():null,
          sourceConversationId:conversationId};
      }else if(kind==="story"){
        if(!storyForm.title.trim())throw Error("Informe o título da US.");
        endpoint="/api/scrum/stories";
        const response=await fetch(endpoint+"?projectId="+key,{headers,cache:"no-store"});
        if(!response.ok)throw Error("Não foi possível verificar US existentes.");
        const result=await response.json();
        if((result.data?.stories||[]).some((st:{title:string})=>st.title.trim().toLocaleLowerCase("pt-BR")===storyForm.title.trim().toLocaleLowerCase("pt-BR")))
          throw Error("Já existe uma US com esse título neste projeto. Revise antes de salvar.");
        body={action:"create",fromKairos:true,projectId:activeProjectId,title:storyForm.title.trim(),
          description:storyForm.description,acceptanceCriteria:storyForm.acceptanceCriteria,
          featureId:storyForm.featureId||null,sprintId:storyForm.sprintId||null,
          responsible:storyForm.responsible,priority:storyForm.priority,
          startDate:storyForm.startDate||null,dueDate:storyForm.dueDate||null,
          stage:"new"};
      }else{
        if(!storyTaskForm.storyId||!storyTaskForm.title.trim())throw Error("Selecione a US e informe a Task.");
        endpoint="/api/scrum/backlog-items";
        const response=await fetch(endpoint+"?projectId="+key,{headers,cache:"no-store"});
        if(!response.ok)throw Error("Não foi possível verificar as Tasks existentes.");
        const result=await response.json();
        if((result.data||[]).some((t:{item_type:string;story_id:string;title:string})=>t.item_type==="task"&&t.story_id===storyTaskForm.storyId&&t.title.trim().toLocaleLowerCase("pt-BR")===storyTaskForm.title.trim().toLocaleLowerCase("pt-BR")))
          throw Error("Já existe uma Task com esse título nessa US.");
        body={action:"create",fromKairos:true,projectId:activeProjectId,itemType:"task",
          storyId:storyTaskForm.storyId,title:storyTaskForm.title.trim(),
          description:storyTaskForm.description,responsible:storyTaskForm.responsible,
          state:"todo"};
      }
      const res=await fetch(endpoint,{method:"POST",headers,body:JSON.stringify(body)});
      const parsed=await res.json().catch(()=>({}));
      if(!res.ok)throw Error(parsed.error||"Não foi possível registrar.");
      setSaveDialog(null);
      showToast(kind==="meeting"?"Reunião registrada.":kind==="story"?"US criada no Backlog.":"Task criada na US existente.","success");
    }catch(e){showToast(e instanceof Error?e.message:"Não foi possível concluir o encaminhamento.","error")}
    finally{setDestinationLoadingId(null)}
  }

  return {
    // auth / bootstrap
    auth, canLoadWorkspace, loadingHistory,
    // conversation
    conversationId, isNewConversation, messages, hasMessages, conversations, selectedConversation,
    startNewConversation, selectConversation,
    // projects
    projects, activeProjectId, selectedProject, activeProject, activateProject, canSend,
    icebreakers,
    // text input
    input, setInput, handleTextSubmit, loading,
    // errors
    error, setError,
    // voice
    voiceState, voiceUiState, isBusy, continuousMode, setContinuousMode, sessionMemory,
    startListening, pauseListening, finishSession,
    // tts
    voiceLoadingId, voicePlayingId, handleListen,
    // save flow
    saveDialog, openSaveDialog, openDirectionPicker, closeSaveDialog,
    decisionForm, setDecisionForm, decisionTitleError, decisionLoadingId, decisionSavedIds, handleSaveDecision,
    riskForm, setRiskForm, riskDrafts, setRiskDrafts, riskTitleError, riskLoadingId, riskSavedIds, handleSaveRisk,
    knowledgeForm, setKnowledgeForm, knowledgeTitleError, knowledgeContentError, knowledgeLoadingId, knowledgeSavedIds, handleSaveKnowledge,
    taskDrafts, setTaskDrafts, taskForm, setTaskForm, taskLoadingId, handleSaveTask,
    meetingForm,setMeetingForm,storyForm,setStoryForm,storyTaskForm,setStoryTaskForm,scrumChoices,destinationLoadingId,handleSaveStructuredDestination,
    // clearing field errors on edit
    setDecisionTitleError, setRiskTitleError, setKnowledgeTitleError, setKnowledgeContentError,
    // send
    sendMessage,
  };
}

export type KairosCore = ReturnType<typeof useKairosCore>;
