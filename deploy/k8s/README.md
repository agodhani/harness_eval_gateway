# Running sandboxes on Kubernetes

By default every sandbox is a container on the one Docker host that runs the
stack, so that host caps how big a run can get. With
`SANDBOX_BACKEND=kubernetes` each sandbox (and each judge) is a **pod**, and
the cluster places it on whichever node has room. On a managed cluster with
an autoscaler (EKS + Cluster Autoscaler or Karpenter, GKE, AKS) nodes are
added while a large matrix is pending and removed when it finishes.

Nothing else moves: the API/orchestrator, gateway, Postgres and the `data/`
tree stay where they are (compose on a VM, or Deployments in the cluster).
No shared volume is needed — workspaces are streamed to and from pods over
the Kubernetes API (`sandbox/kubernetes.py`).

## What you need

- `kubectl` access for the control plane (kubeconfig, or the
  `heg-orchestrator` ServiceAccount when the API runs in the cluster).
- Sandbox images in a registry the nodes can pull from. The harness images
  (`heg-sandbox`, `heg-claude-code`, ...) are built locally by default:
  push them, then set `K8S_IMAGE_REGISTRY`.
- A route from pods to the gateway under the name `gateway:8080`.

## Setup

```bash
kubectl apply -f deploy/k8s/sandbox-namespace.yaml
# gateway inside the cluster (namespace heg):
kubectl apply -f deploy/k8s/gateway-in-cluster.yaml
# ...or outside it — edit the address first:
kubectl apply -f deploy/k8s/gateway-external.yaml
```

Then start the control plane with:

| Variable | Meaning |
|---|---|
| `SANDBOX_BACKEND=kubernetes` | schedule sandboxes as pods (`docker` = default) |
| `RUN_MAX_CONCURRENT` | runs executing at once (default 1). Raise it so several large runs proceed in parallel |
| `K8S_NAMESPACE` | sandbox namespace (default `heg-sandboxes`) |
| `K8S_CONTEXT` | kubeconfig context; empty = current / in-cluster |
| `K8S_IMAGE_REGISTRY` | prefix for bare image names, e.g. `1234.dkr.ecr.us-east-1.amazonaws.com/heg` |
| `K8S_IMAGE_PULL_POLICY`, `K8S_IMAGE_PULL_SECRET` | passed to the pod |
| `K8S_NODE_SELECTOR`, `K8S_TOLERATIONS` | JSON; pin sandboxes to a dedicated (spot) node group |
| `K8S_CPU_REQUEST`, `K8S_MEMORY_REQUEST`, `K8S_CPU_LIMIT`, `K8S_MEMORY_LIMIT` | per-sandbox resources; requests are what the autoscaler sizes nodes from |
| `K8S_POD_START_TIMEOUT_SECONDS` | scheduling + image-pull budget per pod (default 600, covers a node scale-up) |

With docker-compose, also set `HEG_KUBECONFIG=/path/to/kubeconfig` (mounted
read-only into the api container).

Also set `SPAWN_MIN_FREE_MEM_MB=0`: that gate measures the control-plane
host's memory, which no longer hosts the sandboxes. Use a hosted model
provider for large runs — `SANDBOX_MAX_CONCURRENT_LOCAL` still throttles
all-Ollama runs to what one local model server can serve.

## AWS (EKS) outline

1. `eksctl create cluster --name heg --managed --nodes-min 1 --nodes-max 20`
   and install Cluster Autoscaler or Karpenter; enable the VPC CNI network
   policy agent so the egress lockdown is enforced.
2. Create ECR repositories, push the sandbox images, set
   `K8S_IMAGE_REGISTRY` to the ECR prefix.
3. Run the control plane on an EC2 instance in the same VPC with
   docker-compose and `gateway-external.yaml` pointing at its private IP
   (same IP in the NetworkPolicy's ipBlock) — or as Deployments in the
   cluster with `gateway-in-cluster.yaml`.
   An `aws eks update-kubeconfig` kubeconfig gets its token from the AWS
   CLI, so build the api image with it: `INSTALL_AWS_CLI=1 docker compose
   build api`. Credentials come from the instance role (set the instance's
   IMDS hop limit to 2 so containers can reach it) or from `AWS_*`
   variables in `.env`.
4. Optional: a tainted spot node group for sandboxes, selected with
   `K8S_NODE_SELECTOR` / `K8S_TOLERATIONS`.

## Try it locally (kind)

```bash
kind create cluster --name heg
kind load docker-image heg-sandbox:latest --name heg

# Point the gateway Service at the compose gateway: in gateway-external.yaml
# set the address to the `kind` docker network's bridge IP
# (docker network inspect kind) and keep port 8081 — or, if you publish the
# gateway on another host port, use that port. Put the same address in the
# NetworkPolicy's ipBlock in sandbox-namespace.yaml (and the port, if not
# 8081), then apply both.
kubectl apply -f deploy/k8s/sandbox-namespace.yaml
kubectl apply -f deploy/k8s/gateway-external.yaml

# A kubeconfig the api container can use: the cluster's in-network address.
kind get kubeconfig --internal --name heg > /tmp/heg-kubeconfig

SANDBOX_BACKEND=kubernetes K8S_IMAGE_PULL_POLICY=IfNotPresent \
  SPAWN_MIN_FREE_MEM_MB=0 HEG_KUBECONFIG=/tmp/heg-kubeconfig \
  docker compose up -d
docker network connect kind "$(docker compose ps -q api)"
```

Check the route before submitting a run: a pod in `heg-sandboxes` labelled
`app.kubernetes.io/name: heg-sandbox` should get `200` from
`http://gateway:8080/health`.

If the browser loses `localhost:8001` after the api container joins the
second network (IPv6 reset), use `NEXT_PUBLIC_API_URL=http://127.0.0.1:8001`
for the web app.

## Limits today

- Exec scoring (`heg-exec`) and live previews still run on the control
  plane's own Docker daemon; without one they report as skipped.
- The orchestrator is still one process: it survives sandbox scale, not its
  own restart mid-run (same startup sweep as with Docker).
- Follow-up turns ("Add next prompt") respawn from the stored snapshot, so
  they work the same on either backend.
