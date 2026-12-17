export type AuditEvent={story_id:string;event_type:string;from_stage:string|null;to_stage:string|null;from_sprint:string|null;to_sprint:string|null;created_at:string};
export function historicalMetrics(events:AuditEvent[],complete:boolean,sprintId:string,start:string,end:string){
 if(!complete||!sprintId||!start||!end)return null;
 const rows=events.filter(e=>e.created_at.slice(0,10)>=start&&e.created_at.slice(0,10)<=end&&(e.to_sprint===sprintId||e.from_sprint===sprintId));
 const reviews=rows.filter(e=>e.from_stage==="resolved"&&["closed","rejected"].includes(e.to_stage||""));
 const rejected=reviews.filter(e=>e.to_stage==="rejected").length;
 const durations:{lead:number[];cycle:number[]}={lead:[],cycle:[]};
 const all=[...events].sort((a,b)=>a.created_at.localeCompare(b.created_at));
 for(const id of new Set(rows.filter(e=>e.to_stage==="closed"&&e.to_sprint===sprintId).map(e=>e.story_id))){
  const history=all.filter(e=>e.story_id===id);
  const closed=history.find(e=>e.to_stage==="closed"&&e.to_sprint===sprintId);
  if(!closed)continue;
  const created=history.find(e=>e.event_type==="created");
  const active=history.find(e=>e.to_stage==="active");
  for(const [key,event] of [["lead",created],["cycle",active]] as const){if(event){const days=(Date.parse(closed.created_at)-Date.parse(event.created_at))/86400000;if(Number.isFinite(days)&&days>=0)durations[key].push(days)}}
 }
 const avg=(a:number[])=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
 // Reconstruct remaining story count only when the recorded creation baseline exists.
 const ids=new Set(all.filter(e=>e.to_sprint===sprintId||e.from_sprint===sprintId).map(e=>e.story_id));
 const baselineComplete=Array.from(ids).every(id=>all.some(e=>e.story_id===id&&e.event_type==="created"));
 const points:{date:string;remaining:number}[]=[];
 const span=Math.round((Date.parse(end)-Date.parse(start))/86400000);
 if(baselineComplete&&ids.size&&span>=0&&span<=366){
  for(let i=0;i<=span;i++){
   const date=new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10);
   const latest=new Map<string,AuditEvent>();
   for(const e of all){if(e.created_at.slice(0,10)<=date&&ids.has(e.story_id))latest.set(e.story_id,e)}
   points.push({date,remaining:Array.from(latest.values()).filter(e=>e.to_sprint===sprintId&&!["closed","cancelled"].includes(e.to_stage||"")).length});
  }
 }
 return {lead:avg(durations.lead),cycle:avg(durations.cycle),leadSamples:durations.lead.length,cycleSamples:durations.cycle.length,rejected,reviews:reviews.length,rejectionRate:reviews.length?rejected/reviews.length:null,points};
}
