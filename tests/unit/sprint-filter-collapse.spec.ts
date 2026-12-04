import {test,expect} from "@playwright/test";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";

test("Sprint filters preserve parent collapse and expand behavior",()=>{
 const page=readFileSync(resolve(process.cwd(),"app/scrum/backlog/page.tsx"),"utf8");
 expect(page).toContain('const matchesSprint=sprintScopedIds===null||sprintScopedIds.has(r.id)');
 expect(page).toContain('&&matchesSprint&&!r.ancestorIds.some(p=>collapsed.includes(p))');
 expect(page).not.toContain('||Boolean(filtersActive)');
 expect(page).toContain('setCollapsed(rows.filter(r=>r.type==="epic"||r.type==="feature"||r.type==="story").map(r=>r.id))');
 expect(page).toContain('onClick={()=>setCollapsed([])}>Expandir');
});

test("Client report selects official records directly and only approved editorial complements",()=>{
 const page=readFileSync(resolve(process.cwd(),"app/status-report/page.tsx"),"utf8");
 const source=readFileSync(resolve(process.cwd(),"lib/reports/client-report-candidates.ts"),"utf8");
 expect(page).toContain('aria-label="Seleção única de conteúdo do projeto"');
 expect(page).toContain('Não é necessário publicar ou despublicar.');
 expect(page).not.toContain('<PublicFactsEditor');
 expect(page).not.toContain('Despublicar tudo');
 const editorialQuery=source.split("\n").find(line=>line.includes('db.from("project_report_public_facts")'));
 expect(editorialQuery).toContain('.eq("approved_for_client",true)');
 expect(editorialQuery).toContain('.eq("project_id",projectId).eq("organization_id",org)');
 expect(source.match(/\.eq\("approved_for_client",true\)/g)).toHaveLength(1);
 expect(source).toContain('listTaskBoard({projectId,userId:actor.userId,userEmail:actor.userEmail})');
 expect(source).toContain('for(const x of board.columns.flatMap(column=>column.cards))');
 expect(source).toContain('for(const sprint of report.scrum.sprints)');
 expect(source).toContain('for(const x of decisions)');
 expect(source).toContain('if(!["objective","benefit","risk"].includes(x.kind))continue;');
 expect(source).toContain('for(const x of approvedFacts.data||[])');
});
