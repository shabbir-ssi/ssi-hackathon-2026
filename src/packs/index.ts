import { NotFoundError } from "@/lib/errors";
import { generic } from "./generic";
import { hr } from "./hr";
import { ledger } from "./ledger";
import { salesOrders } from "./sales-orders";
import { PACK_IDS, type Pack, type PackId } from "./types";

/** Every domain pack, by id. The AI may only choose from these. */
export const PACKS: ReadonlyMap<PackId, Pack> = new Map(
  [ledger, salesOrders, hr, generic].map((p) => [p.id, p]),
);

export function getPack(id: string): Pack {
  const pack = (PACK_IDS as readonly string[]).includes(id) ? PACKS.get(id as PackId) : undefined;
  if (!pack) throw new NotFoundError(`pack ${id}`);
  return pack;
}

export { packSignal, mapRoles, missingRoles } from "./roles";
export { runPack, runPackAvailable, runPackWith, type PackRun } from "./run";
export { PACK_IDS, type Pack, type PackId } from "./types";
