import { useEffect, useRef, useState } from 'react';
import {
  SSE_PATH,
  SSE_EVENT_TYPES,
  SseEventSchema,
  type SseEvent,
} from '@flightdeck/contracts';

export function useEventStream(onEvent?: (event: SseEvent) => void) {
  const [lastEvent, setLastEvent] = useState<SseEvent>();
  const [error, setError] = useState<Error>();
  const [connected, setConnected] = useState(false);
  const callback = useRef(onEvent);
  useEffect(() => {
    callback.current = onEvent;
  }, [onEvent]);
  useEffect(() => {
    const source = new EventSource(SSE_PATH);
    source.onopen = () => {
      setConnected(true);
      setError(undefined);
    };
    const receive = (message: Event) => {
      let event: SseEvent;
      try {
        event = SseEventSchema.parse(
          JSON.parse((message as MessageEvent<string>).data),
        );
      } catch {
        setError(new Error('Invalid Flightdeck stream event'));
        return;
      }
      setError(undefined);
      setConnected(true);
      setLastEvent(event);
      callback.current?.(event);
    };
    for (const type of SSE_EVENT_TYPES) source.addEventListener(type, receive);
    source.onerror = () => {
      setConnected(false);
      setError(new Error('Flightdeck stream disconnected'));
    };
    return () => {
      for (const type of SSE_EVENT_TYPES)
        source.removeEventListener(type, receive);
      source.close();
    };
  }, []);
  return { lastEvent, error, connected };
}
