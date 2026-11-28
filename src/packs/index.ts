import { NotFoundError } from "@/lib/errors";
import { generic } from "./generic";
import { hr } from "./hr";
import { ledger } from "./ledger";
import { payables } from "./payables";
import { projects } from "./projects";
import { receivables } from "./receivables";
import { salesOrders } from "./sales-orders";
import { salesPipeline } from "./sales-pipeline";
import { PACK_IDS, type Pack, type PackId } from "./types";

/** Every domain pack, by id. The classifier may only choose from these. */
export const PACKS: ReadonlyMap<PackId, Pack> = new Map(
  [ledger, payables, receivables, salesOrders, salesPipeline, hr, projects, generic].map((p) => [p.id, p]),
);

export function getPack(id: string): Pack {
  const pack = (PACK_IDS as readonly string[]).includes(id) ? PACKS.get(id as PackId) : undefined;
  if (!pack) throw new NotFoundError(`pack ${id}`);
  return pack;
}

export { packSignal, mapRoles, missingRoles } from "./roles";
export { runPack, runPackAvailable, type PackRun } from "./run";
export { PACK_IDS, type Pack, type PackId } from "./types";
