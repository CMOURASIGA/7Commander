-- Separate personal discussion agenda. No changes to Scrum or operational tasks.
create table if not exists public.scrum_story_daily_selections (
 organization_id uuid not null,
 project_id uuid not null references public.projects(id) on delete cascade,
 story_id uuid not null references public.scrum_user_stories(id) on delete cascade,
 user_id uuid not null,
 selected_at timestamptz not null default now(),
 primary key (organization_id, user_id, story_id)
);
alter table public.scrum_story_daily_selections enable row level security;
revoke all on public.scrum_story_daily_selections from anon, authenticated;
grant select, insert, delete on public.scrum_story_daily_selections to service_role;
create index if not exists idx_story_daily_user_project on public.scrum_story_daily_selections(organization_id,user_id,project_id);
