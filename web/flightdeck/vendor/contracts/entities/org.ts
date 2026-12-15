import { z } from 'zod';
import * as ids from '../ids';
import { SensitivitySchema, AreaTagSchema } from '../common';
export const PERSON_ROLES = [
  'dev',
  'reviewer',
  'em',
  'security',
  'platform',
  'finops',
  'devops',
] as const;
export const PersonRoleSchema = z.enum(PERSON_ROLES);
export type PersonRole = z.infer<typeof PersonRoleSchema>;
export const OrgSchema = z.object({ id: ids.OrgIdSchema, name: z.string() });
export type Org = z.infer<typeof OrgSchema>;
export const TeamSchema = z.object({
  id: ids.TeamIdSchema,
  orgId: ids.OrgIdSchema,
  name: z.string(),
  weeklyReviewMinutes: z.number(),
  triageRotation: ids.PersonIdSchema.array(),
});
export type Team = z.infer<typeof TeamSchema>;
export const PersonSchema = z.object({
  id: ids.PersonIdSchema,
  teamId: ids.TeamIdSchema,
  name: z.string(),
  handle: z.string(),
  roles: PersonRoleSchema.array(),
  reviewMinutesPerWeek: z.number(),
});
export type Person = z.infer<typeof PersonSchema>;
export const RepoSchema = z.object({
  id: ids.RepoIdSchema,
  name: z.string(),
  defaultBranch: z.string(),
  githubFullName: z.string().optional(),
});
export type Repo = z.infer<typeof RepoSchema>;
export const ServiceAreaSchema = z.object({
  id: ids.ServiceAreaIdSchema,
  repoId: ids.RepoIdSchema,
  name: z.string(),
  pathGlobs: z.string().array(),
  sensitivity: SensitivitySchema,
  tags: AreaTagSchema.array(),
  ownerTeamId: ids.TeamIdSchema,
  ownerIds: ids.PersonIdSchema.array(),
  hasRollback: z.boolean(),
  hasFeatureFlags: z.boolean(),
  testCoverage: z.number().min(0).max(1),
});
export type ServiceArea = z.infer<typeof ServiceAreaSchema>;
