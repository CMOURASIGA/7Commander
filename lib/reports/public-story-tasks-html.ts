type PublicTask = {story_id:string|null;title:string;state:string};
const esc=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));

/** Render only authorized, selected Tasks directly in their parent US, independently of description/criteria. */
export function publicStoryTasksHtml(storyId:string,tasks:readonly PublicTask[],allowed:boolean,labels:Record<string,string>):string {
 if(!allowed)return "";
 const linked=tasks.filter(task=>task.story_id===storyId);
 return '<div class="story-tasks"><h4>Tasks vinculadas ('+linked.length+')</h4>'+
  (linked.length?'<table aria-label="Tasks vinculadas à US"><thead><tr><th>Task</th><th>Situação</th></tr></thead><tbody>'+
  linked.map(task=>'<tr><td>'+esc(task.title)+'</td><td>'+esc(labels[task.state]||task.state)+'</td></tr>').join("")+
  '</tbody></table>':'<p class="muted">Nenhuma Task vinculada a esta US.</p>')+'</div>';
}
