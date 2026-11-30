"use client";

import Link from "next/link";
import {managementStatus,type ManagementStatus} from "@/lib/projects/project-health";
import { useEffect, useMemo, useState } from "react";
import { getClientAuthHeaders } from "@/lib/client-auth";
import { useKairosAuth } from "@/components/auth/kairos-auth-provider";

type Project = {
  id: string;
  name: string;
  status: string;
  clientName: string | null;
  objective?: string;
  context?: string;
  createdAt: string;
};
type Task = {
  id: string;
  title: string;
  priority: "baixa" | "media" | "alta" | "critica";
  status: "aberta" | "em_andamento" | "concluida";
  columnKey: "todo" | "doing" | "done";
  dueDate?: string | null;
  responsible?: string | null;
};
type Board = { columns: Array<{ cards: Task[] }> };
type Risk = { id: string; title: string; impact?: string | null; probability?: string | null; status: "aberto" | "em_mitigacao" | "mitigado" | "encerrado" };
type SprintPlan = {id:string;name:string;start_date:string;end_date:string;status:string};
type Detail = { sprints?: SprintPlan[]; sprintError?: boolean; board: Board | null; risks: Risk[]; tasksError: boolean; risksError: boolean };
type ProjectAttention = { project: Project; task: Task; days: number };
const managementTone: Record<ManagementStatus, string> = {
  "Indisponível": "bg-(--bg-muted) text-(--text-secondary)",
  "Sem planejamento": "bg-(--bg-muted) text-(--text-secondary)",
  "Avaliação incompleta": "bg-(--bg-muted) text-(--text-secondary)",
  "Crítico": "bg-(--danger-soft) text-(--danger)",
  "Atenção": "bg-(--warning-soft) text-(--warning)",
  "Em dia": "bg-(--success-soft) text-(--success)",
};

const isOpen = (task: Task) => task.columnKey !== "done" && task.status !== "concluida";
const openRisk = (risk: Risk) => risk.status === "aberto" || risk.status === "em_mitigacao";
const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const dueKey = (value: string | null | undefined) => {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return match?.[1] ?? null;
};
const daysUntil = (due: string, today: string) => Math.round((Date.parse(due + "T12:00:00Z") - Date.parse(today + "T12:00:00Z")) / 86400000);
const plural = (count: number, singular: string, multiple: string) => count === 1 ? singular : multiple;

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
}
function firstName(value?: string | null) {
  const name = value?.trim() ?? "";
  if (!name || name.includes("@")) return "";
  return name.split(/\s+/)[0];
}

function Metric({ label, value, detail, warning = false }: { label: string; value: number | string; detail: string; warning?: boolean }) {
  return <article className="rounded-xl border border-(--border) bg-(--bg-surface) p-4">
    <p className="text-[11px] uppercase tracking-[0.05em] text-(--text-secondary)">{label}</p>
    <p className={["mt-3 text-[28px] font-medium", warning ? "text-(--danger)" : "text-(--text-primary)"].join(" ")}>{value}</p>
    <p className="mt-1 text-[13px] text-(--text-tertiary)">{detail}</p>
  </article>;
}

