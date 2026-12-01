/** Shared, deterministic timeline for internal report exports. Dates are calendar days. */
type TimelineSprint={id:string;name:string;status:string;start_date:string;end_date:string};
type TimelineStory={sprint_id:string|null;title:string;workflow_stage:string;due_date?:string|null;start_date?:string|null;actual_end_date?:string|null;blocked?:boolean};
const escape=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));
const day=(v?:string|null)=>{const s=v?.slice(0,10)||"";return /^\d{4}-\d{2}-\d{2}$/.test(s)?Date.parse(s+"T00:00:00Z")/86400000:NaN;};
const fmt=(n:number)=>Number.isFinite(n)?new Date(n*86400000).toISOString().slice(0,10).split("-").reverse().join("/"):"A definir";
export function projectTimelineHtml(sprints:TimelineSprint[],stories:TimelineStory[],reference:string,scope="Sprints selecionadas"){
 const valid=sprints.filter(s=>Number.isFinite(day(s.start_date))&&day(s.end_date)>=day(s.start_date)).sort((a,b)=>day(a.start_date)-day(b.start_date));
 const now=day(reference);
 if(!valid.length)return '<section class="panel" id="project-timeline"><h2>Linha do tempo do projeto</h2><p>Nenhuma sprint com período válido na seleção. Go Live: a definir.</p></section>';
 const first=Math.min(...valid.map(s=>day(s.start_date))),last=Math.max(...valid.map(s=>day(s.end_date))),span=Math.max(1,last-first+1);
 const pct=(n:number)=>Math.max(0,Math.min(100,n));
 const marker=Number.isFinite(now)&&now>=first&&now<=last?pct((now-first)/span*100):null;
 const ticks=Array.from({length:Math.min(5,span)},(_,i)=>first+Math.round((span-1)*i/Math.max(1,Math.min(5,span)-1)));
 const axis='<div style="display:flex;justify-content:space-between;font-size:10px;color:#536c85;margin:8px 0">'+ticks.map(d=>'<span>'+fmt(d).slice(0,5)+'</span>').join("")+'</div>';
 const rows=valid.map(s=>{
  const a=day(s.start_date),b=day(s.end_date),items=stories.filter(x=>x.sprint_id===s.id),done=items.filter(x=>x.workflow_stage==="closed").length;
  const state=s.status==="closed"?(done<items.length?"Encerrada com pendências":"Encerrada"):b<now?"Prazo vencido":s.status==="active"?"Em execução":"Planejada";
  const color=s.status==="closed"&&done===items.length?"178c72":b<now||s.status==="closed"?"b94a48":s.status==="active"?"ce861a":"5385bb";
  const left=pct((a-first)/span*100),width=pct((b-a+1)/span*100);
  const details=items.map(x=>'<li>'+escape(x.title)+' · '+(x.blocked?"Impedida · ":"")+escape(({closed:"Concluída",active:"Em execução",new:"Nova",ready:"Pronta",resolved:"Em validação",review:"Em revisão",rework:"Retrabalho",rejected:"Rejeitada"} as Record<string,string>)[x.workflow_stage]||x.workflow_stage)+' · Prazo: '+fmt(day(x.due_date))+(x.actual_end_date?' · Conclusão real: '+fmt(day(x.actual_end_date)):"")+'</li>').join("");
  return '<div class="timeline-row" data-left="'+left+'" data-width="'+width+'" data-color="'+color+'" data-marker="'+(marker??"")+'" style="margin:12px 0;break-inside:avoid"><p class="timeline-label" style="margin:0;font-weight:bold">'+escape(s.name)+'</p><p class="timeline-note" style="margin:3px 0;font-size:11px">'+fmt(a)+' a '+fmt(b)+' · '+state+' · US '+done+'/'+items.length+'</p><div style="position:relative;height:15px;background:#e4ebf1;border-radius:4px;overflow:hidden"><span style="position:absolute;left:'+left+'%;width:'+width+'%;height:100%;background:#'+color+'"></span>'+(marker===null?"":'<span style="position:absolute;left:'+marker+'%;height:100%;border-left:2px solid #173a59"></span>')+'</div></div>'+(details?'<details class="timeline-activities"><summary>Atividades da sprint ('+items.length+')</summary><ul>'+details+'</ul></details>':"");
 }).join("");
 return '<section class="panel" id="project-timeline"><h2>Linha do tempo do projeto</h2><p>'+escape(scope)+' · Referência: '+fmt(now)+'</p><p>Primeira sprint: '+fmt(first)+' | Fim da última sprint: '+fmt(last)+' | Go Live: a definir</p><p class="muted">Cronograma das sprints registradas, não linha de base contratual. Datas individuais e conclusões reais são exibidas quando registradas. O Go Live não é inferido da última sprint.</p>'+axis+rows+'<p>Legenda: azul = planejada; âmbar = em execução; verde = encerrada; vermelho = prazo vencido ou encerrada com pendências. Linha vertical escura = data de referência, quando dentro do período.</p>'+(valid.length<sprints.length?'<p>Sprints sem datas válidas: '+(sprints.length-valid.length)+'</p>':"")+'</section>';
}
