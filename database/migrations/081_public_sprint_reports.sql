create table if not exists public.public_sprint_report_links (
 organization_id uuid not null,
 project_id uuid not null references public.projects(id) on delete cascade,
 environment text not null check(environment in ('preview','production')),
 token_hash text not null unique check(length(token_hash)=64),
 expires_at timestamptz not null,
 options jsonb not null default '{}'::jsonb,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 primary key(organization_id,project_id,environment)
);
alter table public.public_sprint_report_links enable row level security;
revoke all on public.public_sprint_report_links from public,anon,authenticated;
grant select,insert,update,delete on public.public_sprint_report_links to service_role;
