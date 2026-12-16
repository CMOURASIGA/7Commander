import {MAX_INGEST_FILE_BYTES,MAX_ARCHIVE_BYTES,MAX_BATCH_BYTES,MAX_BATCH_FILES,fileMime,isZip,safeArchiveName} from "./document-ingest-policy";
export type BatchItem={file:File;label:string;status:"pending"|"done"|"failed";message?:string};
export async function prepareDocuments(selected:File[]):Promise<{items:BatchItem[];warnings:string[]}>{
 const items:BatchItem[]=[],warnings:string[]=[];let total=0,seen=0;
 const add=(file:File,label:string)=>{if(items.length>=MAX_BATCH_FILES||total+file.size>MAX_BATCH_BYTES)throw Error("Limite do lote atingido (100 arquivos / 64 MiB).");total+=file.size;items.push({file,label,status:"pending"});};
 for(const original of selected){
  if(++seen>MAX_BATCH_FILES){warnings.push("Limite de 100 itens selecionados.");break;}
  try{
   if(!isZip(original.name)){const mime=fileMime(original.name);if(!mime)throw Error("Formato não suportado.");if(!original.size||original.size>MAX_INGEST_FILE_BYTES)throw Error("Arquivo vazio ou acima de 4 MiB.");add(new File([original],original.name,{type:mime}),original.name);continue;}
   if(!original.size||original.size>MAX_ARCHIVE_BYTES)throw Error("ZIP vazio ou acima de 32 MiB.");
   const JSZip=(await import("jszip")).default;
   const zip=await JSZip.loadAsync(await original.arrayBuffer());
   const entries=Object.values(zip.files).filter(e=>!e.dir);
   if(entries.length>MAX_BATCH_FILES)throw Error("ZIP com mais de 100 arquivos.");
   for(const entry of entries){
    const label=original.name+" / "+entry.name;
    try{
     if(!safeArchiveName(entry.name)||!safeArchiveName(entry.unsafeOriginalName??entry.name))throw Error("Caminho não permitido.");
     const mime=fileMime(entry.name);if(!mime)throw Error("Formato não suportado (ZIP aninhado e executáveis não são extraídos).");
     if(items.length>=MAX_BATCH_FILES||total>=MAX_BATCH_BYTES)throw Error("Limite do lote atingido.");
     const limit=Math.min(MAX_INGEST_FILE_BYTES,MAX_BATCH_BYTES-total);
     const bytes=await new Promise<Uint8Array[]>((resolve,reject)=>{const chunks:Uint8Array[]=[];let size=0,stopped=false;const stream=(entry as unknown as {internalStream(type:"uint8array"): {on(event:"data",callback:(chunk:Uint8Array)=>void):void;on(event:"error",callback:(error:unknown)=>void):void;on(event:"end",callback:()=>void):void;pause():void;resume():void}}).internalStream("uint8array");stream.on("data",chunk=>{if(stopped)return;size+=chunk.byteLength;if(size>limit){stopped=true;stream.pause();reject(Error("Arquivo extraído acima do limite permitido."));return;}chunks.push(Uint8Array.from(chunk));});stream.on("error",e=>{if(!stopped)reject(e);});stream.on("end",()=>{if(!stopped)resolve(chunks);});stream.resume();});
     const file=new File(bytes.map(b=>new Uint8Array(b).buffer),entry.name.split("/").pop()||"documento",{type:mime});
     if(!file.size)throw Error("Arquivo vazio.");add(file,label);
    }catch(e){warnings.push(label+": "+(e instanceof Error?e.message:"Falha na extração."));}
   }
  }catch(e){warnings.push(original.name+": "+(e instanceof Error?e.message:"Falha na seleção."));}
 }
 return {items,warnings};
}
