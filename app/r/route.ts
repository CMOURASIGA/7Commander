import {GET as renderReport} from "../relatorios/sprints/route";
export const dynamic="force-dynamic";
export async function GET(){return renderReport();}
