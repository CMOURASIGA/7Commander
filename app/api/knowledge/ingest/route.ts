import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { ingestProjectKnowledgeFromFile } from "@/services/knowledge-ingestion";
import { getProjectById,getProjectAccessRole } from "@/services/project-service";
import { MAX_INGEST_FILE_BYTES,fileMime } from "@/lib/document-ingest-policy";

export async function POST(request: NextRequest) {
  try {
    const auth = await requireApiAuth(request);
    if (!auth.ok) return auth.response;

    if(Number(request.headers.get("content-length")||0)>MAX_INGEST_FILE_BYTES+128*1024)return NextResponse.json({error:"Arquivo acima do limite de 4 MiB."},{status:413});
    const formData = await request.formData();
    const file = formData.get("file");
    const projectId = String(formData.get("projectId") ?? "").trim();
    const notes = String(formData.get("notes") ?? "").trim();

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Campo 'file' obrigatorio." }, { status: 400 });
    }
    if (!projectId) {
      return NextResponse.json({ error: "Campo 'projectId' obrigatorio." }, { status: 400 });
    }

    const mime=fileMime(file.name);
    if(!mime)return NextResponse.json({error:"Formato não suportado. Extraia o ZIP antes do envio."},{status:415});
    if(!file.size||file.size>MAX_INGEST_FILE_BYTES)return NextResponse.json({error:"Arquivo vazio ou acima de 4 MiB."},{status:413});
    if(notes.length>16000)return NextResponse.json({error:"Orientações muito longas."},{status:400});
    const identity={userId:auth.context.userId,userEmail:auth.context.userEmail,projectId};
    const project=await getProjectById(identity);
    const role=project?await getProjectAccessRole({...identity,verifiedProject:project}):"none";
    if(role!=="owner"&&role!=="editor")return NextResponse.json({error:"Sem permissão de edição neste projeto."},{status:403});
    const buffer = await file.arrayBuffer();
    const result = await ingestProjectKnowledgeFromFile({
      userId: auth.context.userId,
      userEmail: auth.context.userEmail,
      projectId,
      fileName: file.name,
      mimeType: mime,
      enrichProject: formData.get("enrichProject")==="true",
      fileBuffer: buffer,
      notes: notes || undefined,
    });

    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    console.error("[/api/knowledge/ingest] POST error", error);
    const message = "Não foi possível analisar ou importar o arquivo. Verifique o formato e a disponibilidade do serviço de análise.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
