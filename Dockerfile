# Control-plane API image (FastAPI + SQLAlchemy + Alembic).
# Sandboxes use their own per-harness images (F4), not this one.
FROM python:3.12-slim

# uv for fast, lockfile-reproducible installs
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

# docker CLI — the orchestrator (F2) drives SandboxRuntime, which shells out
# to `docker` against the mounted /var/run/docker.sock (compose).
COPY --from=docker:cli /usr/local/bin/docker /usr/local/bin/docker

# kubectl — only used when SANDBOX_BACKEND=kubernetes (sandbox/kubernetes.py
# schedules sandboxes as pods instead of local containers).
COPY --from=registry.k8s.io/kubectl:v1.31.2 /bin/kubectl /usr/local/bin/kubectl

# AWS CLI — only for an EKS kubeconfig, whose exec credential plugin runs
# `aws eks get-token` (build with --build-arg INSTALL_AWS_CLI=1).
ARG INSTALL_AWS_CLI=0
RUN if [ "$INSTALL_AWS_CLI" = "1" ]; then \
      UV_TOOL_BIN_DIR=/usr/local/bin UV_TOOL_DIR=/opt/uv-tools uv tool install awscli; \
    fi

# git — task-input repo seeds (PR24) shallow-fetch public repos at
# provisioning time (sandbox/seeds.py `_git`). slim ships without it.
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install deps first for layer caching (dev deps excluded).
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev

COPY . .

ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1

EXPOSE 8000

CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]
