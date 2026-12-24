import { z } from 'zod';
import { AgentIdSchema, PersonIdSchema } from '../ids';

export const API_PREFIX = '/flightdeck-api/api/v1';
export const ERROR_CODES = [
  'bad_request',
  'payload_too_large',
  'rate_limited',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'illegal_transition',
  'policy_denied',
  'sim_disabled',
  'internal',
] as const;
export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;
export const ErrorResponseSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
export function paginated<T extends z.ZodTypeAny>(schema: T) {
  return z.object({ items: schema.array(), nextCursor: z.string().optional() });
}
export const QueryBooleanSchema = z.preprocess(
  (value) => (value === 'true' ? true : value === 'false' ? false : value),
  z.union([z.boolean(), z.literal(0), z.literal(1)]).pipe(z.coerce.boolean()),
);
export type QueryBoolean = z.infer<typeof QueryBooleanSchema>;
export const ListQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type ListQuery = z.infer<typeof ListQuerySchema>;
export const ActorHeaderSchema = z
  .object({
    'x-flightdeck-actor': z.union([PersonIdSchema, AgentIdSchema]),
    authorization: z
      .string()
      .regex(/^Bearer \S+$/)
      .optional(),
  })
  .superRefine((headers, ctx) => {
    if (
      headers['x-flightdeck-actor'].startsWith('agent_') &&
      !headers.authorization
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['authorization'],
        message: 'Agents require a Bearer token',
      });
    }
  });
export type ActorHeader = z.infer<typeof ActorHeaderSchema>;
export const ENDPOINT_OWNERS = [
  'WS1',
  'WS2',
  'WS3',
  'WS4',
  'WS5',
  'M0',
] as const;
export const EndpointOwnerSchema = z.enum(ENDPOINT_OWNERS);
export type EndpointOwner = z.infer<typeof EndpointOwnerSchema>;
export interface EndpointDefinition {
  id: string;
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  summary: string;
  params?: z.AnyZodObject;
  query?: z.ZodTypeAny;
  body?: z.ZodTypeAny;
  response: z.ZodTypeAny;
  owner: EndpointOwner;
  simOnly?: boolean;
  headers?: typeof ActorHeaderSchema;
}
export function defineEndpoint<const T extends EndpointDefinition>(
  endpoint: T,
) {
  return {
    ...endpoint,
    headers: endpoint.method === 'GET' ? undefined : ActorHeaderSchema,
  };
}
