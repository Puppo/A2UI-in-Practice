#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${GOOGLE_CLOUD_PROJECT:?Set GOOGLE_CLOUD_PROJECT}"
REGION="${CLOUD_RUN_REGION:-europe-west1}"
VERTEX_LOCATION="${GOOGLE_CLOUD_LOCATION:-global}"
REPO="${ARTIFACT_REPO:-a2ui-ops}"
TAG="${IMAGE_TAG:-ep-4}"

NETWORK="${VPC_NETWORK:?Set VPC_NETWORK}"
SUBNET="${VPC_SUBNET:?Set VPC_SUBNET}"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
AUDIENCE="/projects/${PROJECT_NUMBER}/locations/${REGION}/services/web-bff"

AGENT_SA="ops-agent-sa@${PROJECT_ID}.iam.gserviceaccount.com"
BFF_SA="ops-bff-sa@${PROJECT_ID}.iam.gserviceaccount.com"
AGENT_IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/agent:${TAG}"
BFF_IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/web-bff:${TAG}"

echo "==> Building and pushing container images..."
docker build --platform linux/amd64 -f infra/Dockerfile.agent -t "${AGENT_IMAGE}" .
docker build --platform linux/amd64 -f infra/Dockerfile.web-bff -t "${BFF_IMAGE}" .
docker push "${AGENT_IMAGE}"
docker push "${BFF_IMAGE}"

echo "==> Deploying private agent-service (IAM-protected, no unauthenticated traffic)..."
gcloud run deploy agent-service \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --image="${AGENT_IMAGE}" \
  --service-account="${AGENT_SA}" \
  --no-allow-unauthenticated \
  --ingress=internal-and-cloud-load-balancing \
  --max=2 --timeout=300 \
  --set-env-vars="REQUIRE_AUTH=true,OPS_AGENT_MODE=demo,GOOGLE_CLOUD_PROJECT=${PROJECT_ID},GOOGLE_CLOUD_LOCATION=${VERTEX_LOCATION}"

AGENT_URL="$(gcloud run services describe agent-service \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --format='value(status.url)')"

echo "==> Granting roles/run.invoker on agent-service to ${BFF_SA}..."
gcloud run services add-iam-policy-binding agent-service \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --member="serviceAccount:${BFF_SA}" \
  --role="roles/run.invoker"

echo "==> Deploying IAP-protected web-bff pointing to ${AGENT_URL}..."
gcloud run deploy web-bff \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --image="${BFF_IMAGE}" \
  --service-account="${BFF_SA}" \
  --iap \
  --no-allow-unauthenticated \
  --network="${NETWORK}" --subnet="${SUBNET}" --vpc-egress=all-traffic \
  --max=2 --timeout=300 \
  --set-env-vars="AGENT_URL=${AGENT_URL},AGENT_AUTH_MODE=iam,IAP_AUDIENCE=${AUDIENCE}"

gcloud run services add-iam-policy-binding web-bff \
  --project="${PROJECT_ID}" --region="${REGION}" \
  --member="serviceAccount:service-${PROJECT_NUMBER}@gcp-sa-iap.iam.gserviceaccount.com" \
  --role=roles/run.invoker

gcloud iap web add-iam-policy-binding \
  --project="${PROJECT_ID}" --region="${REGION}" \
  --resource-type=cloud-run --service=web-bff \
  --member=allAuthenticatedUsers --role=roles/iap.httpsResourceAccessor

BFF_URL="$(gcloud run services describe web-bff --project="$PROJECT_ID" --region="$REGION" --format='value(status.url)')"
echo "Open $BFF_URL in a regular browser. Check /api/me and /health after signing in."
echo "If IAP reports missing OAuth credentials, see Google sign-in in README.md."
