export function riskLevel(input:string|null|undefined):number|null {
  const value=(input??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
  if (["1","baixo","baixa","low"].includes(value)) return 1;
  if (["2","medio","media","moderado","moderada","medium"].includes(value)) return 2;
  if (["3","alto","alta","critico","critica","high"].includes(value)) return 3;
  // Accept existing formatted categories without altering the stored risk.
  const labeled=value.match(/^(baixo|baixa|medio|media|alto|alta|critico|critica)\s*\(([123])\)$/);
  if (labeled) return Number(labeled[2]);
  return null;
}
export function riskSeverity(risk:{impact?:string|null;probability?:string|null}):string {
  const impact=riskLevel(risk.impact), probability=riskLevel(risk.probability);
  if (impact===null || probability===null) return "Não avaliado";
  const score=impact*probability;
  if (score>=9) return "Crítico";
  if (score>=6) return "Alto";
  if (score>=3) return "Moderado";
  return "Baixo";
}

export type ManagementStatus = "Indisponível" | "Sem planejamento" | "Avaliação incompleta" | "Crítico" | "Atenção" | "Em dia";
export type HealthRisk = {impact?:string|null;probability?:string|null;status:string};
export function managementStatus(info:{incomplete:boolean;total:number;delayed:number;soon:number;risks:HealthRisk[];unassigned:number;undated:number}):ManagementStatus {
 const risks=info.risks.filter(r=>r.status==="aberto"||r.status==="em_mitigacao");
 if(risks.some(r=>riskSeverity(r)==="Crítico")||info.delayed>0)return "Crítico";
 if(info.incomplete)return "Indisponível";
 if(risks.length||info.soon||info.unassigned)return "Atenção";
 if(!info.total)return "Sem planejamento";
 if(info.undated)return "Avaliação incompleta";
 return "Em dia";
}
