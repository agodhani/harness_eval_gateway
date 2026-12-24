import { createContext, useContext, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  PERSONAS,
  PERSONA_DEFAULT_ROUTE,
  PersonaSchema,
  type Persona,
  AUTH_ENDPOINTS,
} from '@flightdeck/contracts';
import { apiCall } from './api/client';

export const PERSONA_STORAGE_KEY = 'flightdeck.persona';
export const PERSONA_LABELS: Record<Persona, string> = {
  maya_em: 'Maya (EM)',
  dev_reviewer: 'Dev (Reviewer)',
  priya_dev: 'Priya (Developer)',
  sam_security: 'Sam (Security)',
  lee_platform: 'Lee (Platform)',
  finn_finops: 'Finn (FinOps)',
  dana_devops: 'Dana (DevOps)',
};
export const PERSONA_PREVIEWS: Record<Persona, string> = {
  dana_devops: 'Gateway health, latency, quotas and operational alerts',
  finn_finops:
    'Monthly budgets, burn vs forecast, cost per merged change & invoice reconciliation',
  maya_em: 'Tower runway & approvals',
  dev_reviewer: 'Arrivals & reviews',
  priya_dev: 'Pre-flight & agent runs',
  sam_security: 'Taint holds & policy',
  lee_platform: 'Integrations & tokens',
};

const PersonaContext = createContext<
  | { persona: Persona; setPersona: (persona: Persona) => Promise<void> }
  | undefined
>(undefined);

function savedPersona(): Persona {
  try {
    const saved = PersonaSchema.safeParse(
      localStorage.getItem(PERSONA_STORAGE_KEY),
    );
    if (saved.success) return saved.data;
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
  return PERSONAS[0];
}

export function PersonaProvider({ children }: { children: ReactNode }) {
  const [persona, updatePersona] = useState<Persona>(savedPersona);
  const navigate = useNavigate();
  async function setPersona(value: Persona) {
    const next = PersonaSchema.parse(value);
    if ((globalThis as { __FLIGHTDECK_MOCK__?: boolean }).__FLIGHTDECK_MOCK__ !== true)
      await apiCall(AUTH_ENDPOINTS.demoLogin, { body: { persona: next } });
    updatePersona(next);
    try {
      localStorage.setItem(PERSONA_STORAGE_KEY, next);
    } catch {
      /* Keep the in-memory selection. */
    }
    navigate(PERSONA_DEFAULT_ROUTE[next]);
  }
  return (
    <PersonaContext.Provider value={{ persona, setPersona }}>
      {children}
    </PersonaContext.Provider>
  );
}

export function usePersona() {
  const context = useContext(PersonaContext);
  if (!context) throw new Error('usePersona requires PersonaProvider');
  return context;
}
