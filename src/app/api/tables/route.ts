import { listTables } from "@/table/service";
export const GET = () => Response.json(listTables());
