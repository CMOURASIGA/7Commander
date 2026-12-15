import {readFileSync} from "node:fs";
import {test,expect} from "@playwright/test";
const route=readFileSync("app/relatorios/sprints/route.ts","utf8");
const api=readFileSync("app/api/scrum/public-report/route.ts","utf8");
const settings=readFileSync("components/scrum/public-report-settings.tsx","utf8");
test("public report has no directory or project selector",()=>{expect(route).not.toContain('action:"directory"');expect(route).not.toContain('<select id="projects"');expect(route).toContain('["list","generate","check"].includes(body.action)');});
test("all public operations require a token and reject explicit project selectors",()=>{expect(route).toContain('hasOwnProperty.call(body,"projectId")');expect(route).toContain('createHash("sha256").update(body.token)');expect(route).toContain('published().eq("token_hash",tokenHash).maybeSingle()');expect(route).toContain('published().eq("token_hash",tokenHash).eq("organization_id",org).eq("project_id",projectId)');});
test("owner receives a new token only on publication and uses a fragment link",()=>{expect(api).toContain('active:true,options,token');expect(api).toContain('token_hash:createHash("sha256")');expect(settings).toContain('/r#');expect(route).toContain('location.hash.slice(1)');expect(route).toContain('JSON.stringify({...body,token})');});

const alias=readFileSync("app/r/route.ts","utf8");
const middleware=readFileSync("middleware.ts","utf8");
test("short capability uses 128 random bits, retains legacy tokens, and stays out of URL paths",()=>{expect(api).toContain('randomBytes(16).toString("base64url")');expect(route.match(/\[A-Za-z0-9_-\]\{22\}/g)).toHaveLength(2);expect(route).toContain('fetch("/relatorios/sprints",{method:"POST"');expect(alias).toContain('GET as renderReport');expect(middleware).toContain("pathname==='/r' && request.method==='GET'");});
