import {
  ENDPOINTS,
  type GetOrgResponse,
  type Persona,
  type SimScenario,
} from '@flightdeck/contracts';
import { apiCall } from '../api/client';

type StepContext = {
  org?: GetOrgResponse;
  headers: Record<string, string>;
};
export type PresenterStep = {
  id: string;
  time: string;
  beat: string;
  title: string;
  persona: Persona;
  /** Team name to select; empty string selects all teams. */
  team: string;
  scenario?: SimScenario;
  route: string | ((ctx: StepContext) => Promise<string>);
  /** Screen shown immediately while the scenario runs or a dynamic route resolves. */
  stage?: string;
  /** Start this step's scenario in the background while the previous step is shown. */
  prefetch?: boolean;
  /** `data-presenter` key of the element to highlight. */
  target: string;
  /** One-sentence buyer value. */
  value: string;
  stat?: string;
  line: string;
};

async function pausedLooper({ org, headers }: StepContext) {
  const looper = org?.agents.find((a) => a.name === 'expensive-looper')?.id;
  const runs = await apiCall(ENDPOINTS.listRuns, {
    headers,
    query: { limit: 200 },
  });
  const run = runs.items.find(
    (r) => r.state === 'paused' && (!looper || r.agentId === looper),
  );
  return run ? `/runs/${run.id}` : '/runs';
}
async function incidentTrace({ headers }: StepContext) {
  const incidents = await apiCall(ENDPOINTS.listIncidents, { headers });
  const id = incidents.items[0]?.id;
  return id ? `/outcomes?trace=${id}` : '/outcomes';
}
async function highRiskLanding({ headers }: StepContext) {
  const arrivals = await apiCall(ENDPOINTS.getArrivals, { headers });
  const item = arrivals.lanes.high_risk[0] ?? arrivals.lanes.standard[0];
  return item ? `/changesets/${item.changeSet.id}` : '/arrivals';
}

