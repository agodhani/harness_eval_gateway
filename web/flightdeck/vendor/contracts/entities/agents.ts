import { z } from 'zod';
import * as ids from '../ids';
export const AGENT_VENDORS = [
  'devin',
  'claude_code',
  'codex',
  'cursor',
  'copilot',
  'internal',
] as const;
export const AgentVendorSchema = z.enum(AGENT_VENDORS);
export type AgentVendor = z.infer<typeof AgentVendorSchema>;
export const AGENT_KINDS = ['coding', 'review'] as const;
export const AgentKindSchema = z.enum(AGENT_KINDS);
export type AgentKind = z.infer<typeof AgentKindSchema>;
export const AutonomyLevelSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);
export type AutonomyLevel = z.infer<typeof AutonomyLevelSchema>;
export const AgentSchema = z.object({
  id: ids.AgentIdSchema,
  name: z.string(),
  vendor: AgentVendorSchema,
  kind: AgentKindSchema,
  identity: z.object({
    principal: z.string(),
    publicKey: z.string().optional(),
  }),
  defaultModel: z.string(),
  autonomyLevel: AutonomyLevelSchema,
  enabled: z.boolean(),
});
export type Agent = z.infer<typeof AgentSchema>;
