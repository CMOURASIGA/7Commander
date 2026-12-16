export const MAX_INGEST_FILE_BYTES=4*1024*1024;
export const MAX_ARCHIVE_BYTES=32*1024*1024;
export const MAX_BATCH_BYTES=64*1024*1024;
export const MAX_BATCH_FILES=100;
const types:Record<string,string>={pdf:"application/pdf",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",txt:"text/plain",md:"text/plain",csv:"text/csv",json:"application/json",xml:"application/xml",yaml:"text/yaml",yml:"text/yaml",bpmn:"application/xml",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",gif:"image/gif",mp3:"audio/mpeg",wav:"audio/wav",m4a:"audio/mp4",ogg:"audio/ogg",webm:"audio/webm"};
export function fileMime(name:string):string|null{return types[name.split(".").pop()?.toLowerCase()??""]??null;}
export function isZip(name:string){return /\.zip$/i.test(name);}
export function safeArchiveName(name:string){return !name.startsWith("/")&&!name.includes("\\")&&!name.split("/").some(p=>p===".."||p==="."||p==="__MACOSX"||p.startsWith("."))&&!/^[a-z]:/i.test(name);}
export function uploadError(status:number,error?:unknown){if(status===413)return "Arquivo acima do limite de 4 MiB por envio.";if(status===401||status===403)return "Sem autorização para importar neste projeto.";return typeof error==="string"&&error?error:"Falha no processamento (HTTP "+status+").";}