/** The §4.11 five-minute script, preceded by the "Why Flightdeck" slide. */
export const PRESENTER_STEPS: PresenterStep[] = [
  {
    id: 'why',
    time: '0:00',
    beat: 'Why Flightdeck',
    title: 'Agents made writing code cheap',
    persona: 'maya_em',
    team: '',
    route: '/why',
    target: 'why-stat',
    value:
      'Review, not code generation, is now the bottleneck — Flightdeck manages agents as air traffic so review capacity is spent where it matters.',
    stat: 'Agentic PRs wait 17.6h for pickup at P75 vs 3.4h unassisted',
    line: 'Agents made writing code cheap. Reviewing it didn’t get cheaper.',
  },
  {
    id: 'tower',
    time: '0:00–0:30',
    beat: 'The problem',
    title: 'One tower for every agent vendor',
    persona: 'maya_em',
    team: 'Payments',
    route: '/tower',
    target: 'runway',
    value:
      'Maya sees review capacity as a runway — Payments is already at 78% before the next wave of agent PRs lands.',
    stat: 'PR review time is up 91% at high-AI teams',
    line: 'Review time is up 91% at high-AI teams.',
  },
  {
    id: 'preflight',
    time: '0:30–1:15',
    beat: 'Pre-flight',
    title: 'Decide what should fly before it burns tokens',
    persona: 'maya_em',
    team: '',
    route: '/preflight',
    target: 'narrated-ticket',
    value:
      'Readiness scoring sends vague tickets like ENG-160 to humans and flags overlap on RefundService.create before an agent spends a dollar.',
    line: 'We decide what agents should fly before they burn tokens.',
  },
  {
    id: 'injection',
    time: '1:15–2:15',
    beat: 'In-flight: injection',
    title: 'Untrusted input taints the run',
    persona: 'sam_security',
    team: '',
    scenario: 'injection',
    route: '/approvals',
    target: 'injection-hold',
    value:
      'Flightdeck holds the exfiltration POST and denies the hallucinated left-padx package because the run read untrusted input — no injection detector required.',
    stat: '45% of AI code samples fail security tests',
    line: 'Flightdeck doesn’t need to detect the injection. It notices the run read untrusted input and stops the exfil step.',
  },
  {
    id: 'looper',
    time: '2:15–2:45',
    beat: 'Breaker',
    title: 'Budgets tied to progress',
    persona: 'maya_em',
    team: '',
    scenario: 'looper',
    route: pausedLooper,
    stage: '/runs',
    target: 'budget',
    value:
      'The breaker paused the looping agent after 9 turns without progress at $12.40, and one click re-dispatches the ticket to another vendor.',
    line: 'Budgets per task, tied to progress, not just a token cap.',
  },
  {
    id: 'flood',
    time: '2:45–3:15',
    beat: 'Landing: flood',
    title: '25 arrivals, 9 human reviews',
    persona: 'maya_em',
    team: 'Payments',
    scenario: 'flood',
    prefetch: true,
    route: '/arrivals',
    target: 'arrivals',
    value:
      'Evidence gates auto-merge low-risk changes and bounce 9 PRs missing evidence before a human ever sees them, so reviewers only get changes worth their time.',
    stat: 'Agentic PRs wait 17.6h vs 3.4h for unassisted PRs (P75)',
    line: '25 arrivals became 9 human reviews, each with evidence we verified ourselves. When reviewers are full, dispatch waits.',
  },
  {
    id: 'landing',
    time: '3:15–3:45',
    beat: 'Landing card',
    title: 'Review with evidence, not promises',
    persona: 'maya_em',
    team: '',
    route: highRiskLanding,
    stage: '/arrivals',
    target: 'diff-preview',
    value:
      'Reviewers open a risk-ranked file tree, the exact hunks to read and ledger-verified evidence chips instead of a 400-line wall of agent code.',
    stat: 'AI-assisted PRs are 408 lines vs 157 unassisted at P75',
    line: 'Reviewers read the riskiest hunks first, backed by evidence from the ledger.',
  },
  {
    id: 'learning',
    time: '3:45–4:20',
    beat: 'Learning loop',
    title: 'Review feedback becomes context',
    persona: 'maya_em',
    team: '',
    scenario: 'review-pattern',
    route: '/context',
    target: 'proposals',
    value:
      'A third rejected fetch PR becomes a proposed rule that every agent vendor receives through get_run_context and AGENTS.md — fixed once, not per tool.',
    line: 'Review feedback becomes context for every agent vendor, once.',
  },
  {
    id: 'incident',
    time: '4:20–4:35',
    beat: 'After: incident',
    title: 'Blast radius in one click',
    persona: 'maya_em',
    team: '',
    scenario: 'incident',
    route: incidentTrace,
    stage: '/outcomes',
    target: 'incident-trace',
    value:
      'One click traces the incident to the agent, model, policy version and approver behind it, then records the revert.',
    stat: 'A 25% rise in AI adoption tracks with −7.2% delivery stability (DORA 2024)',
    line: 'Every run has a black box.',
  },
  {
    id: 'ledger',
    time: '4:35–4:50',
    beat: 'After: proof',
    title: 'A signed, tamper-evident ledger',
    persona: 'maya_em',
    team: '',
    route: '/ledger',
    target: 'ledger-verify',
    value:
      'Every decision lands in an Ed25519-signed hash chain your SOC 2 auditor can verify offline — tamper one row and verification names the exact sequence.',
    line: 'That covers your SOC 2 auditor and your postmortem.',
  },
  {
    id: 'outcomes',
    time: '4:50–5:00',
    beat: 'After: outcomes',
    title: 'What agents really cost',
    persona: 'maya_em',
    team: '',
    route: '/outcomes',
    target: 'dora',
    value:
      'Cost per merged change by agent and DORA segmented by author type show the CFO where agent spend pays off.',
    stat: 'Only 32.7% of AI PRs merge within 30 days vs 84.4% unassisted',
    line: 'And your CFO: what each agent costs per merged change.',
  },
];
