# Autopilot CD

**End-to-End CI/CD Pipeline with Monitoring**: push code and it gets tested, shipped, deployed and monitored on its own.

A Node.js (Express) REST API shipped with a GitOps workflow: **GitHub Actions** tests and builds it, **Docker Hub** stores the image, **ArgoCD** deploys it to **Kubernetes (Minikube)**, and **Prometheus + Grafana** monitor it.

```
 git push ──► GitHub Actions ──► Docker Hub
                │  lint, test        ▲ image :<sha>
                │  build & push ─────┘
                └─► prints the new tag on the run summary
                                   │
              you update k8s/deployment.yaml and push (manual approval)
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
4. Replace the placeholders:
   - `YOUR_DOCKERHUB_USERNAME` in `k8s/deployment.yaml`
   - `YOUR_GITHUB_USERNAME` in `argocd/application.yaml`

### Releasing a new version (manual deploy step)

The pipeline builds and pushes the image but does not deploy it. You decide when to release:

1. Push code. When the run passes, open it in the **Actions** tab. The **Summary** page shows the new line, for example `image: <user>/autopilot-cd:a1b2c3d`.
2. Put that line in `k8s/deployment.yaml`, then:
   ```bash
   git pull
   git add k8s/deployment.yaml
   git commit -m "deploy: autopilot-cd a1b2c3d"
   git push
   ```
3. ArgoCD sees the change and rolls it out. Pushes that only change `k8s/` don't trigger a rebuild.

To roll back, set the tag back to an earlier commit ID and push.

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

## Troubleshooting

| Problem | Fix |
|---|---|
| `minikube start` fails with *"Docker Desktop has only XXXXMB memory"* | Ask for less memory than Docker has, for example `minikube start --memory=3072` |
| `base64: invalid input` when getting the ArgoCD password in PowerShell | Decode it in PowerShell instead: `[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String((kubectl -n argocd get secret argocd-initial-admin-secret -o jsonpath="{.data.password}")))` |
| Browser shows *"Your connection is not private"* on https://localhost:8080 | Expected, because ArgoCD uses a self-signed certificate locally. Click **Advanced → Proceed** |
| CI fails at *Log in to Docker Hub* with *"Username and password required"* | Add `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` as **Repository secrets** (not Variables) |
| CI fails to push with *"insufficient scopes"* | Create a new Docker Hub token with **Read & Write** access |
| Docker freezes or image pulls hang | Usually a full disk. Move Docker's disk image to a larger drive (Settings → Resources → Advanced) |
| Not enough memory for minikube and Grafana together | Run them one at a time: `minikube stop` before `docker compose up`, and `docker compose down` before `minikube start` |

## Highlights

- **GitOps with manual approval**: the cluster state lives in Git. CI produces immutable SHA-tagged images, a person promotes a release by committing its tag, and ArgoCD reconciles the cluster, including drift self-healing. Rolling back is a one-line revert.
- **Zero-downtime rollouts**: `maxUnavailable: 0`, readiness probes, and graceful `SIGTERM` handling.
- **Security**: non-root user, read-only root filesystem, all Linux capabilities dropped, no privilege escalation.
- **Observability**: request rate, status codes, p95 latency, memory, and uptime from custom and default prom-client metrics.
- **Small images**: multi-stage build with production dependencies only and a layer-cached `npm ci`.
