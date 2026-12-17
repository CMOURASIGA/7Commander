import {test,expect} from "@playwright/test";
import {isDailyStoryEligible} from "../../lib/scrum/daily-eligibility";
import {readFileSync} from "node:fs";
test("Daily excludes completed and cancelled stories, not stories awaiting acceptance",()=>{for(const s of ["closed","cancelled"])expect(isDailyStoryEligible(s)).toBe(false);for(const s of ["new","ready","active","resolved","review","rework","rejected"])expect(isDailyStoryEligible(s)).toBe(true);});
test("Daily enforces eligibility at individual lookup, list and mutation",()=>{const route=readFileSync("app/api/scrum/daily-selection/route.ts","utf8");expect(route).toContain("selected:false,eligible:false");expect(route).toContain("&&isDailyStoryEligible(s.workflow_stage)");expect(route).toContain("if(selected&&!isDailyStoryEligible(story.data.workflow_stage))");});
