import {NextRequest,NextResponse} from "next/server";
import {randomBytes,createHash} from "node:crypto";
import {requireApiAuth} from "@/lib/api-auth";
import {getProjectById,getProjectAccessRole} from "@/services/project-service";
import {getSupabaseServerClient} from "@/lib/supabase/server";
import {TENANT_SCHEMA_READY,requireEffectiveTenant} from "@/lib/tenant-runtime";
import {CONSULT_ORG_ID} from "@/lib/consult-workspace";
export const dynamic="force-dynamic";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private,no-store","Referrer-Policy":"no-referrer"}});
async function manage(req:NextRequest,write:boolean){
 const auth=await requireApiAuth(req);if(!auth.ok)return auth.response;
 const body=write?await req.json().catch(()=>null):null;
 const projectId=write?body?.projectId:req.nextUrl.searchParams.get("projectId");
 if(typeof projectId!=="string"||!uuid.test(projectId))return reply({error:"Projeto inválido."},400);
 const {userId,userEmail}=auth.context;
 const project=await getProjectById({projectId,userId,userEmail});
 if(!project||await getProjectAccessRole({projectId,userId,userEmail,verifiedProject:project})!=="owner")return reply({error:"Somente o proprietário do projeto pode liberar relatórios."},403);
 const db=getSupabaseServerClient();if(!db)return reply({error:"Banco indisponível."},503);
 const org=TENANT_SCHEMA_READY?await requireEffectiveTenant(userId):CONSULT_ORG_ID;
 const environment=process.env.VERCEL_ENV==="production"?"production":"preview";
 const scoped=()=>db.from("public_sprint_report_links").select("expires_at,options,created_at").eq("organization_id",org).eq("project_id",projectId).eq("environment",environment);
 if(!write){const r=await scoped().maybeSingle();return r.error?reply({error:"Compartilhamento indisponível."},503):reply({data:r.data?{...r.data,active:Date.parse(r.data.expires_at)>Date.now()}:{active:false}});}
 if(body.action==="revoke"){const r=await db.from("public_sprint_report_links").delete().eq("organization_id",org).eq("project_id",projectId).eq("environment",environment);return r.error?reply({error:"Falha ao revogar."},503):reply({data:{active:false}});}
 if(body.action!=="publish"||body.confirm!==true)return reply({error:"Confirmação explícita necessária."},400);
 if(body.html!==true&&body.pdf!==true)return reply({error:"Selecione um formato."},400);
 const days=Number(body.days);if(![1,7,30].includes(days))return reply({error:"Validade inválida."},400);
 const options={html:body.html===true,pdf:body.pdf===true,stories:body.stories===true,tasks:body.stories===true&&body.tasks===true,criteria:body.stories===true&&body.criteria===true,description:body.stories===true&&body.description===true,kanban:body.kanban===true};
 const token=randomBytes(32).toString("hex"),expires_at=new Date(Date.now()+days*86400000).toISOString();
 const r=await db.from("public_sprint_report_links").upsert({organization_id:org,project_id:projectId,environment,token_hash:createHash("sha256").update(token).digest("hex"),expires_at,options,created_by:userId,created_at:new Date().toISOString()},{onConflict:"organization_id,project_id,environment"});
 return r.error?reply({error:"Falha ao liberar relatório."},503):reply({data:{active:true,expires_at,options,token}});
}
export async function GET(req:NextRequest){try{return await manage(req,false)}catch{return reply({error:"Compartilhamento indisponível."},503)}}
export async function POST(req:NextRequest){try{return await manage(req,true)}catch{return reply({error:"Compartilhamento indisponível."},503)}}
