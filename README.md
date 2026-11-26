# Autopilot CD

**End-to-End CI/CD Pipeline with Monitoring**: push code and it gets tested, shipped, deployed and monitored on its own.

A Node.js (Express) REST API shipped with a GitOps workflow: **GitHub Actions** tests and builds it, **Docker Hub** stores the image, **ArgoCD** deploys it to **Kubernetes (Minikube)**, and **Prometheus + Grafana** monitor it.

```
 git push ──► GitHub Actions ──► Docker Hub
                │  lint, test        ▲ image :<sha>
                │  build & push ─────┘
                └─► commits new tag to k8s/deployment.yaml
                                   │
                    ArgoCD watches k8s/ ──► syncs to Minikube (2 replicas)
                                                    │ /metrics
                                     Prometheus ◄───┘ ──► Grafana dashboard
```

## Project structure

| Path | Purpose |
|---|---|
| `app/` | Express API: `/health`, `/api/items` CRUD, `/metrics` (prom-client) + Jest tests |
| `Dockerfile` | Multi-stage `node:18-alpine` build that runs as a non-root user |
| `docker-compose.yml` | Local stack: app + Prometheus + Grafana (pre-provisioned) |
| `k8s/` | Namespace, Deployment (probes, resource limits, hardening), Service, Ingress |
| `argocd/application.yaml` | ArgoCD app with automated sync, prune and self-heal |
| `monitoring/` | Prometheus scrape config, Grafana datasource/dashboard provisioning |
| `.github/workflows/ci.yml` | Lint → test → build & push → update manifest (GitOps) |

## API

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | `{ status, uptime, timestamp }` |
| GET | `/api/items` | List items |
| GET | `/api/items/:id` | Get one item |
| POST | `/api/items` | Create, body `{ "name": "..." }` |
| DELETE | `/api/items/:id` | Delete an item |
| GET | `/metrics` | Prometheus metrics |

## 1. Run locally

```bash
cd app
npm install
npm run lint
npm test          # Jest + supertest, with coverage
npm run dev       # nodemon on http://localhost:3000
```

## 2. Run with Docker Compose (app + monitoring)

```bash
docker compose up --build
```

- App: http://localhost:3000
- Prometheus: http://localhost:9090 (Status → Targets)
- Grafana: http://localhost:3001 (admin / admin). The dashboard **Autopilot CD - Overview** is pre-loaded.

To generate some traffic for the dashboard:

```bash
for i in $(seq 1 200); do curl -s localhost:3000/api/items > /dev/null; done
```

## 3. Set up CI/CD (GitHub Actions)

1. Push this folder to a GitHub repo (branch `main`).
2. Create a Docker Hub access token.
3. In the repo, open **Settings → Secrets and variables → Actions** and add:
   - `DOCKERHUB_USERNAME`
   - `DOCKERHUB_TOKEN`
4. Open **Settings → Actions → General → Workflow permissions** and choose **Read and write permissions**, so the pipeline can commit the new image tag.
5. Replace the placeholders:
   - `YOUR_DOCKERHUB_USERNAME` in `k8s/deployment.yaml` (CI also overwrites it on the first run)
   - `YOUR_GITHUB_USERNAME` in `argocd/application.yaml`

## 4. Deploy to Minikube with ArgoCD

```bash
minikube start
minikube addons enable ingress

# Install ArgoCD
kubectl create namespace argocd
kubectl apply -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml

# Get the admin password and open the UI at https://localhost:8080
kubectl -n argocd get secret argocd-initial-admin-secret -o jsonpath="{.data.password}" | base64 -d
kubectl port-forward svc/argocd-server -n argocd 8080:443

# Register the app. ArgoCD now deploys every change to k8s/
kubectl apply -f argocd/application.yaml

# Check it
kubectl get pods -n autopilot-cd
kubectl port-forward svc/autopilot-cd -n autopilot-cd 3000:3000
```

For the Ingress, add `<minikube ip> autopilot-cd.local` to your hosts file (with the Docker driver on Windows/macOS, run `minikube tunnel` and use `127.0.0.1`), then open http://autopilot-cd.local.

## Highlights

- **GitOps**: the cluster state lives in Git. CI commits immutable SHA image tags and ArgoCD reconciles the cluster, including drift self-healing.
- **Zero-downtime rollouts**: `maxUnavailable: 0`, readiness probes, and graceful `SIGTERM` handling.
- **Security**: non-root user, read-only root filesystem, all Linux capabilities dropped, no privilege escalation.
- **Observability**: request rate, status codes, p95 latency, memory, and uptime from custom and default prom-client metrics.
- **Small images**: multi-stage build with production dependencies only and a layer-cached `npm ci`.
