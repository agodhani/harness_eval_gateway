import { Link } from 'react-router-dom';
import { Icon, MetricHint } from '../components/ui';
import { usePresenter } from '../presenter/presenter';

const STATS = [
  {
    value: '17.6h',
    compare: 'vs 3.4h',
    label: 'P75 pickup wait for agentic PRs vs unassisted PRs',
    source:
      'LinearB 2026 benchmarks: 75th-percentile hours from PR open to first review, agentic vs unassisted PRs.',
  },
  {
    value: '+91%',
    compare: 'review time',
    label: 'at high-AI teams, while merged PRs rise 98%',
    source:
      'Faros AI, The AI Productivity Paradox: change in PR review time at teams with high AI adoption.',
  },
  {
    value: '32.7%',
    compare: 'vs 84.4%',
    label: 'of AI PRs merge within 30 days vs unassisted PRs',
    source:
      'LinearB 2026 benchmarks: share of PRs merged within 30 days of opening.',
  },
] as const;
const PILLARS = [
  {
    icon: 'preflight',
    title: 'Pre-flight',
    text: 'Score ticket readiness, catch overlapping claims and forecast review minutes before an agent burns a token.',
  },
  {
    icon: 'approvals',
    title: 'In-flight',
    text: 'One policy for every vendor: taint tracking holds exfiltration, package policy denies hallucinated installs, breakers stop loops.',
  },
  {
    icon: 'arrivals',
    title: 'Landing',
    text: 'Evidence gates route each change by risk — auto-merge, bounce or a human with a landing card — inside review capacity.',
  },
  {
    icon: 'ledger',
    title: 'Proof',
    text: 'A signed, offline-verifiable ledger answers your auditor, your postmortem and your CFO from one black box.',
  },
] as const;

export function WhyPage() {
  const presenter = usePresenter();
  return (
    <div className="why">
      <section className="why-hero">
        <div className="eyebrow">WHY FLIGHTDECK</div>
        <h1>
          Agents made writing code cheap.
          <br />
          Reviewing it didn’t get cheaper.
        </h1>
        <p className="why-lede">
          Flightdeck is air traffic control for coding agents: one control plane
          that decides what flies, governs every action in flight and lands
          changes inside your team’s real review capacity — across every agent
          vendor.
        </p>
        <div className="row">
          {!presenter.active && (
            <button
              type="button"
              className="primary"
              onClick={() => {
                presenter.go(0);
                presenter.start();
              }}
            >
              Start guided demo <Icon name="arrow" size={14} />
            </button>
          )}
          <Link className="button" to="/tower">
            Open the Tower
          </Link>
        </div>
      </section>
      <section
        className="why-stats"
        aria-label="The review bottleneck"
        data-presenter="why-stat"
      >
        {STATS.map((s) => (
          <div className="why-stat" key={s.value}>
            <strong>{s.value}</strong>
            <MetricHint label={s.label} text={s.source} />
            <span className="why-compare">{s.compare}</span>
            <p>{s.label}</p>
          </div>
        ))}
        <p className="why-source small muted">
          Sources: LinearB 2026 Engineering Benchmarks (8.1M+ PRs, 4,800 teams)
          and Faros AI, The AI Productivity Paradox (10,000+ developers).
        </p>
      </section>
      <section className="why-pillars" aria-label="How Flightdeck helps">
        {PILLARS.map((p) => (
          <article className="why-pillar" key={p.title}>
            <span className="why-icon">
              <Icon name={p.icon} size={20} />
            </span>
            <h2>{p.title}</h2>
            <p>{p.text}</p>
          </article>
        ))}
      </section>
      <section className="why-outcome" aria-label="Demo outcome">
        <p>
          In five minutes: <strong>25 agent PRs</strong> become{' '}
          <strong>9 human reviews</strong>, an exfiltration attempt is{' '}
          <strong>held</strong>, a looping agent is{' '}
          <strong>paused at $12.40</strong>, and every decision is{' '}
          <strong>verifiable offline</strong>.
        </p>
      </section>
    </div>
  );
}
