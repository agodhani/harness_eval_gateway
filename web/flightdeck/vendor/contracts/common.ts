import { z } from 'zod';
export const SENSITIVITIES = ['low', 'medium', 'high', 'critical'] as const;
export const SensitivitySchema = z.enum(SENSITIVITIES);
export type Sensitivity = z.infer<typeof SensitivitySchema>;
export const AREA_TAGS = ['auth', 'payments', 'pii', 'ci', 'infra'] as const;
export const AreaTagSchema = z.enum(AREA_TAGS);
export type AreaTag = z.infer<typeof AreaTagSchema>;
export const ACTOR_TYPES = ['person', 'agent', 'system'] as const;
export const ActorTypeSchema = z.enum(ACTOR_TYPES);
export type ActorType = z.infer<typeof ActorTypeSchema>;
export const ActorSchema = z.object({ type: ActorTypeSchema, id: z.string() });
export type Actor = z.infer<typeof ActorSchema>;
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export const HttpMethodSchema = z.enum(HTTP_METHODS);
export type HttpMethod = z.infer<typeof HttpMethodSchema>;
export const RISK_TIERS = [
  'T0_trivial',
  'T1_low',
  'T2_standard',
  'T3_high',
  'T4_critical',
] as const;
export const RiskTierSchema = z.enum(RISK_TIERS);
export type RiskTier = z.infer<typeof RiskTierSchema>;
export const PERSONAS = [
  'maya_em',
  'dev_reviewer',
  'priya_dev',
  'sam_security',
  'lee_platform',
  'finn_finops',
  'dana_devops',
] as const;
export const PersonaSchema = z.enum(PERSONAS);
export type Persona = z.infer<typeof PersonaSchema>;
export const PERSONA_DEFAULT_ROUTE = {
  maya_em: '/tower',
  dev_reviewer: '/arrivals',
  priya_dev: '/preflight',
  sam_security: '/approvals',
  lee_platform: '/context',
  finn_finops: '/outcomes/spend',
  dana_devops: '/ops',
} as const satisfies Record<Persona, string>;
export const SIM_SCENARIOS = [
  'flood',
  'injection',
  'collision',
  'looper',
  'incident',
  'review-pattern',
] as const;
export const SimScenarioSchema = z.enum(SIM_SCENARIOS);
export type SimScenario = z.infer<typeof SimScenarioSchema>;
