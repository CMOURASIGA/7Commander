import {test,expect} from "@playwright/test";
import {projectHealthSnapshot,riskSeverity,healthReferenceDate} from "../../lib/projects/project-health";
const date="2026-11-30";
const task={status:"aberta",dueDate:"2026-12-15",responsible:"Equipe"};
test("critical exposure is consistent even without activities",()=>{
 const risk={impact:"Alto",probability:"Alta",status:"aberto"};
 expect(riskSeverity(risk)).toBe("Crítico");
 expect(projectHealthSnapshot([], [risk],date).classification).toBe("Crítico");
});
test("incomplete and unavailable are not healthy",()=>{
 expect(projectHealthSnapshot([],[],date).classification).toBe("Sem planejamento");
 expect(projectHealthSnapshot([{...task,dueDate:null}],[],date).classification).toBe("Avaliação incompleta");
 expect(projectHealthSnapshot([task],[],date,true).classification).toBe("Indisponível");
});
test("operational progress and overdue evidence",()=>{
 const h=projectHealthSnapshot([{...task,status:"concluida"},{...task,dueDate:"2026-11-29"}],[],date);
 expect(h.progress).toBe(50);expect(h.delayed).toBe(1);expect(h.classification).toBe("Crítico");
});
test("closed risks do not trigger alerts",()=>{
 expect(projectHealthSnapshot([task],[{status:"encerrado",impact:"alto",probability:"alta"}],date).classification).toBe("Em dia");
});
test("reference date follows Sao Paulo",()=>{
 expect(healthReferenceDate(new Date("2026-12-01T01:00:00Z"))).toBe("2026-11-30");
});
