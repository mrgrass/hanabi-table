import { allGameStats } from "@/table/service";
export const GET = () => Response.json(allGameStats());
