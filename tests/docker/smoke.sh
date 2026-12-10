#!/usr/bin/env bash
# Smoke test for the Docker image: it starts, turns healthy, serves pages, signs in, has ffmpeg,
# runs unprivileged, keeps its data in /data and stops cleanly.
#
#   docker build -t gallery:test . && tests/docker/smoke.sh gallery:test
set -euo pipefail

IMAGE="${1:-gallery:test}"
NAME="gallery-smoke-$$"
PORT="${SMOKE_PORT:-3999}"
URL="http://127.0.0.1:$PORT"
PASSWORD="docker-smoke-password"

fail() {
	echo "✗ $*" >&2
	echo "--- container logs ---" >&2
	docker logs "$NAME" >&2 || true
	exit 1
}
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
# The body of a page. Read in full before it is searched: piping curl into `grep -q` fails under
# pipefail, because grep stops reading at the first match and curl can't write the rest.
fetch() { curl -fsS "$URL$1"; }
trap cleanup EXIT

docker run -d --name "$NAME" -p "127.0.0.1:$PORT:3000" \
	-e ADMIN_PASSWORD="$PASSWORD" "$IMAGE" >/dev/null

echo "Waiting for the server…"
for _ in $(seq 1 60); do
	curl -fsS "$URL/healthz" >/dev/null 2>&1 && break
	[ "$(docker inspect -f '{{.State.Running}}' "$NAME")" = "true" ] || fail "the container exited"
	sleep 1
done
[ "$(fetch /healthz)" = "ok" ] || fail "/healthz didn't answer ok"
echo "✓ /healthz answers"

echo "Waiting for Docker's health check…"
for _ in $(seq 1 90); do
	status="$(docker inspect -f '{{.State.Health.Status}}' "$NAME")"
	[ "$status" = "healthy" ] && break
	[ "$status" = "unhealthy" ] && fail "the container is unhealthy"
	sleep 1
done
[ "$status" = "healthy" ] || fail "the health check never passed (status: $status)"
echo "✓ healthy"

grep -qi "<!doctype html>" <<<"$(fetch /)" || fail "the homepage isn't HTML"
grep -q "Disallow: /admin" <<<"$(fetch /robots.txt)" || fail "robots.txt is wrong"
echo "✓ public pages"

status="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL/admin/login" \
	-H "origin: $URL" -H 'accept: text/html' \
	--data-urlencode username=admin --data-urlencode "password=$PASSWORD")"
[ "$status" = "303" ] || fail "signing in gave $status, not 303"
echo "✓ admin sign-in"

docker exec "$NAME" ffmpeg -version >/dev/null || fail "ffmpeg is missing"
docker exec "$NAME" ffprobe -version >/dev/null || fail "ffprobe is missing"
echo "✓ ffmpeg and ffprobe"

uid="$(docker exec "$NAME" sh -c 'stat -c %u /proc/1')"
[ "$uid" != "0" ] || fail "the server runs as root"
docker exec "$NAME" test -f /data/postgres/PG_VERSION || fail "the database isn't in /data"
echo "✓ runs as uid $uid, data in /data"

docker stop -t 15 "$NAME" >/dev/null
code="$(docker inspect -f '{{.State.ExitCode}}' "$NAME")"
[ "$code" = "0" ] || fail "stopping exited with $code"
echo "✓ stops cleanly"
