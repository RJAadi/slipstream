# Deployment

## Docker

Build the image:

```bash
docker build -f deploy/Dockerfile -t slipstream:local .
```

Run the container:

```bash
docker run -d --name slipstream \
  -p 127.0.0.1:4780:4780 \
  -v slipstream-data:/data \
  slipstream:local
```

## Docker Compose

Start the service:

```bash
docker compose -f deploy/compose.yaml up -d
```

Stop the service:

```bash
docker compose -f deploy/compose.yaml down
```

## Kubernetes

Create the namespace and apply the manifests with kustomize:

```bash
kubectl create namespace slipstream
kubectl apply -k deploy/k8s -n slipstream
```

The kustomization includes Deployment, Service, and PersistentVolumeClaim. The image must be available to the cluster.

### Optional resources

**Secret**: Copy `secret.example.yaml` to `secret.yaml`, set your passcode, and add it to `kustomization.yaml`:

```yaml
resources:
  - secret.yaml
```

**Ingress**: Edit `ingress.yaml` with your host and annotations, then add it to `kustomization.yaml`:

```yaml
resources:
  - ingress.yaml
```

When running behind an ingress, enable proxy trust by uncommenting `TRUST_PROXY` in `deployment.yaml`.
