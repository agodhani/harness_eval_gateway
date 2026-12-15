import { z } from 'zod';
import { PersonSchema, PersonRoleSchema } from '../entities/org';
import { AgentIdSchema, PersonIdSchema, IsoDateTimeSchema } from '../ids';
import { PersonaSchema } from '../common';
import { defineEndpoint } from './common';

export const SessionSchema = z.object({
  person: PersonSchema.optional(),
  demo: z.boolean(),
  oidcConfigured: z.boolean(),
});
export const DemoLoginSchema = z.object({ persona: PersonaSchema });
export const MembersSchema = z.object({ items: PersonSchema.array() });
export const MemberParamsSchema = z.object({ id: PersonIdSchema });
export const MemberRolesSchema = z.object({
  roles: PersonRoleSchema.array().nonempty(),
});
export const AgentTokenParamsSchema = z.object({ id: AgentIdSchema });
export const CreateAgentTokenSchema = z.object({
  agentId: AgentIdSchema,
  expiresInDays: z.number().int().min(1).max(90).default(30),
});
export const AgentTokenInfoSchema = z.object({
  agentId: AgentIdSchema,
  createdAt: IsoDateTimeSchema,
  expiresAt: IsoDateTimeSchema,
  lastUsedAt: IsoDateTimeSchema.nullable(),
  revokedAt: IsoDateTimeSchema.nullable(),
});
export const AgentTokensSchema = z.object({
  items: AgentTokenInfoSchema.array(),
});
export const CreatedAgentTokenSchema = z.object({
  token: z.string(),
  info: AgentTokenInfoSchema,
});
export const AUTH_ENDPOINTS = {
  session: defineEndpoint({
    id: 'session',
    method: 'GET',
    path: '/auth/session',
    owner: 'WS1',
    summary: 'Current verified identity',
    response: SessionSchema,
  }),
  demoLogin: defineEndpoint({
    id: 'demoLogin',
    method: 'POST',
    path: '/auth/demo-login',
    owner: 'WS1',
    summary: 'Local demo login only',
    body: DemoLoginSchema,
    response: SessionSchema,
  }),
  logout: defineEndpoint({
    id: 'logout',
    method: 'POST',
    path: '/auth/logout',
    owner: 'WS1',
    summary: 'Revoke session',
    response: SessionSchema,
  }),
  members: defineEndpoint({
    id: 'members',
    method: 'GET',
    path: '/members',
    owner: 'WS1',
    summary: 'Members and roles',
    response: MembersSchema,
  }),
  setMemberRoles: defineEndpoint({
    id: 'setMemberRoles',
    method: 'PATCH',
    path: '/members/:id/roles',
    owner: 'WS1',
    summary: 'Set roles',
    params: MemberParamsSchema,
    body: MemberRolesSchema,
    response: PersonSchema,
  }),
  agentTokens: defineEndpoint({
    id: 'agentTokens',
    method: 'GET',
    path: '/agent-tokens',
    owner: 'WS1',
    summary: 'Agent token metadata',
    response: AgentTokensSchema,
  }),
  createAgentToken: defineEndpoint({
    id: 'createAgentToken',
    method: 'POST',
    path: '/agent-tokens',
    owner: 'WS1',
    summary: 'Create or rotate agent token',
    body: CreateAgentTokenSchema,
    response: CreatedAgentTokenSchema,
  }),
  revokeAgentToken: defineEndpoint({
    id: 'revokeAgentToken',
    method: 'DELETE',
    path: '/agent-tokens/:id',
    owner: 'WS1',
    summary: 'Revoke agent token',
    params: AgentTokenParamsSchema,
    response: z.object({ ok: z.boolean() }),
  }),
} as const;
