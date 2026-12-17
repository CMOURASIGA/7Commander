-- Additive release: no existing story rows are changed.
begin;
alter table public.scrum_user_stories add column if not exists cancellation_reason text, add column if not exists cancelled_at timestamptz, add column if not exists cancelled_by text;
alter table public.scrum_user_stories drop constraint scrum_user_stories_workflow_stage_check;
alter table public.scrum_user_stories add constraint scrum_user_stories_workflow_stage_check check(workflow_stage in ('new','review','rework','ready','active','resolved','closed','rejected','cancelled'));
alter table public.scrum_user_stories add constraint scrum_story_cancellation_required check(workflow_stage<>'cancelled' or (nullif(btrim(cancellation_reason),'') is not null and length(cancellation_reason)<=3500 and cancelled_at is not null and nullif(btrim(cancelled_by),'') is not null and actual_end_date is null));
create function public.scrum_guard_cancelled_story() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.workflow_stage='cancelled' then raise exception 'Cancelled US is immutable'; end if;
 if tg_op='DELETE' then return old; end if;
 if new.workflow_stage='cancelled' and old.workflow_stage='closed' then raise exception 'Closed US cannot be cancelled'; end if;
 return new;
end; $$;
create trigger scrum_guard_cancelled_story_trigger before update or delete on public.scrum_user_stories for each row execute function public.scrum_guard_cancelled_story();
create function public.scrum_guard_cancelled_task() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op<>'INSERT' and old.item_type='task' and exists(select 1 from public.scrum_user_stories where id=old.story_id and project_id=old.project_id and organization_id=old.organization_id and workflow_stage='cancelled') then raise exception 'Cancelled US: Tasks are immutable'; end if;
 if tg_op<>'DELETE' and new.item_type='task' and exists(select 1 from public.scrum_user_stories where id=new.story_id and project_id=new.project_id and organization_id=new.organization_id and workflow_stage='cancelled') then raise exception 'Cancelled US: Tasks are immutable'; end if;
 return case when tg_op='DELETE' then old else new end;
end; $$;
create trigger scrum_guard_cancelled_task_trigger before insert or update or delete on public.scrum_backlog_items for each row execute function public.scrum_guard_cancelled_task();
create function public.scrum_cancel_story_controlled(p_org uuid,p_project uuid,p_story uuid,p_actor text,p_reason text,p_expected_updated_at timestamptz) returns jsonb language plpgsql security invoker set search_path='' as $$
declare st public.scrum_user_stories%rowtype; sprint_status text;
begin
 if nullif(btrim(p_actor),'') is null or nullif(btrim(p_reason),'') is null or length(btrim(p_reason))>3500 then raise exception 'Invalid cancellation justification'; end if;
 select * into st from public.scrum_user_stories where id=p_story and project_id=p_project and organization_id=p_org for update;
 if not found or st.workflow_stage in ('closed','cancelled') or st.updated_at is distinct from p_expected_updated_at then raise exception 'Story unavailable or changed'; end if;
 if st.sprint_id is not null then
 select status into sprint_status from public.scrum_sprints where id=st.sprint_id and project_id=p_project and organization_id=p_org for update;
 if not found or sprint_status='closed' then raise exception 'Closed or unavailable Sprint'; end if;
 end if;
 update public.scrum_user_stories set workflow_stage='cancelled',cancellation_reason=btrim(p_reason),cancelled_at=now(),cancelled_by=p_actor,actual_end_date=null,blocked=false,last_actor_email=p_actor,transition_comment='Cancelamento: '||btrim(p_reason),updated_at=now() where id=p_story and project_id=p_project and organization_id=p_org returning * into st;
 return jsonb_build_object('id',st.id,'workflow_stage',st.workflow_stage,'actual_end_date',st.actual_end_date,'updated_at',st.updated_at,'cancellation_reason',st.cancellation_reason,'cancelled_at',st.cancelled_at,'cancelled_by',st.cancelled_by);
end; $$;
revoke all on function public.scrum_cancel_story_controlled(uuid,uuid,uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.scrum_cancel_story_controlled(uuid,uuid,uuid,text,text,timestamptz) to service_role;
revoke all on function public.scrum_guard_cancelled_story(),public.scrum_guard_cancelled_task() from public,anon,authenticated;
commit;
