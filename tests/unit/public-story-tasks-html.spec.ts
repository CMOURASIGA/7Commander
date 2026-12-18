import {test,expect} from "@playwright/test";
import {publicStoryTasksHtml} from "../../lib/reports/public-story-tasks-html";
import {readFileSync} from "node:fs";
const tasks=[
 {story_id:"us1",title:"Configurar & validar <API>",state:"doing"},
 {story_id:"us1",title:"Teste final",state:"done"},
 {story_id:"us2",title:"Outra US",state:"todo"},
 {story_id:null,title:"Sem vínculo",state:"todo"}
];
const labels={doing:"Em execução",done:"Concluída",todo:"Aberta"};
test("Tasks appear directly in their own US with count, title and status",()=>{
 const html=publicStoryTasksHtml("us1",tasks,true,labels);
 expect(html).toContain("Tasks vinculadas (2)");
 expect(html).toContain("Configurar &amp; validar &lt;API&gt;");
 expect(html).toContain("Em execução");
 expect(html).toContain("Teste final");
 expect(html).toContain("Concluída");
 expect(html).not.toContain("Outra US");
 expect(html).not.toContain("Sem vínculo");
 expect(html).not.toContain("<details");
});
test("empty US is explicit, and unauthorized Tasks leave no trace",()=>{
 expect(publicStoryTasksHtml("us3",tasks,true,labels)).toContain("Nenhuma Task vinculada a esta US.");
 expect(publicStoryTasksHtml("us1",tasks,false,labels)).toBe("");
});
test("public route keeps token/project/tenant scope and renders Tasks independently of optional text",()=>{
 const route=readFileSync("app/relatorios/sprints/route.ts","utf8");
 expect(route).toContain('showTasks=showStories&&options.tasks&&fields.has("tasks")');
 expect(route).toContain('eq("organization_id",org).eq("project_id",projectId).eq("item_type","task").in("story_id",rows.map(s=>s.id))');
 expect(route).toContain("publicStoryTasksHtml(r.id,taskResult.data,showTasks,labels)");
 expect(route).toContain('...(showTasks?[["Tasks",');
});
