#!/usr/bin/env bash
set -euo pipefail

image=${1:-tide-pdf-spike:libreoffice}
license_image=${2:-tide-pdf-spike:libreoffice-full}
output_dir=${3:-docs/pdf-spike/artefacts/inventory}
mkdir -p "$output_dir"

docker image inspect --platform linux/amd64 "$image" \
  --format 'image={{index .RepoTags 0}} digest={{index .RepoDigests 0}} size_bytes={{.Size}} created={{.Created}} architecture={{.Architecture}} os={{.Os}}' \
  > "$output_dir/image-metadata.txt"

docker run --rm --platform linux/amd64 --entrypoint dpkg-query "$image" \
  -W -f '${binary:Package}\t${Version}\n' \
  | sort > "$output_dir/os-packages.tsv"

# The stripped image deliberately removes Debian copyright files. The second
# image has the identical package set with only that cleanup disabled, so the
# license evidence is collected from the same bits before stripping.
docker run --rm --platform linux/amd64 --entrypoint sh "$license_image" -c '
  set -eu
  dpkg-query -W -f "\${binary:Package}\n" | sort | while IFS= read -r package; do
    base=${package%%:*}
    copyright_file=/usr/share/doc/$base/copyright
    licenses=$(awk "/^License:/{sub(/^License:[[:space:]]*/, \"\"); print}" "$copyright_file" 2>/dev/null | sort -u | paste -sd ";" - || true)
    if [ -z "$licenses" ]; then licenses=copyright-file-unavailable; fi
    printf "%s\t%s\n" "$package" "$licenses"
  done
' | sort > "$output_dir/os-licenses.tsv"

wc -l "$output_dir/os-packages.tsv" "$output_dir/os-licenses.tsv"
