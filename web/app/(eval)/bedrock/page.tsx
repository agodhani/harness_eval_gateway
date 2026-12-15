"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Badge, Card, EmptyState, ErrorNote, InfoNote, Loading } from "@/components/ui";
import {
  ApiError,
  disconnectBedrock,
  getBedrockConnection,
  getModels,
  testBedrockConnection,
  saveBedrockConnection,
  type BedrockConnection,
  type ModelInfo,
} from "@/lib/api";

export default function BedrockPage() {
  const [connection, setConnection] = useState<BedrockConnection | null>(null);
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  function errorMessage(err: unknown): string {
    return err instanceof ApiError ? err.detail : "Could not complete this Bedrock operation.";
  }

  useEffect(() => {
    let active = true;
    getBedrockConnection()
      .then(async (status) => {
        if (!active) return;
        setConnection(status);
        if (status.region) {
          const catalog = await getModels("bedrock");
          if (active) setModels(catalog.models);
        }
      })
      .catch((err) => { if (active) setError(errorMessage(err)); });
    return () => { active = false; };
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const native = event.nativeEvent as SubmitEvent;
    const testing = native.submitter?.getAttribute("value") === "test";
    const credentials = {
      region: String(values.get("region")).trim(),
      access_key_id: String(values.get("access_key_id")).trim(),
      secret_access_key: String(values.get("secret_access_key")).trim(),
      session_token: String(values.get("session_token")).trim() || undefined,
    };
    void run(async () => {
      if (testing) {
        const discovered = await testBedrockConnection(credentials);
        setNotice(`AWS returned ${discovered.length} model${discovered.length === 1 ? "" : "s"}. Credentials were not saved.`);
      } else {
        const discovered = await saveBedrockConnection(credentials);
        form.reset();
        setConnection({ enabled: true, region: credentials.region });
        setModels(discovered);
        setNotice("Bedrock connection saved.");
      }
    });
  }

  return (
    <main className="container">
      <div className="page-header">
        <div>
          <span className="kicker">Workspace · model providers</span>
          <h1>AWS Bedrock</h1>
          <p className="subtitle">Connect your AWS account to use Bedrock models in evaluation runs.</p>
        </div>
        <Link className="btn btn--sm" href="/submit">New run →</Link>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {notice && <p role="status">{notice}</p>}
      {!connection && !error && <Loading label="Checking Bedrock connection…" />}
      {connection && !connection.enabled && (
        <InfoNote>Bedrock is disabled. Ask the workspace operator to configure <code>BEDROCK_ENCRYPTION_KEY</code>.</InfoNote>
      )}
      {connection?.enabled && (
        <>
          <Card title="AWS credentials" actions={connection.region && <Badge tone="teal">Connected · {connection.region}</Badge>}>
            <p className="faint">This connection is shared by runs on this workspace. Credentials are encrypted and never displayed after saving.</p>
            <form onSubmit={submit} autoComplete="off" key={connection.region ?? ""}>
              <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
                <div className="field">
                  <label className="field__label" htmlFor="region">AWS region</label>
                  <input className="input mono" id="region" name="region" placeholder="us-east-1" defaultValue={connection.region ?? ""} maxLength={40} required />
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="access_key_id">Access key ID</label>
                  <input className="input mono" type="password" id="access_key_id" name="access_key_id" maxLength={128} required />
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="secret_access_key">Secret access key</label>
                  <input className="input mono" type="password" id="secret_access_key" name="secret_access_key" maxLength={256} required />
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="session_token">Session token <span className="faint">(temporary credentials only)</span></label>
                  <input className="input mono" type="password" id="session_token" name="session_token" maxLength={16384} />
                </div>
                <div className="row" style={{ marginTop: "1rem" }}>
                  <button className="btn btn--primary" type="submit" value="save">{connection.region ? "Replace connection" : "Save connection"}</button>
                  <button className="btn" type="submit" value="test">Test credentials</button>
                  {connection.region && (
                    <button className="btn btn--ghost" type="button" onClick={() => void run(async () => {
                      await disconnectBedrock();
                      setConnection({ enabled: true, region: null });
                      setModels(null);
                      setNotice("Bedrock connection removed.");
                    })}>Disconnect</button>
                  )}
                </div>
              </fieldset>
            </form>
          </Card>
          {connection.region && (
            <Card title="Discovered models" actions={
              <button className="btn btn--sm" type="button" disabled={busy} onClick={() => void run(async () => {
                setModels((await getModels("bedrock")).models);
                setNotice("Bedrock model catalog refreshed.");
              })}>Refresh models</button>
            }>
              <p className="faint">Choose <strong>bedrock</strong> in a run’s model picker. Being listed does not guarantee that your IAM role can invoke a model.</p>
              {models === null ? (!error && <Loading label="Discovering models…" />) : models.length ? (
                <ul>
                  {models.map((model) => (
                    <li key={model.id}><code style={{ overflowWrap: "anywhere" }}>{model.id}</code> {typeof model.name === "string" && <span className="faint"> — {model.name}</span>}</li>
                  ))}
                </ul>
              ) : <EmptyState>No Bedrock models found. Check the AWS region and model access.</EmptyState>}
            </Card>
          )}
        </>
      )}
    </main>
  );
}
