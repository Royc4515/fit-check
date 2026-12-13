import { adminClient, authenticate } from "../_shared/auth.ts";
import { liveVariantDeps } from "../_shared/variantLive.ts";
import { handleItemVariant } from "./handler.ts";

/**
 * item-variant: the app's colour variant ("יש לי גם בצבע אחר"). The contract and every failure mode are on
 * `handleItemVariant` (handler.ts); this file wires the live service-role client, whose every query in the core is
 * filtered on the caller's user id.
 */
Deno.serve((req) => {
  const db = adminClient();
  return handleItemVariant(req, { authenticate, variant: (userId) => liveVariantDeps(db, userId) });
});
