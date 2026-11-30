"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {ActionIcon} from "@/components/ui/action-icon";
import { useKairosAuth } from "@/components/auth/kairos-auth-provider";
import { TaskAlerts } from "@/components/notifications/task-alerts";
import { getClientAuthHeaders } from "@/lib/client-auth";

const PAGE_TITLES: Record<string, string> = {
  "/": "Inicio", "/planning": "Prospect", "/decisions": "Decisões dos projetos", "/operational-decisions": "Avaliações operacionais", "/status-report": "Status Report", "/organizations": "Empresas", "/scrum": "Scrum e Sprints", "/scrum/backlog": "Backlog de US", "/scrum/kanban": "Kanban de US", "/voice": "Voice Room", "/chat": "Dashboard Kairos", "/daily": "Daily", "/clients": "Clientes", "/projects": "Projetos", "/activities": "Atividades", "/memory": "Memoria", "/help": "Ajuda", "/settings": "Configuracoes", "/login": "Acesso",
};
type HeaderProps = { onToggleMobileNav: () => void; mobileNavOpen: boolean };

export function Header({ onToggleMobileNav, mobileNavOpen }: HeaderProps) {
  const auth = useKairosAuth();
  const pathname = usePathname();
  const router=useRouter();
  const email = auth.user?.email ?? null;
  const authenticated = Boolean(auth.user);
  const pageTitle = PAGE_TITLES[pathname] ?? (/^\/projects\/[^/]+\/meetings$/.test(pathname) ? "Reuniões do projeto" : "Workspace");
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [companies,setCompanies] = useState<Array<{id:string;name:string}>>([]);
  const [activeCompany,setActiveCompany] = useState<string | null>(null);
  useEffect(() => { if(!authenticated) {setCompanies([]);return;} let alive=true; void fetch("/api/organizations/mine",{headers:getClientAuthHeaders(),cache:"no-store"}).then(async response=>{if(!response.ok)return;const payload=await response.json();if(!alive)return;setCompanies((payload.data??[]).map((entry:{id:string;organization:{name:string}|Array<{name:string}>})=>({id:entry.id,name:Array.isArray(entry.organization)?entry.organization[0]?.name:entry.organization?.name})));}).catch(()=>{});return()=>{alive=false};},[authenticated]);
  useEffect(() => {
    if (!authenticated) { setActiveCompany(null); return; }
    let alive = true;
    async function refreshActiveCompany() {
      try {
        const response = await fetch("/api/organizations/branding?summary=1", {headers:getClientAuthHeaders(),cache:"no-store"});
        if (!response.ok) { if(alive)setActiveCompany(null); return; }
        const payload = await response.json();
        if (alive) setActiveCompany(typeof payload.data?.name === "string" ? payload.data.name : null);
      } catch { if(alive)setActiveCompany(null); }
    }
    void refreshActiveCompany();
    const onStorage=(event:StorageEvent)=>{if(event.key==="7commander:company-changed")void refreshActiveCompany()};
    window.addEventListener("7commander:organization-selected", refreshActiveCompany);
    window.addEventListener("storage",onStorage);
    return () => {alive=false;window.removeEventListener("7commander:organization-selected", refreshActiveCompany);window.removeEventListener("storage",onStorage);};
  }, [authenticated]);
  const menuRef = useRef<HTMLDivElement>(null);
  const avatarLabel = (email ?? "commander").split("@")[0].split(/[.\s_-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "C";

  useEffect(() => { const close = (event: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(event.target as Node)) setUserMenuOpen(false); }; document.addEventListener("mousedown", close); return () => document.removeEventListener("mousedown", close); }, []);

  return (
    <header className="sticky top-0 z-20 flex min-h-16 items-center justify-between gap-4 border-b border-(--border) bg-white/95 px-4 py-2 backdrop-blur md:px-6">
      <div className="flex min-w-0 items-center gap-3">
        {pathname!=="/"&&pathname!=="/login"&&<button type="button" aria-label="Voltar para tela anterior" title="Voltar" onClick={()=>{if(window.history.length>1)router.back();else router.push("/");}} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-(--border) text-(--text-primary) hover:bg-(--bg-muted)"><ActionIcon name="arrow-left" width={18} height={18}/></button>}
        <button type="button" onClick={onToggleMobileNav} aria-label={mobileNavOpen ? "Fechar menu" : "Abrir menu"} aria-expanded={mobileNavOpen} className="mobile-nav-toggle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg></button>
        <div className="min-w-0"><p className="truncate text-xs font-medium tracking-wide text-(--accent)">Workspace ativo</p><h1 className="truncate text-base font-semibold text-(--text-primary)">{pageTitle}</h1></div>
      </div>
      <div className="flex items-center gap-2 md:gap-3">
        {authenticated && companies.length > 0 && <Link href="/organizations" title="Consultar empresas vinculadas" className="hidden max-w-48 truncate rounded-lg border border-(--border) px-3 py-2 text-xs font-medium text-(--text-primary) lg:inline-flex">{activeCompany ?? (companies.length===1 ? companies[0].name : `${companies.length} empresas`)}</Link>}
        {authenticated && <TaskAlerts />}
        {authenticated && <span className="hidden items-center gap-2 rounded-full border border-[color:var(--success)]/30 bg-(--success-soft) px-3 py-1.5 text-[12px] font-semibold text-(--success) sm:inline-flex"><span className="h-2 w-2 rounded-full bg-(--success)" />Sistema online</span>}
        {auth.loading ? <span className="rounded-full border border-(--border) bg-white px-3 py-1 text-xs text-(--text-secondary)">Carregando sessao...</span> : authenticated ? (
          <div ref={menuRef} className="relative">
            <button type="button" onClick={() => setUserMenuOpen((open) => !open)} className="flex items-center gap-2 rounded-xl px-1.5 py-1 transition hover:bg-(--bg-muted) sm:px-2" aria-expanded={userMenuOpen} aria-haspopup="menu">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-(--brand-highlight) text-xs font-bold text-(--sidebar-deep)">{avatarLabel}</span>
              <span className="hidden min-w-0 text-left md:block"><span className="block max-w-48 truncate text-sm font-semibold text-(--text-primary)">{email ?? "usuario autenticado"}</span><span className="block max-w-48 truncate text-[10px] font-semibold text-(--text-secondary)" title={activeCompany ?? "Empresa ativa não confirmada"}>{activeCompany ? `Empresa ativa: ${activeCompany}` : "Empresa ativa não confirmada"}</span></span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="hidden h-4 w-4 text-(--text-tertiary) md:block" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
            </button>
            {userMenuOpen && <div role="menu" className="absolute right-0 top-[calc(100%+10px)] w-64 overflow-hidden rounded-2xl border border-(--border) bg-white shadow-xl"><div className="border-b border-(--border) px-4 py-4"><p className="truncate text-sm font-semibold text-(--text-primary)">{email ?? "usuario autenticado"}</p><p className="mt-1 text-[11px] font-semibold text-(--text-secondary)">{activeCompany ? `Empresa ativa: ${activeCompany}` : "Empresa ativa não confirmada"}</p></div><div className="p-2"><button type="button" onClick={() => void auth.signOut()} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium text-red-600 hover:bg-red-50">Sair</button></div></div>}
          </div>
        ) : auth.required ? <Link href="/login" className="rounded-full bg-(--accent) px-3 py-1 text-xs font-medium text-(--accent-contrast)">Entrar</Link> : <span className="rounded-full border border-(--border) bg-white px-3 py-1 text-xs text-(--text-secondary)">Modo local</span>}
      </div>
    </header>
  );
}
