import { http, HttpResponse } from 'msw';
import {
  API_PREFIX,
  ENDPOINTS,
  type EndpointDefinition,
  PersonaSchema,
  SSE_PATH,
  encodeSseEvent,
} from '@flightdeck/contracts';
import { responseFor, subscribe } from './store';
import { AT } from './fixtures';
import { finopsHandlers } from './finops';
import { opsHandlers, opsSummary } from './ops';
import { efficiencyHandlers } from './efficiency';

export const handlers = [
  ...efficiencyHandlers,
  ...finopsHandlers,
  ...opsHandlers,
  http.get(SSE_PATH, ({ request }) => {
    const encoder = new TextEncoder();
    let unsubscribe: (() => void) | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let tick = 0;
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            encodeSseEvent({
              id: 'hello',
              at: AT,
              type: 'heartbeat',
              data: {},
            }),
          ),
        );
        unsubscribe = subscribe((event) =>
          controller.enqueue(encoder.encode(encodeSseEvent(event))),
        );
        timer = setInterval(() => {
          const summary = opsSummary(60, ++tick);
          controller.enqueue(
            encoder.encode(
              encodeSseEvent({
                id: 'ops-metrics-' + tick,
                at: summary.generatedAt,
                type: 'ops.metrics',
                data: { summary },
              }),
            ),
          );
        }, 5000);
        request.signal.addEventListener(
          'abort',
          () => {
            unsubscribe?.();
            clearInterval(timer);
            controller.close();
          },
          { once: true },
        );
      },
      cancel() {
        unsubscribe?.();
        clearInterval(timer);
      },
    });
    return new HttpResponse(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  }),
  ...Object.values(ENDPOINTS).map((definition) => {
    const endpoint: EndpointDefinition = definition;
    return http[endpoint.method.toLowerCase() as 'get' | 'post' | 'patch'](
      `${API_PREFIX}${endpoint.path}`,
      async ({ params, request }) => {
        try {
          const rawBody: unknown = endpoint.body ? await request.json() : {};
          const body = endpoint.body?.parse(rawBody) ?? {};
          const parsedParams = endpoint.params?.parse(params) ?? {};
          const query = new URL(request.url).searchParams;
          endpoint.query?.parse(Object.fromEntries(query));
          const persona = PersonaSchema.catch('maya_em').parse(
            request.headers.get('X-Flightdeck-Persona'),
          );
          const payload = responseFor(
            definition.id,
            parsedParams as Record<string, string>,
            query,
            body as Record<string, unknown>,
            persona,
          );
          if (payload === undefined)
            return HttpResponse.json(
              {
                error: {
                  code: 'not_found',
                  message: 'This demo record was not found.',
                },
              },
              { status: 404 },
            );
          return HttpResponse.json(endpoint.response.parse(payload));
        } catch (error) {
          return HttpResponse.json(
            {
              error: {
                code: 'bad_request',
                message:
                  error instanceof Error
                    ? error.message
                    : 'Demo request failed',
              },
            },
            { status: 400 },
          );
        }
      },
    );
  }),
];
