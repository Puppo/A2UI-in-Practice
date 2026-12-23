#!/usr/bin/env bash
# Apply a downloaded Google Auth Platform web client to this dedicated project.
set -euo pipefail

project="${GOOGLE_CLOUD_PROJECT:?Set GOOGLE_CLOUD_PROJECT}"
client="${1:?Pass the path to the OAuth client JSON}"
umask 077
settings="$(mktemp "${TMPDIR:-/tmp}/iap-settings.XXXXXXXX")"
trap 'rm -f "$settings"' EXIT

node --input-type=module - "$project" "$client" > "$settings" <<'JS'
import { readFileSync } from 'node:fs';

const [, , project, file] = process.argv;
let web;
try {
  web = JSON.parse(readFileSync(file, 'utf8')).web;
} catch {
  throw new Error('Cannot read the OAuth client JSON.');
}
if (web?.project_id !== project || !web.client_id || !web.client_secret) {
  throw new Error('Expected a web client with credentials for the selected project.');
}
const { client_id, client_secret } = web;
console.log(JSON.stringify({ access_settings: { oauth_settings: { client_id, client_secret } } }));
JS

gcloud iap settings set "$settings" --project="$project" --quiet --verbosity=error --no-log-http >/dev/null
echo "Applied project-wide IAP OAuth settings to $project."
