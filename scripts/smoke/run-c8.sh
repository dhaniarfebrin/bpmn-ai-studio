#!/bin/sh
# Starts Camunda 8.8.5 (single container, H2 secondary storage, no auth) as bpmnstudio-smoke-c8 on :18088 (REST) and
# :26500 (gRPC). The RDBMS exporter is named explicitly: without it nothing reaches H2 and every search, user tasks
# included, stays empty. The image must exist locally. Only containers named bpmnstudio-smoke-* are ever touched.
# Remove it with stop.sh.
docker rm -f bpmnstudio-smoke-c8 >/dev/null 2>&1
docker run -d --name bpmnstudio-smoke-c8 -p 18088:8080 -p 26500:26500 \
  -e CAMUNDA_SECURITY_AUTHENTICATION_UNPROTECTEDAPI=true \
  -e CAMUNDA_SECURITY_AUTHORIZATIONS_ENABLED=false \
  -e SPRING_PROFILES_ACTIVE=broker \
  -e CAMUNDA_BACKUP_WEBAPPS_ENABLED=false \
  -e CAMUNDA_DATABASE_TYPE=rdbms \
  -e CAMUNDA_DATA_SECONDARYSTORAGE_TYPE=rdbms \
  -e 'CAMUNDA_DATA_SECONDARYSTORAGE_RDBMS_URL=jdbc:h2:mem:smoke;DB_CLOSE_DELAY=-1' \
  -e CAMUNDA_DATA_SECONDARYSTORAGE_RDBMS_USERNAME=sa \
  -e CAMUNDA_DATA_SECONDARYSTORAGE_RDBMS_PASSWORD= \
  -e ZEEBE_BROKER_EXPORTERS_RDBMS_CLASSNAME=io.camunda.exporter.rdbms.RdbmsExporter \
  camunda/camunda:8.8.5 >/dev/null
for i in $(seq 1 40); do
  [ "$(docker inspect -f '{{.State.Status}}' bpmnstudio-smoke-c8)" != running ] && { echo "c8 exited at $((i * 5))s"; docker logs bpmnstudio-smoke-c8 2>&1 | grep "Caused by\|Failed to start" | head -3 | cut -c1-300; exit 1; }
  curl -s -m 3 localhost:18088/v2/topology | grep -q brokers && { echo "c8-ready $((i * 5))s"; exit 0; }
  sleep 5
done
echo "c8 not ready after 200s"; exit 1
