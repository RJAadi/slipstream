# Install

Slipstream runs as one Node.js process that serves the web app, the JSON API under `/api`, a server-sent event stream at `/api/events` and the scheduler. All data is in one SQLite file. Run one instance per data directory; several replicas on one database are not supported.

- [Requirements](#requirements)
- [Run with npm](#run-with-npm)
- [Docker](#docker)
- [Docker Compose](#docker-compose)
- [Kubernetes](#kubernetes)
- [Health check](#health-check)
- [Upgrading](#upgrading)
- [Data location](#data-location)

Environment variables are listed in [Configuration](configuration.md#environment-variables).

## Requirements

- **npm install:** Node.js 22.13 or later (the version that provides `node:sqlite` without a flag) and npm. There are no native modules, so `npm ci` needs no compiler.
- **Docker and Compose:** Docker with the `docker compose` plugin. The image is based on `node:24-alpine`.
- **Kubernetes:** `kubectl` 1.14 or later (for `kubectl apply -k`), and nodes that can pull from Docker Hub. For your own build, a way to get it onto the nodes, or a registry.

Release images are published on Docker Hub as [`rjaadi001/slipstream`](https://hub.docker.com/r/rjaadi001/slipstream), built for linux/amd64; `alpha-1.0` is the first. Every container install can also build the image from this repository, for another architecture or from changes of your own.

## Run with npm

```bash
npm ci
npm run build
npm start
```

`npm run build` builds the web app into `server/public/` and bundles the server into `server/dist/main.js`. `npm start` runs `node server/dist/main.js` from the repository root, so the defaults are:

| | Default |
|---|---|
| Address | `127.0.0.1:4780` |
| Data directory | `./data` (relative to the working directory, the repository root under `npm start`) |

Open <http://localhost:4780>. On first start Slipstream creates the data directory, the database, one main board (Tasks), one standby board (Someday) and five sectors. Until the demo set has been loaded once, an empty board offers **Load demo tasks**.

Override the defaults with environment variables:

```bash
PORT=8080 DATA_DIR=/var/lib/slipstream npm start
```

### Reaching it from other devices

The default `HOST=127.0.0.1` accepts connections from the same machine only. To listen on every interface:

```bash
HOST=0.0.0.0 SLIPSTREAM_PASSCODE='choose-a-passcode' npm start
```

While Slipstream listens beyond the loopback address with no passcode, the app shows a warning banner. Browser notifications need HTTPS on any address other than localhost; see [HTTPS](configuration.md#https).

`SIGTERM` and `SIGINT` (Ctrl+C) stop the scheduler, close the server and close the database.

## Docker

Run the published image:

```bash
docker run -d --name slipstream \
  -p 127.0.0.1:4780:4780 \
  -v slipstream-data:/data \
  -e PUBLIC_URL=http://localhost:4780 \
  rjaadi001/slipstream:alpha-1.0
```

It is built for linux/amd64. On Apple silicon, Docker Desktop runs it under emulation. For an image native to your machine, build it from the repository root:

```bash
docker build -f deploy/Dockerfile -t slipstream:local .
```

Then run it as above, with `slipstream:local` in place of `rjaadi001/slipstream:alpha-1.0`.

The image:

- runs as the `node` user (uid 1000, gid 1000);
- sets `HOST=0.0.0.0`, `PORT=4780` and `DATA_DIR=/data`, and declares `/data` as a volume;
- has a `HEALTHCHECK` on `/api/health` every 30 s, on the port `PORT` names.

`-p 127.0.0.1:4780:4780` publishes the port on the host's loopback address only. Use `-p 4780:4780` to reach it from other devices, and set a passcode with `-e SLIPSTREAM_PASSCODE=…`. A bind mount in place of the named volume must be writable by uid 1000.

Set `PUBLIC_URL` to the address you open Slipstream at: it turns on the [Host check](configuration.md#host-names) against DNS rebinding, which is off in the container without it because the image sets `HOST=0.0.0.0`.

The warning banner about a missing passcode depends on `HOST` alone. The image sets `HOST=0.0.0.0`, so the banner shows in a container with no passcode even when the port is published on `127.0.0.1` only.

Logs: `docker logs slipstream`. Health: `docker inspect --format '{{.State.Health.Status}}' slipstream`.

## Docker Compose

`deploy/compose.yaml` defines one service, `slipstream`, running the published image `rjaadi001/slipstream:alpha-1.0`:

- port `127.0.0.1:4780:4780`;
- the named volume `slipstream-data` on `/data`. Compose prefixes volume names with the project name, which defaults to the compose file's directory, so `docker volume ls` lists it as `deploy_slipstream-data`;
- `restart: unless-stopped`;
- `PUBLIC_URL=http://localhost:4780`, which turns on the [Host check](configuration.md#host-names); change it when the app is reached at another address;
- commented entries for `PORT`, `HOST`, `DATA_DIR`, `SLIPSTREAM_PASSCODE`, `TZ` and `TRUST_PROXY`.

```bash
docker compose -f deploy/compose.yaml up -d      # pull if needed, then start
docker compose -f deploy/compose.yaml logs -f    # follow the logs
docker compose -f deploy/compose.yaml down       # stop and remove the container; the volume stays
```

To build the image from this checkout instead, add `deploy/compose.build.yaml`, which builds `deploy/Dockerfile` and tags the result `slipstream:local`:

```bash
docker compose -f deploy/compose.yaml -f deploy/compose.build.yaml up -d --build
```

To set a variable, uncomment its line under `environment:` and run `up -d` again. To reach the instance from other devices, change the port entry to `"4780:4780"` and set a passcode.

## Kubernetes

`deploy/k8s/` is a kustomize base. `kubectl kustomize deploy/k8s` renders three objects:

| Object | Name | Notes |
|---|---|---|
| Deployment | `slipstream` | 1 replica, strategy `Recreate`, image `slipstream:local` with `imagePullPolicy: IfNotPresent`, uid/gid 1000, read-only root filesystem with an `emptyDir` on `/tmp`, liveness and readiness probes on `/api/health`, requests 100m CPU / 128Mi, limits 500m CPU / 512Mi |
| Service | `slipstream` | ClusterIP, port 4780 |
| PersistentVolumeClaim | `slipstream-data` | ReadWriteOnce, 1Gi, mounted on `/data` |

Two optional files are not in the kustomization: `ingress.yaml` and `secret.example.yaml`. `Recreate` stops the old pod before the new one starts, so only one process opens the database at a time.

### 1. The image

`deploy/k8s/deployment.yaml` runs the published image `rjaadi001/slipstream:alpha-1.0`, which the nodes pull from Docker Hub (linux/amd64). Go on to step 2, unless you want your own build.

For your own build, build the image and make it available to the nodes:

```bash
docker build -f deploy/Dockerfile -t slipstream:local .
```

For example:

```bash
kind load docker-image slipstream:local                         # kind
minikube image load slipstream:local                            # minikube
docker save slipstream:local | sudo k3s ctr images import -     # k3s
```

Then point the kustomization at it:

```yaml
# deploy/k8s/kustomization.yaml
images:
  - name: rjaadi001/slipstream
    newName: slipstream
    newTag: local
```

For a cluster that pulls from a registry, push the image there and use its name and tag as `newName` and `newTag`.

### 2. Apply the manifests

```bash
kubectl create namespace slipstream
kubectl apply -k deploy/k8s -n slipstream
kubectl -n slipstream rollout status deployment/slipstream
```

To open it without an ingress:

```bash
kubectl -n slipstream port-forward svc/slipstream 4780:4780
```

Then open <http://localhost:4780>.

### 3. Optional: a passcode secret

The Deployment reads `SLIPSTREAM_PASSCODE` from the key `passcode` of a Secret named `slipstream`, marked optional, so the pod starts without it. Create it with kubectl:

```bash
kubectl -n slipstream create secret generic slipstream --from-literal=passcode='choose-a-passcode'
kubectl -n slipstream rollout restart deployment/slipstream
```

Or copy `deploy/k8s/secret.example.yaml` to `deploy/k8s/secret.yaml`, set the passcode in it, and add it to `resources:` in `kustomization.yaml`. `deploy/k8s/secret.yaml` is git-ignored, so it stays out of commits.

The variable sets the passcode only when none is stored yet; see [Passcode and sessions](configuration.md#passcode-and-sessions).

### 4. Optional: an ingress

Edit `deploy/k8s/ingress.yaml`: the host (`slipstream.example.com` in the file), the ingress class and annotations your controller needs, and the `tls:` block. Add it to the kustomization:

```yaml
resources:
  - deployment.yaml
  - service.yaml
  - pvc.yaml
  - ingress.yaml
```

Behind an ingress, add these to the container's `env:` in `deployment.yaml` (it has a commented `TRUST_PROXY` entry):

```yaml
            - name: PUBLIC_URL
              value: "https://slipstream.example.com"
            - name: TRUST_PROXY
              value: "1"
```

`PUBLIC_URL` is used in ntfy links; `TRUST_PROXY` lets the sign-in back-off see each client's address. `1` trusts one hop, the ingress controller: the client's address is the `X-Forwarded-For` entry the controller added, so an entry a client sends itself is ignored. A pod that reaches the Service directly, past the ingress, is trusted as a proxy as well; to rule that out, list the ingress controller's addresses instead. To keep the hop count, add a NetworkPolicy that admits only the ingress controller's namespace to the Slipstream pod: that is what keeps another pod from sending its own `X-Forwarded-For` straight to the Service. See [`TRUST_PROXY`](configuration.md#trust_proxy) for the values it takes.

Apply again with `kubectl apply -k deploy/k8s -n slipstream`.

## Health check

`GET /api/health` returns status 200 and `{"ok":true,"version":"0.1.0"}`, with the running version. It needs no session, even with a passcode set. The Docker `HEALTHCHECK` and the Kubernetes probes use it.

## Upgrading

Take a backup first (Settings → Backup & restore → **Back up now**). The server runs any new database migrations when it starts.

npm:

```bash
git pull
npm ci && npm run build
# then restart the server
```

Docker, with the published image: run the newer tag in place of the old one.

```bash
docker pull rjaadi001/slipstream:<new-tag>
docker rm -f slipstream
docker run -d --name slipstream -p 127.0.0.1:4780:4780 -v slipstream-data:/data -e PUBLIC_URL=http://localhost:4780 rjaadi001/slipstream:<new-tag>
```

Docker, with your own build:

```bash
git pull
docker build -f deploy/Dockerfile -t slipstream:local .
docker rm -f slipstream
docker run -d --name slipstream -p 127.0.0.1:4780:4780 -v slipstream-data:/data -e PUBLIC_URL=http://localhost:4780 slipstream:local
```

Compose: `git pull` brings `deploy/compose.yaml` with the newest tag (or set the tag under `image:` yourself), then:

```bash
docker compose -f deploy/compose.yaml up -d
# your own build: docker compose -f deploy/compose.yaml -f deploy/compose.build.yaml up -d --build
```

Kubernetes with the published image: set the new tag in `deploy/k8s/deployment.yaml` (or as `newTag` under `images:` in the kustomization), and apply again. The new tag rolls out a new pod.

Kubernetes with the local image: build and load the image as in step 1, then restart the Deployment, since the tag `slipstream:local` stays the same:

```bash
kubectl -n slipstream rollout restart deployment/slipstream
```

Kubernetes with a registry image: push the new image under a new tag, set `newTag` under `images:` in `deploy/k8s/kustomization.yaml` to that tag, and apply again. The new tag rolls out a new pod; a restart alone keeps the old image.

```bash
kubectl apply -k deploy/k8s -n slipstream
kubectl -n slipstream rollout status deployment/slipstream
```

The data volume is kept across all of these. A backup made by a newer version than the one running cannot be restored; one made by an older version is upgraded as it is restored.

Going back to an older version is not supported once a newer one has migrated the database. The older server then stops at start with "The database is at schema version N; this version of Slipstream knows up to M" and leaves the database as it is.

## Data location

Everything is in the data directory (`DATA_DIR`):

```text
$DATA_DIR/
  slipstream.db       the SQLite database
  slipstream.db-wal   its write-ahead log
  slipstream.db-shm   the write-ahead log's index
  backups/            backups, one JSON file each: slipstream-YYYYMMDD-HHmmss.json (UTC)
```

| Install | Data directory |
|---|---|
| `npm start` | `./data` under the working directory |
| Docker | `/data` in the container, on the volume `slipstream-data` |
| Compose | `/data` in the container, on the volume `deploy_slipstream-data` |
| Kubernetes | `/data` in the pod, on the claim `slipstream-data` |

Settings → About shows the data directory as an absolute path, the database size, the number of boards, tasks (on boards, in the archive, in the trash) and backups, and the version.

The database runs in WAL mode, so recent writes may sit in `slipstream.db-wal`. To copy the database files, stop the server first, or copy a file from `backups/` instead. The backups share the volume with the database; download them from Settings, or copy `backups/` elsewhere, to keep a copy off the host. See [Backups](configuration.md#backups).

To move the data, stop the server, move the directory and start the server with `DATA_DIR` set to the new path.
