-- Explicit reopening; no change to existing Task guards or story data on installation.
begin;
create or replace function public.scrum_reopen_story_controlled(
 p_org uuid,p_project uuid,p_story uuid,p_actor text,p_reason text,p_expected_updated_at timestamptz
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 st public.scrum_user_stories%rowtype;
 sprint_status text;
 prior_date date;
 feature_changed integer:=0;
begin
 if p_actor is null or btrim(p_actor)='' or p_reason is null or btrim(p_reason)='' or length(btrim(p_reason))>3500 then
  raise exception 'Invalid reopen justification or actor';
 end if;
 select * into st from public.scrum_user_stories where id=p_story and project_id=p_project and organization_id=p_org for update;
 if not found or st.workflow_stage<>'closed' or st.updated_at is distinct from p_expected_updated_at then raise exception 'Story unavailable or changed'; end if;
 if st.sprint_id is not null then
  select status into sprint_status from public.scrum_sprints where id=st.sprint_id and project_id=p_project and organization_id=p_org for update;
  if not found or sprint_status='closed' then raise exception 'Closed or unavailable Sprint'; end if;
 end if;
 prior_date:=st.actual_end_date;
 update public.scrum_user_stories set workflow_stage='active',actual_end_date=null,last_actor_email=p_actor,
 transition_comment='Reabertura de US. Conclusão anterior: '||coalesce(to_char(prior_date,'DD/MM/YYYY'),'não registrada')||'. Justificativa: '||btrim(p_reason),updated_at=now()
 where id=p_story and organization_id=p_org and project_id=p_project;
 if st.feature_id is not null then
  update public.scrum_backlog_items set state='active',updated_at=now() where id=st.feature_id and organization_id=p_org and project_id=p_project and item_type='feature' and state='closed';
  get diagnostics feature_changed=row_count;
 end if;
 return jsonb_build_object('id',p_story,'workflow_stage','active','actual_end_date',null,'feature_reopened',feature_changed>0);
end;
$$;
revoke all on function public.scrum_reopen_story_controlled(uuid,uuid,uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.scrum_reopen_story_controlled(uuid,uuid,uuid,text,text,timestamptz) to service_role;
commit;
