#!/usr/bin/env bash
# One-time setup for a fresh, dedicated demo project with billing enabled.
set -euo pipefail

export CLOUDSDK_CORE_PROJECT="${GOOGLE_CLOUD_PROJECT:?Set GOOGLE_CLOUD_PROJECT}"
region="${CLOUD_RUN_REGION:-europe-west1}"
network="${VPC_NETWORK:?Set VPC_NETWORK}"
subnet="${VPC_SUBNET:?Set VPC_SUBNET}"

echo "Creating billable demo resources in $CLOUDSDK_CORE_PROJECT ($region)"
gcloud services enable cloudresourcemanager.googleapis.com iam.googleapis.com \
  compute.googleapis.com dns.googleapis.com artifactregistry.googleapis.com \
  run.googleapis.com iap.googleapis.com

gcloud artifacts repositories create "${ARTIFACT_REPO:-a2ui-ops}" \
  --repository-format=docker --location="$region"
gcloud iam service-accounts create ops-agent-sa
gcloud iam service-accounts create ops-bff-sa
gcloud beta services identity create --service=iap.googleapis.com --project="$CLOUDSDK_CORE_PROJECT"

gcloud compute networks create "$network" --subnet-mode=custom
gcloud compute networks subnets create "$subnet" --network="$network" \
  --region="$region" --range=10.72.0.0/24 --enable-private-ip-google-access

# The BFF sends all outbound traffic through this VPC, including IAP key requests.
gcloud compute routers create ops-router --network="$network" --region="$region"
gcloud compute routers nats create ops-nat --router=ops-router --region="$region" \
  --nat-all-subnet-ip-ranges --auto-allocate-nat-external-ips

# Only this demo VPC resolves run.app through the private Google API addresses.
gcloud dns managed-zones create ops-run --dns-name=run.app. --visibility=private \
  --networks="$network" --description="Cloud Run private access"
gcloud dns record-sets create '*.run.app.' --zone=ops-run --type=A --ttl=30 \
  --rrdatas=199.36.153.8,199.36.153.9,199.36.153.10,199.36.153.11
