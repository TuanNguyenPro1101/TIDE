#!/bin/sh
# Create an S3 bucket with a signed (SigV4) PUT, no `mc` and no SDK install.
#
# Used only where neither the API image nor a host Node process is allowed to
# do it (BRIEF-OS1 C5, Kubernetes leg): a one-shot Job running the same
# C1-pinned object-store image, using only its own bundled `openssl` and
# `od`. Idempotent — a bucket already owned by the same user returns 200
# again, matching `mc mb --ignore-existing`.
#
# curl's own `--aws-sigv4` does not sign a request RGW accepts here (it omits
# `x-amz-content-sha256` from SignedHeaders even when the header is present),
# and this project writes no Python (AGENTS.md: "TypeScript everywhere. No
# Python, Go or Java") — hence a hand-rolled SigV4 in POSIX sh.
#
# Usage: create-bucket.sh <host> <port> <bucket> <access-key> <secret-key> [region]
set -eu

host="$1"
port="$2"
bucket="$3"
access_key="$4"
secret_key="$5"
region="${6:-us-east-1}"
service='s3'
method='PUT'
canonical_uri="/${bucket}/"
# sha256("") — the payload is always empty for a bucket-creation PUT.
payload_hash='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

amzdate=$(date -u +'%Y%m%dT%H%M%SZ')
datestamp=$(date -u +'%Y%m%d')

canonical_headers="host:${host}:${port}
x-amz-content-sha256:${payload_hash}
x-amz-date:${amzdate}
"
signed_headers='host;x-amz-content-sha256;x-amz-date'
canonical_request="${method}
${canonical_uri}

${canonical_headers}
${signed_headers}
${payload_hash}"

canonical_request_hash=$(printf '%s' "$canonical_request" | openssl dgst -sha256 -r | cut -d' ' -f1)
algorithm='AWS4-HMAC-SHA256'
credential_scope="${datestamp}/${region}/${service}/aws4_request"
string_to_sign="${algorithm}
${amzdate}
${credential_scope}
${canonical_request_hash}"

to_hex() {
  printf '%s' "$1" | od -An -tx1 | tr -d ' \n'
}

hmac_hex() {
  # $1 = hex key, $2 = message (raw string)
  printf '%s' "$2" | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$1" -r | cut -d' ' -f1
}

k_date=$(hmac_hex "$(to_hex "AWS4${secret_key}")" "$datestamp")
k_region=$(hmac_hex "$k_date" "$region")
k_service=$(hmac_hex "$k_region" "$service")
k_signing=$(hmac_hex "$k_service" 'aws4_request')
signature=$(hmac_hex "$k_signing" "$string_to_sign")

authorization="${algorithm} Credential=${access_key}/${credential_scope}, SignedHeaders=${signed_headers}, Signature=${signature}"

http_code=$(curl -sS -o /tmp/create-bucket-response.xml -w '%{http_code}' -X PUT \
  -H "x-amz-date: ${amzdate}" \
  -H "x-amz-content-sha256: ${payload_hash}" \
  -H "Authorization: ${authorization}" \
  "http://${host}:${port}${canonical_uri}")

if [ "$http_code" = '200' ]; then
  echo "bucket ready: ${bucket} (${http_code})"
  exit 0
fi

echo "bucket create failed: ${bucket} HTTP ${http_code}" >&2
cat /tmp/create-bucket-response.xml >&2 || true
exit 1
