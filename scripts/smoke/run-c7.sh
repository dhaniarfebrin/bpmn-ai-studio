#!/bin/sh
# Starts Camunda 7.22 (Run distribution) as the container bpmnstudio-smoke-c7 on :18080. The image must exist locally.
# Only containers named bpmnstudio-smoke-* are ever touched. Remove it with stop.sh.
docker rm -f bpmnstudio-smoke-c7 >/dev/null 2>&1
docker run -d --name bpmnstudio-smoke-c7 -p 18080:8080 camunda/camunda-bpm-platform:run-7.22.0 >/dev/null
for i in $(seq 1 40); do
  [ "$(docker inspect -f '{{.State.Status}}' bpmnstudio-smoke-c7)" != running ] && { echo "c7 exited at $((i * 5))s"; docker logs bpmnstudio-smoke-c7 2>&1 | tail -5; exit 1; }
  curl -s -m 3 localhost:18080/engine-rest/engine | grep -q default && { echo "c7-ready $((i * 5))s"; exit 0; }
  sleep 5
done
echo "c7 not ready after 200s"; exit 1
