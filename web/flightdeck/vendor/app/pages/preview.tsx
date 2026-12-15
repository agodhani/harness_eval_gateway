import { Link, useParams } from 'react-router-dom';
import { PageHeader, Panel, Badge } from '../components/ui';
export function PreviewPage() {
  const { id } = useParams();
  return (
    <>
      <PageHeader
        title="Refunds preview"
        eyebrow="ISOLATED DEMO PREVIEW"
        description={`Static offline preview for ${id}. Not a production payment system.`}
      >
        <Link className="button" to="/arrivals">
          ← Back to arrivals
        </Link>
      </PageHeader>
      <Panel
        title="Acme Pay · refund details"
        meta={<Badge tone="green">Idempotency protected</Badge>}
      >
        <div className="panel-body">
          <h3>Refund confirmed</h3>
          <p className="muted space-top">
            $49.00 USD returned to the original payment method.
          </p>
          <div className="notice green space-top">
            Duplicate requests return this same refund. No double charges.
          </div>
          <p className="pill-note space-top">
            Preview is illustrative. No payment APIs are called.
          </p>
        </div>
      </Panel>
    </>
  );
}
