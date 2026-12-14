#!/usr/bin/env bash
# Lock a deployed site to named people: ensure a Cloudflare Access self-hosted app
# exists for each of the site's exact hostnames with an Allow policy for the emails
# listed in the site's .access-allow file (one per line). Nobody else gets in.
# Idempotent. Fails if the hostname already has an app with a Bypass policy.
# Never touches wildcard apps or other hostnames.
# Usage: scripts/ensure-private.sh sites/<name>   (needs CLOUDFLARE_API_TOKEN)
set -euo pipefail
dir="${1:?site folder}"
[ -f "$dir/.access-allow" ] || { echo "::error::$dir has no .access-allow file"; exit 1; }
: "${CLOUDFLARE_API_TOKEN:?missing}"
cfg=$(sed -e 's#^[[:space:]]*//.*$##' -e 's#[[:space:]]//[^"]*$##' "$dir/wrangler.jsonc")
acc=$(jq -r '.account_id' <<<"$cfg")
api="https://api.cloudflare.com/client/v4/accounts/$acc/access/apps"
auth=(-H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/json")
emails=$(grep -v '^[[:space:]]*$' "$dir/.access-allow" | jq -R '{email: {email: .}}' | jq -sc .)
[ "$emails" != "[]" ] || { echo "::error::.access-allow is empty"; exit 1; }

apps=$(curl -fsS "${auth[@]}" "$api?per_page=1000") || {
  echo "::error::Could not list Access apps. The token needs Account > Access: Apps and Policies > Edit."; exit 1; }

for host in $(jq -r '.routes[]?.pattern' <<<"$cfg"); do
  existing=$(jq -c --arg h "$host" '[.result[] | select(.domain == $h or ((.self_hosted_domains // []) | index($h)) or ((.destinations // []) | map(.uri) | index($h)))]' <<<"$apps")
  if [ "$(jq 'length' <<<"$existing")" != "0" ]; then
    if jq -e '.[] | .policies[]? | select(.decision == "bypass")' <<<"$existing" >/dev/null; then
      echo "::error::$host has an Access app with a Bypass policy. Remove it by hand before going private."; exit 1
    fi
    echo "$host already has its own Access app (no bypass), leaving it alone"
    continue
  fi
  body=$(jq -n --arg h "$host" --argjson inc "$emails" '{
    name: ($h + " (private)"), type: "self_hosted", domain: $h,
    destinations: [{type: "public", uri: $h}],
    session_duration: "168h", app_launcher_visible: false,
    policies: [{name: "Owner only", decision: "allow", include: $inc}]
  }')
  curl -fsS "${auth[@]}" -X POST "$api" --data "$body" | jq -e '.success' >/dev/null
  echo "Created private Access app for $host (allow list from .access-allow)"
done
