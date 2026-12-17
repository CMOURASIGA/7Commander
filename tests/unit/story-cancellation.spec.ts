import {test,expect} from "@playwright/test";
import {readFileSync} from "node:fs";
import {historicalMetrics} from "../../lib/scrum/historical-metrics";
import {sprintReportState} from "../../lib/reports/project-timeline-html";
test("cancelled story is removed from remaining work but not delivered",()=>{
const events=[{story_id:"u",event_type:"created",from_stage:null,to_stage:"new",from_sprint:null,to_sprint:"s",created_at:"2026-12-01T09:00:00Z"},{story_id:"u",event_type:"status",from_stage:"new",to_stage:"cancelled",from_sprint:"s",to_sprint:"s",created_at:"2026-12-02T09:00:00Z"}];
const m=historicalMetrics(events,true,"s","2026-12-01","2026-12-02");expect(m?.points.map(x=>x.remaining)).toEqual([1,0]);expect(m?.leadSamples).toBe(0);
const s={id:"s",name:"Sprint",status:"closed",start_date:"2026-12-01",end_date:"2026-12-02",fullStories:1,fullClosed:0,fullCancelled:1};expect(sprintReportState(s,[],"2026-12-03").state).toBe("Encerrada com cancelamentos");expect(sprintReportState(s,[],"2026-12-03").progress).toBe(0);
});
test("cancellation guarded and public reports do not request reason",()=>{const api=readFileSync("app/api/scrum/stories/route.ts","utf8"),sql=readFileSync("database/migrations/083_scrum_story_cancellation.sql","utf8"),pub=readFileSync("app/relatorios/sprints/route.ts","utf8");expect(api).toContain('scrum_cancel_story_controlled');expect(api).toContain('if(!reason||reason.length>3500)');expect(sql).toContain("Cancelled US: Tasks are immutable");expect(pub).toContain("Canceladas");expect(pub).not.toContain("cancellation_reason");});
