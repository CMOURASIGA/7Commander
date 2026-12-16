export type RiskDraft = { title: string; description: string; selected: boolean; impact?: string; probability?: string; mitigation?: string; owner?: string };

/** Extract discrete risks from Kairos Markdown, stopping at actions/next steps. */
export function parseRiskDrafts(markdown: string): RiskDraft[] {
  const structured: RiskDraft[] = [];
  let draft: RiskDraft | null = null;
  let field: "impact"|"probability"|"mitigation"|"owner"|"description"|null = null;
  let recognized = false;
  const flushStructured = () => { if(draft?.title.trim()) structured.push(draft); draft=null; field=null; };
  for(const raw of markdown.split(/\r?\n/)){
    const line=raw.replace(/\*\*/g,"").replace(/^\s*(?:#{1,6}\s+|[-*+•]\s+)/,"").trim();
    if(/^(?:próximos passos|recomendações|conclusão)\s*:?$/i.test(line)){flushStructured();break;}
    if(/^risco\s+\d+\s*[:.)-]?\s*$/i.test(line)){recognized=true;flushStructured();draft={title:"",description:"",selected:true};continue;}
    const m=line.match(/^(t[ií]tulo|impacto|probabilidade|respons[aá]vel|(?:plano de )?mitiga[cç][aã]o|descri[cç][aã]o)\s*:\s*(.*)$/i);
    if(m){
      const key=m[1].normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
      if(key==="titulo"){recognized=true;if(draft?.title)flushStructured();draft??={title:"",description:"",selected:true};draft.title=m[2].trim();field=null;continue;}
      if(!draft)continue;
      field=key==="impacto"?"impact":key==="probabilidade"?"probability":key==="responsavel"?"owner":key.includes("mitigacao")?"mitigation":"description";
      draft[field]=m[2].trim();continue;
    }
    if(draft&&field&&line&&!/^[-_]{3,}$/.test(line))draft[field]=[draft[field],line].filter(Boolean).join("\n");
  }
  flushStructured();
  if(recognized)return structured.slice(0,50);
  const out: RiskDraft[] = [];
  let current: RiskDraft | null = null;
  let inRiskBlock = false;
  const clean = (s: string) => s.replace(/\*\*/g, "").replace(/^[-*+]\s*/, "").trim();
  const flush = () => { if (current?.title && current.description.trim()) out.push({ ...current, description: current.description.trim() }); current = null; };
  const section = /^(?:#{1,6}\s*)?(?:\*\*)?(diagnóstico|riscos? identificados?|próximos passos|recomendações|ações recomendadas|conclusão|contexto)(?:\*\*)?\s*:?[\s]*$/i;
  for (const raw of markdown.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const sec = clean(line).match(section);
    if (sec) {
      const name = sec[1].toLowerCase();
      if (/próximos passos|recomendações|ações recomendadas|conclusão/.test(name)) { flush(); break; }
      if (/riscos? identificados?/.test(name)) { flush(); inRiskBlock = true; }
      continue;
    }
    if (/^\s*(?:título|impacto|probabilidade|mitigação|responsável)\s*:/i.test(clean(line)) && !inRiskBlock) continue;
    // **Risk title**: Explanation, including list markers.
    let match = line.match(/^(?:[-*+]\s+|\d+[.)]\s+)?\*\*(.{3,110}?)\*\*\s*:\s*(.+)$/);
    if (!match) match = line.match(/^(?:[-*+]\s+|\d+[.)]\s+)?([^:*]{3,110}):\s+(.+)$/);
    if (match) {
      const title = clean(match[1]);
      if (/^(?:risco identificado|diagnóstico|contexto|título|próximos passos)$/i.test(title)) continue;
      flush();
      current = { title, description: clean(match[2]), selected: true };
      continue;
    }
    const heading = line.match(/^(?:[-*+]\s+|\d+[.)]\s+)?\*\*(.{3,110}?)\*\*\s*:\s*$/);
    if (heading && !/^(?:diagnóstico|contexto|próximos passos)$/i.test(clean(heading[1]))) {
      flush(); current = { title: clean(heading[1]), description: "", selected: true }; continue;
    }
    if (current && !/^(?:#{1,6}\s+|\*\*[^*]+\*\*\s*$)/.test(line)) current.description += " " + clean(line);
  }
  flush();
  // Keep single-risk parsing as well; the caller can review the result before saving.
  return out.slice(0, 50);
}
