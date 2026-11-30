import {test,expect} from "@playwright/test";
const id="47e1f15e-92df-49a7-8c5b-fc6d6299aa01";
const sizes=[[1920,1080],[1366,768],[1024,768],[768,1024],[390,844],[360,800]];
for(const [width,height] of sizes){
 test("dashboard and Scrum responsive "+width+"x"+height,async({page})=>{
  await page.setViewportSize({width,height});
  await page.route("**/api/projects",r=>r.fulfill({json:{data:[{id,name:"Projeto QA",status:"ativo",clientName:"Cliente QA",createdAt:"2026-11-01"}]}}));
  await page.route("**/api/projects/"+id+"/tasks",r=>r.fulfill({json:{data:{columns:[{key:"todo",cards:[]},{key:"done",cards:[]}]}}}));
  await page.route("**/api/projects/"+id+"/risks",r=>r.fulfill({json:{data:[]}}));
  await page.route("**/api/scrum?projectId=*",r=>r.fulfill({json:{data:{sprints:[{id,name:"Sprint QA",goal:"Homologação",status:"planned",start_date:"2027-01-01",end_date:"2027-01-14"}]}}}));
  await page.route("**/api/scrum",r=>r.fulfill({json:{data:[{id,name:"Projeto QA"}]}}));
  await page.route("**/api/scrum/stories?*",r=>r.fulfill({json:{data:{stories:[],comments:[],events:[],eventsComplete:true}}}));
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Visão geral dos projetos"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Roadmap de Sprints"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
  await page.goto("/scrum");
  await expect(page.getByRole("main").getByRole("heading",{name:"Scrum e Sprints",exact:true})).toBeVisible();
  await expect(page.getByRole("main").locator("p").filter({hasText:/^Saúde da Sprint$/})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
  await page.getByRole("main").getByRole("button",{name:"+ Criar Sprint",exact:true}).click();
  const drawer=page.getByRole("dialog",{name:"Criar Sprint"});
  await expect(drawer).toBeVisible();
  const box=await drawer.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.x+box!.width).toBeLessThanOrEqual(width+1);
  await drawer.getByRole("button",{name:"Fechar",exact:true}).click();
  await expect(drawer).toHaveCount(0);
 });
}
