import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const workspaceOrderSchema = z.object({
  projects: z.record(z.string(), z.array(z.string())).default({}),
});

/**
 * Device-local manual workspace order for "Manual order", keyed by project key
 * (`ProjectRef.key`), as workspace ref keys. Unlisted workspaces keep their sort-order slot (see `applyStoredOrder`).
 */
export const workspaceOrderSettings = defineSettings({
  id: "workspace-order",
  scope: "device",
  version: 1,
  schema: workspaceOrderSchema,
});

export type WorkspaceOrderState = z.output<typeof workspaceOrderSettings.schema>;

export const EMPTY_WORKSPACE_ORDER: WorkspaceOrderState = workspaceOrderSettings.schema.parse({});
