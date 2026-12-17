import {NextRequest,NextResponse} from "next/server";
import {requireApiAuth} from "@/lib/api-auth";
import {getSupabaseServerClient} from "@/lib/supabase/server";
import {listProjects,getProjectById,getProjectAccessRole} from "@/services/project-service";
import {TENANT_SCHEMA_READY,requireEffectiveTenant} from "@/lib/tenant-runtime";
import {CONSULT_ORG_ID} from "@/lib/consult-workspace";
import {isDailyStoryEligible} from "@/lib/scrum/daily-eligibility";
export const dynamic="force-dynamic";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private,no-store"}});
const fail=(error:string,status=400)=>reply({error},status);
async function context(req:NextRequest){
 const auth=await requireApiAuth(req);if(!auth.ok)return {error:auth.response} as const;
 const db=getSupabaseServerClient();if(!db)return {error:fail("Pauta indisponível.",503)} as const;
 const org=TENANT_SCHEMA_READY?await requireEffectiveTenant(auth.context.userId):CONSULT_ORG_ID;
 return {db,org,userId:auth.context.userId,userEmail:auth.context.userEmail} as const;
}
async function canRead(ctx:Exclude<Awaited<ReturnType<typeof context>>,{error:NextResponse}>,projectId:string){
 const project=await getProjectById({projectId,userId:ctx.userId,userEmail:ctx.userEmail});
 if(!project)return false;
 return await getProjectAccessRole({projectId,userId:ctx.userId,userEmail:ctx.userEmail,verifiedProject:project})!=="none";
}
export async function GET(req:NextRequest){
 try{
 const ctx=await context(req);if("error" in ctx)return ctx.error;
 const {db,org,userId,userEmail}=ctx;
 const projectId=req.nextUrl.searchParams.get("projectId"),storyId=req.nextUrl.searchParams.get("storyId");
 if(projectId||storyId){
 if(!projectId||!storyId||!uuid.test(projectId)||!uuid.test(storyId))return fail("US inválida.");
 if(!await canRead(ctx,projectId))return fail("Acesso negado.",403);
 const story=await db.from("scrum_user_stories").select("id,workflow_stage").eq("organization_id",org).eq("project_id",projectId).eq("id",storyId).maybeSingle();
 if(story.error||!story.data)return fail("US não encontrada.",404);
 if(!isDailyStoryEligible(story.data.workflow_stage))return reply({data:{selected:false,eligible:false}});
 const sel=await db.from("scrum_story_daily_selections").select("story_id").eq("organization_id",org).eq("user_id",userId).eq("project_id",projectId).eq("story_id",storyId).maybeSingle();
 return sel.error?fail("Pauta de US indisponível.",503):reply({data:{selected:!!sel.data,eligible:true}});
 }
 const projects=(await listProjects(userId,userEmail)).filter(p=>p.status==="ativo");
 if(!projects.length)return reply({data:[]});
 const ids=projects.map(p=>p.id), names=new Map(projects.map(p=>[p.id,p.name]));
 const sel=await db.from("scrum_story_daily_selections").select("story_id,project_id").eq("organization_id",org).eq("user_id",userId).in("project_id",ids).limit(500);
 if(sel.error)return fail("Pauta de US indisponível.",503);
 if(!sel.data?.length)return reply({data:[]});
 const selected=new Set(sel.data.map(s=>s.project_id+":"+s.story_id));
 const stories=await db.from("scrum_user_stories").select("id,project_id,title,responsible,due_date,workflow_stage,blocked,blocker_reason").eq("organization_id",org).in("project_id",ids).in("id",sel.data.map(s=>s.story_id));
 if(stories.error)return fail("Falha ao consultar US selecionadas.",503);
 return reply({data:(stories.data||[]).filter(s=>selected.has(s.project_id+":"+s.id)&&isDailyStoryEligible(s.workflow_stage)).map(s=>({...s,projectName:names.get(s.project_id)||"Projeto"})).sort((a,b)=>a.projectName.localeCompare(b.projectName)||a.title.localeCompare(b.title))});
 }catch{return fail("Pauta de US indisponível.",503);}
}
export async function POST(req:NextRequest){
 try{
 const ctx=await context(req);if("error" in ctx)return ctx.error;
 const {db,org,userId}=ctx;
 const body=await req.json().catch(()=>null);
 if(!body||typeof body.projectId!=="string"||typeof body.storyId!=="string"||!uuid.test(body.projectId)||!uuid.test(body.storyId)||typeof body.selected!=="boolean")return fail("Seleção inválida.");
 const {projectId,storyId,selected}=body;
 if(!await canRead(ctx,projectId))return fail("Acesso negado.",403);
 const story=await db.from("scrum_user_stories").select("id,workflow_stage").eq("organization_id",org).eq("project_id",projectId).eq("id",storyId).maybeSingle();
 if(story.error||!story.data)return fail("US não encontrada.",404);
 if(selected&&!isDailyStoryEligible(story.data.workflow_stage))return fail("US concluída ou cancelada não pode integrar a Daily.",409);
 const result=selected?await db.from("scrum_story_daily_selections").upsert({organization_id:org,project_id:projectId,story_id:storyId,user_id:userId},{onConflict:"organization_id,user_id,story_id",ignoreDuplicates:true}):await db.from("scrum_story_daily_selections").delete().eq("organization_id",org).eq("project_id",projectId).eq("story_id",storyId).eq("user_id",userId);
 return result.error?fail("Não foi possível salvar a pauta.",503):reply({data:{selected}});
 }catch{return fail("Pauta de US indisponível.",503);}
}