export default function HomePage() {
  const auth = useKairosAuth();
  const canLoad = !auth.loading && (!auth.required || Boolean(auth.user));
  const [projects, setProjects] = useState<Project[]>([]);
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [canCreate, setCanCreate] = useState(false);
  const [profileName, setProfileName] = useState<string | null>(null);
  const [portfolioFilter, setPortfolioFilter] = useState("");
  const [healthFilter, setHealthFilter] = useState("");
  const [referenceDate, setReferenceDate] = useState(() => dateKey(new Date()));

  useEffect(() => {
    if (!canLoad || !auth.user) return;
    let live = true;
    void (async () => {
      try {
        const response = await fetch("/api/auth/profile", {
          headers: getClientAuthHeaders(),
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!response.ok) return;
        const payload = await response.json();
        if (live) setProfileName(typeof payload?.data?.displayName === "string" ? payload.data.displayName : null);
      } catch {
        // A missing profile must not expose an email prefix as a display name.
      }
    })();
    return () => { live = false; };
  }, [canLoad, auth.user?.id]);

  useEffect(() => {
    if (!canLoad) { setCanCreate(false); return; }
    let live = true;
    void (async () => {
      try {
        const res = await fetch("/api/organizations/mine", { headers: getClientAuthHeaders(), cache: "no-store", credentials: "same-origin" });
        const payload = await res.json().catch(() => ({}));
        const members = Array.isArray(payload?.data) ? payload.data : [];
        if (live) setCanCreate(res.ok && members.some((m: { role?: string }) => ["owner", "admin", "manager"].includes(m.role || "")));
      } catch { if (live) setCanCreate(false); }
    })();
    return () => { live = false; };
  }, [canLoad]);

  useEffect(() => {
    if (!canLoad) return;
    let live = true;
    void (async () => {
      setLoading(true);
      setError(null);
      setDenied(false);
      setProjects([]);
      setDetails({});
      setReferenceDate(dateKey(new Date()));
      try {
        const response = await fetch("/api/projects", { headers: getClientAuthHeaders(), cache: "no-store", credentials: "same-origin" });
        const payload = await response.json().catch(() => ({}));
        if (response.status === 401 || response.status === 403) {
          if (live) setDenied(true);
          throw new Error("Acesso operacional não autorizado.");
        }
        if (!response.ok || !Array.isArray(payload?.data)) throw new Error(payload?.error || "Não foi possível carregar projetos.");
        const listed = payload.data as Project[];
        if (!live) return;
        setProjects(listed);
        const active = listed.filter(p => p.status === "ativo");
        // Only load the projects that the authorized projects endpoint returned.
        // Project-specific APIs independently enforce tenant and membership permissions.
        const entries = await Promise.all(active.map(async project => {
          const endpoints = [
            "/api/projects/" + encodeURIComponent(project.id) + "/tasks",
            "/api/projects/" + encodeURIComponent(project.id) + "/risks",
            "/api/scrum?projectId=" + encodeURIComponent(project.id),
          ];
          const responses = await Promise.allSettled(endpoints.map(url =>
            fetch(url, { headers: getClientAuthHeaders(), cache: "no-store", credentials: "same-origin" })
          ));
          const parsed = await Promise.all(responses.map(async result => {
            if (result.status !== "fulfilled" || !result.value.ok) return { ok: false, data: null };
            const json = await result.value.json().catch(() => null);
            return { ok: Boolean(json && "data" in json), data: json?.data ?? null };
          }));
          const board = parsed[0].ok && parsed[0].data?.columns ? parsed[0].data as Board : null;
          const risks = parsed[1].ok && Array.isArray(parsed[1].data) ? parsed[1].data as Risk[] : [];
          return [project.id, { board, risks, tasksError: !board, risksError: !parsed[1].ok || !Array.isArray(parsed[1].data), sprints: Array.isArray(parsed[2]?.data?.sprints)?parsed[2].data.sprints as SprintPlan[]:[], sprintError: !parsed[2]?.ok || !Array.isArray(parsed[2]?.data?.sprints) }] as const;
        }));
        if (live) setDetails(Object.fromEntries(entries));
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : "Falha ao carregar o Dashboard.");
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [canLoad]);

  const active = useMemo(() => projects.filter(p => p.status === "ativo"), [projects]);
  const unavailable = active.some(p => !details[p.id] || details[p.id].tasksError || details[p.id].risksError);
  const analysis = useMemo(() => {
    let risky = 0;
    let overdue = 0;
    let dueSoon = 0;
    const attention: ProjectAttention[] = [];
    const summaries = active.map(project => {
      const detail = details[project.id];
      const cards = detail?.board?.columns.flatMap(col => col.cards) ?? [];
      const openRisks = detail?.risks.filter(openRisk).length ?? 0;
      const open = cards.filter(isOpen);
      const delayed = open.filter(task => {
        const due = dueKey(task.dueDate);
        return due !== null && due < referenceDate;
      });
      const soon = open.filter(task => {
        const due = dueKey(task.dueDate);
        return due !== null && due >= referenceDate && daysUntil(due, referenceDate) <= 7;
      });
      risky += openRisks > 0 ? 1 : 0;
      overdue += delayed.length;
      dueSoon += soon.length;
      for (const task of [...delayed, ...soon]) {
        const due = dueKey(task.dueDate);
        if (due) attention.push({ project, task, days: daysUntil(due, referenceDate) });
      }
      const unassigned = open.filter(task => !task.responsible?.trim()).length;
      const incomplete = !detail || detail.tasksError || detail.risksError;
      const health = managementStatus({ incomplete, total: cards.length, delayed: delayed.length, soon: soon.length, risks: detail?.risks ?? [], unassigned, undated:open.filter(t=>!dueKey(t.dueDate)).length });
      return { project, risks: openRisks, delayed: delayed.length, soon: soon.length, open: open.length, unassigned, incomplete, health, total: cards.length, completed: cards.length - open.length, tasksError: !detail || detail.tasksError, risksError: !detail || detail.risksError, nextDue: open.map(t => dueKey(t.dueDate)).filter((d): d is string => d !== null).sort()[0] ?? null };
    });
    attention.sort((a,b) => a.days - b.days);
    return { risky, overdue, dueSoon, attention: attention.slice(0, 6), summaries };
  }, [active, details, referenceDate]);

  if (denied) return <section role="alert" className="rounded-xl border border-(--border) bg-(--bg-surface) p-6">
    <h2 className="text-xl font-semibold">Acesso operacional ainda não confirmado</h2>
    <p className="mt-3 text-sm">Sua identidade foi autenticada, mas a autorização para acessar os dados da empresa não foi confirmada. Consulte os vínculos locais e o Access Management Service.</p>
  </section>;

  const visible = analysis.summaries.filter(({project,health}) => (!healthFilter || health === healthFilter) && (project.name + " " + (project.clientName || "")).toLocaleLowerCase().includes(portfolioFilter.toLocaleLowerCase()));
  const healthCounts = (["Em dia","Atenção","Crítico","Sem planejamento","Avaliação incompleta","Indisponível"] as ManagementStatus[]).map(label=>({label,count:analysis.summaries.filter(p=>p.health===label).length}));
  const clientsCount = Object.entries(active.reduce<Record<string,number>>((acc,p)=>{const name=p.clientName||"Sem cliente";acc[name]=(acc[name]||0)+1;return acc},{})).sort((a,b)=>b[1]-a[1]);
  const plans=active.flatMap(p=>(details[p.id]?.sprints??[]).filter(s=>/^\d{4}-\d{2}-\d{2}$/.test(s.start_date)&&/^\d{4}-\d{2}-\d{2}$/.test(s.end_date)&&s.end_date>=s.start_date));
  const dates=plans.flatMap(p=>[p.start_date,p.end_date]).sort();
  const start=dates[0]??"",end=dates[dates.length-1]??"";
  const span=start&&end?Math.max(1,daysUntil(end,start)+1):1;
  let offset=0;
  const ring=healthCounts.map(h=>{const color=h.label==="Em dia"?"#15966c":h.label==="Atenção"?"#f59e0b":h.label==="Crítico"?"#dc2626":"#94a3b8";const from=offset;offset+=active.length?h.count/active.length*100:0;return color+" "+from+"% "+offset+"%"}).join(",");
  return <section className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-(--border) bg-(--bg-surface) p-4">
      <div><p className="text-xs font-medium text-(--text-secondary)">Visão geral da empresa</p>
      <h1 className="mt-1 text-2xl font-medium">{greeting()}{firstName(profileName || auth.user?.user_metadata?.full_name || auth.user?.user_metadata?.name) ? ", " + firstName(profileName || auth.user?.user_metadata?.full_name || auth.user?.user_metadata?.name) : ""}</h1>
      <p className="mt-1 text-sm text-(--text-secondary)">Acompanhe o portfólio e identifique onde atuar.</p></div>
      <div className="flex flex-wrap gap-2">
        {canCreate && <Link href="/projects?tab=project" className="workspace-button-primary">Criar projeto</Link>}
        {canCreate && <Link href="/clients" className="workspace-button-secondary">Criar cliente</Link>}
        <Link href="/voice" className="workspace-button-secondary">Voice Room</Link>
      </div>
    </header>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label="Riscos em aberto" value={loading || error || unavailable ? "–" : analysis.summaries.reduce((n,p)=>n+p.risks,0)} detail="Nos projetos ativos" />
      <Metric label="Ativos" value={loading || error ? "–" : active.length} detail="Projetos em operação" />
      <Metric label="Com riscos abertos" value={loading || error || unavailable ? "–" : analysis.risky} detail="Projetos com riscos abertos" warning={!unavailable && analysis.risky>0}/>
      <Metric label="Tarefas atrasadas" value={loading || error || unavailable ? "–" : analysis.overdue} detail="Atividades vencidas" warning={!unavailable && analysis.overdue>0}/>
    </div>
    {error && <p role="alert" className="workspace-card p-3 text-sm text-(--danger)">{error}</p>}
    {!loading && unavailable && !error && <p role="status" className="workspace-card p-3 text-sm text-(--warning)">Dados parciais. Indicadores indisponíveis não são considerados zero.</p>}
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2.3fr)_minmax(280px,1fr)]">
      <article className="workspace-card min-w-0 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-medium">Visão geral dos projetos</h2><p className="text-xs text-(--text-secondary)">Projetos ativos · progresso das atividades</p></div><Link href="/projects" className="workspace-button-secondary">Gerenciar projetos</Link></div>
        <div className="my-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_190px]"><input aria-label="Buscar projeto ou cliente" placeholder="Buscar projeto ou cliente" value={portfolioFilter} onChange={e=>setPortfolioFilter(e.target.value)} className="workspace-input min-w-0 flex-1"/><select aria-label="Filtrar saúde" value={healthFilter} onChange={e=>setHealthFilter(e.target.value)} className="workspace-select"><option value="">Toda a saúde</option>{healthCounts.map(h=><option key={h.label}>{h.label}</option>)}</select></div>
        {loading ? <p className="py-6 text-sm">Carregando projetos...</p> : !visible.length ? <p className="py-6 text-sm text-(--text-secondary)">Nenhum projeto ativo corresponde à seleção.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-(--border) text-xs text-(--text-secondary)"><tr>{["Projeto / cliente","Saúde","Progresso","Riscos","Próximo prazo"].map(h=><th key={h} scope="col" className="px-2 py-3 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-(--border)">{visible.map(p=>{const progress=p.tasksError||!p.total?null:Math.round(p.completed*100/p.total);return <tr key={p.project.id} className="hover:bg-(--bg-muted)"><td className="min-w-[190px] px-2 py-4"><Link href={"/projects?projectId="+encodeURIComponent(p.project.id)} className="font-medium hover:underline">{p.project.name}</Link><p className="mt-1 text-xs text-(--text-secondary)">{p.project.clientName||"Sem cliente"}</p></td><td className="px-2 py-4"><span className={"inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs "+managementTone[p.health]}>{p.health}</span></td><td className="min-w-[100px] px-2 py-4">{progress===null?<span className="text-xs text-(--text-secondary)">–</span>:<><div className="flex items-center gap-2"><div role="progressbar" aria-label={"Progresso de atividades de "+p.project.name} aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="h-2 w-20 overflow-hidden rounded-full bg-(--bg-muted)"><div className="h-full rounded-full bg-blue-600" style={{width:progress+"%"}}/></div><span className="tabular-nums">{progress}%</span></div><p className="mt-1 text-xs text-(--text-secondary)">{p.completed}/{p.total} atividades</p></>}</td><td className="px-2 py-4 tabular-nums">{p.risksError?"–":p.risks}</td><td className="whitespace-nowrap px-2 py-4 tabular-nums text-(--text-secondary)">{p.tasksError?"–":p.nextDue?p.nextDue.split("-").reverse().join("/"):"Sem prazo"}</td></tr>})}</tbody></table></div>}
        <p className="mt-3 text-xs text-(--text-secondary)">Progresso = atividades concluídas / cadastradas. Não equivale ao avanço físico do escopo.</p>
      </article>
      <div className="grid gap-3">
        <article className="workspace-card p-4"><h2 className="text-base font-medium">Saúde do portfólio</h2><p className="mt-1 text-xs text-(--text-secondary)">Classificação dos projetos ativos</p>
        <div className="mt-3 flex items-center justify-center"><div role="img" aria-label="Distribuição da saúde dos projetos ativos" className="grid h-24 w-24 place-items-center rounded-full" style={{background:active.length&&!loading&&!error?"conic-gradient("+ring+")":"var(--bg-muted)"}}><div className="grid h-[72px] w-[72px] place-content-center rounded-full bg-(--bg-surface) text-center"><strong className="text-2xl tabular-nums">{loading||error?"–":active.length}</strong><span className="text-xs text-(--text-secondary)">Projetos</span></div></div></div><div className="mt-4 space-y-2">{healthCounts.map(h=><button key={h.label} type="button" aria-pressed={healthFilter===h.label} onClick={()=>setHealthFilter(healthFilter===h.label?"":h.label)} className="block w-full text-left hover:bg-(--bg-muted)"><div className="mb-1 flex justify-between gap-2 text-sm"><span>{h.label}</span><span className="tabular-nums">{loading?"–":h.count}</span></div><div className="h-2 overflow-hidden rounded-full bg-(--bg-muted)"><div className={"h-full rounded-full "+(h.label==="Em dia"?"bg-emerald-500":h.label==="Crítico"?"bg-red-500":h.label==="Atenção"?"bg-amber-500":"bg-slate-400")} style={{width:active.length?h.count*100/active.length+"%":"0%"}}/></div></button>)}</div></article>
        <article className="workspace-card p-4"><h2 className="text-base font-medium">Próximos 7 dias</h2><p className="mt-2 text-3xl tabular-nums">{loading||error||unavailable?"–":analysis.dueSoon}</p><p className="text-xs text-(--text-secondary)">Atividades abertas com vencimento</p><Link href="/activities" className="mt-3 inline-block text-sm text-(--accent)">Ver atividades</Link></article>
      </div>
    </div>
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.3fr)]">
      <article className="workspace-card p-4"><h2 className="text-base font-medium">Projetos por cliente</h2><div className="mt-3 space-y-3">{clientsCount.map(([name,count])=><div key={name}><div className="flex justify-between gap-2 text-sm"><span>{name}</span><span>{count}</span></div><div className="mt-1 h-2 rounded-full bg-(--bg-muted)"><div className="h-full rounded-full bg-(--accent)" style={{width:count/Math.max(active.length,1)*100+"%"}}/></div></div>)}{!clientsCount.length&&<p className="text-sm text-(--text-secondary)">Sem projetos ativos.</p>}</div></article>
      <article className="workspace-card min-w-0 p-4"><h2 className="text-base font-medium">Roadmap de Sprints</h2><p className="mt-1 text-xs text-(--text-secondary)">Datas registradas no Scrum. Não representam a linha de base do projeto.</p>
      {start&&<div className="mt-3 flex justify-between text-xs text-(--text-secondary)">{Array.from({length:5},(_,i)=>new Date(Date.parse(start+"T12:00:00Z")+Math.round((span-1)*i/4)*86400000).toLocaleDateString("pt-BR",{day:"2-digit",month:"short",year:"2-digit",timeZone:"UTC"})).map((label,i)=><span key={i}>{label}</span>)}</div>}
      <div className="mt-3 space-y-2">{active.map(p=>{const list=(details[p.id]?.sprints??[]).filter(s=>plans.includes(s));return <details key={p.id} className="rounded-lg border border-(--border) p-2" open={list.length>0?undefined:false}><summary className="cursor-pointer text-sm font-medium">{p.name} <span className="text-xs text-(--text-secondary)">· {loading?"Carregando":details[p.id]?.sprintError?"Indisponível":list.length?list.length+" Sprints":"Sem Sprints com datas"}</span><div className="relative mt-2 h-5 rounded bg-(--bg-muted)">{list.map(s=><span key={s.id} title={s.name+" · "+s.start_date+" a "+s.end_date} className="absolute h-full rounded border border-white bg-blue-600" style={{left:daysUntil(s.start_date,start)/span*100+"%",width:(daysUntil(s.end_date,s.start_date)+1)/span*100+"%"}}/>)}</div></summary>{list.map(s=><div key={s.id} className="mt-2 grid gap-1 sm:grid-cols-[minmax(100px,1fr)_2fr]"><Link href={"/scrum?projectId="+encodeURIComponent(p.id)+"&sprintId="+encodeURIComponent(s.id)} className="truncate text-xs hover:underline" title={s.name}>{s.name}</Link><div className="relative h-5 rounded bg-(--bg-muted)" title={s.start_date+" a "+s.end_date}><div className="absolute h-full rounded bg-(--accent)" style={{left:daysUntil(s.start_date,start)/span*100+"%",width:(daysUntil(s.end_date,s.start_date)+1)/span*100+"%"}}/></div></div>)}</details>})}</div>
      </article>
    </div>
    <article className="workspace-card p-4"><div className="flex items-center justify-between gap-2"><h2 className="text-lg font-medium">Pendências prioritárias</h2><Link href="/activities" className="workspace-button-secondary">Abrir Kanban</Link></div>
      {loading?<p className="mt-3 text-sm">Consultando atividades...</p>:analysis.attention.length?<div className="mt-3 divide-y divide-(--border)">{analysis.attention.map(({project,task,days})=><div key={project.id+":"+task.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="text-sm font-medium">{task.title}</p><p className="text-xs text-(--text-secondary)">{project.name}</p></div><span className={days<0?"text-sm text-(--danger)":"text-sm text-(--text-secondary)"}>{days<0?"Atrasada há "+Math.abs(days)+" dia(s)":days===0?"Vence hoje":"Vence em "+days+" dia(s)"}</span></div>)}</div>:<p className="mt-3 text-sm text-(--text-secondary)">{unavailable?"Não foi possível verificar todas as pendências.":"Nenhuma atividade vencida ou com prazo nos próximos 7 dias."}</p>}
    </article>
    <nav aria-label="Acessos operacionais" className="flex flex-wrap gap-2">{[{href:"/projects",title:"Projetos e artefatos"},{href:"/clients",title:"Clientes"},{href:"/scrum",title:"Scrum"},{href:"/activities",title:"Atividades"},{href:"/decisions",title:"Decisões"}].map(a=><Link key={a.href} href={a.href} className="workspace-button-secondary">{a.title}</Link>)}</nav>
  </section>;
}
