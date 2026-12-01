# AWS Bedrock

Bedrock uses one AWS connection per Harness workspace. The control API does
not have per-user authentication: enable this only on a trusted deployment
behind access controls and HTTPS. Anyone who can manage the workspace can
change its connection or launch runs that incur AWS charges.

1. Generate a Fernet key:
   `uv run python -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())'`.
   Set `BEDROCK_ENCRYPTION_KEY` in the Compose `.env`, or export it for both
   the API and gateway when running them directly. Keep the same key in both
   processes. Run the usual database migration (`uv run alembic upgrade head`).
   Without a key the integration is disabled; replacing a lost key requires
   reconnecting the AWS account.
2. Open **Bedrock** in the top navigation. Enter the region, access key ID,
   and secret access key. For temporary AWS credentials, also enter the session
   token and replace the connection when it expires. **Test credentials**
   checks discovery without saving or invoking a model; **Save connection**
   validates and stores the encrypted credentials. **Disconnect** deletes
   the stored connection.
3. In **New run**, choose **bedrock** as the participant or evaluator model
   provider and select a model. Suite launchers also suggest discovered
   model IDs. The gateway routes IDs like
   `bedrock/anthropic.claude-3-haiku-20240307-v1:0` or
   `bedrock/us.anthropic.claude-3-5-sonnet-20241022-v2:0` to AWS without a
   `PROVIDER_ROUTES` entry.

Use credentials with a least-privilege IAM policy. Discovery requires
`bedrock:ListFoundationModels`; optionally allow
`bedrock:GetFoundationModelAvailability` to filter unavailable foundation
models and `bedrock:ListInferenceProfiles` to include active profiles.
Discovery does not make a paid invocation or guarantee that an IAM
principal can invoke each listed model. Allow `bedrock:InvokeModel` and
`bedrock:InvokeModelWithResponseStream` for the models or profiles you
intend to use, including the required destination regions for a
cross-region profile. AWS model access and terms may also apply.

Bedrock supports text chat, streaming, and tool calls via the gateway's
`POST /v1/chat/completions`, not the native Anthropic Messages or OpenAI
Responses APIs. Use a chat-compatible harness such as Prompt or Miniloop,
and choose models that support the options you need. The gateway meters
reported tokens; set model rates in the existing price book for cost
estimates and cost budgets. Bedrock traffic is not replayed from the
gateway cache.
