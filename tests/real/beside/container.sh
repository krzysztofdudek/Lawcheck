#!/usr/bin/env bash
# The check in a throwaway container, from the checkout as it is now, uncommitted files too:
#   tests/real/beside/container.sh [the arguments of run.ts]
# Without --candidate the package of this checkout is the candidate. A package file named here lies in the checkout.
# The pinned repositories stay in the Docker volume lawcheck-beside for the next run.
set -euo pipefail
cd "$(dirname "$0")/../../.."
name="lawcheck-beside-$$-$RANDOM"
trap 'docker rm -f "$name" >/dev/null 2>&1' EXIT
trap 'exit 1' INT TERM HUP
docker run -d --rm --init -u node --name "$name" -v lawcheck-beside:/cache mcr.microsoft.com/devcontainers/javascript-node:24 sleep infinity >/dev/null
docker exec -u root "$name" chown node /cache
docker exec "$name" mkdir -p /home/node/lawcheck
git ls-files -z --cached --others --exclude-standard | tar --null --ignore-failed-read -T - -cf - | docker exec -i "$name" tar -xf - -C /home/node/lawcheck
candidate=()
if [[ " $* " != *" --candidate"* ]]; then
  docker exec -w /home/node/lawcheck "$name" bash -lc 'npm ci --loglevel=error && npm pack --loglevel=error --pack-destination /home/node' | tail -n 1
  candidate=(--candidate "$(docker exec "$name" bash -c 'ls /home/node/lawcheck-*.tgz')")
fi
docker exec -w /home/node/lawcheck "$name" node tests/real/beside/run.ts --cache /cache "${candidate[@]}" "$@"
