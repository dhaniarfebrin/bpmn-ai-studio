#!/bin/sh
# Stops and removes the smoke containers, and only those. Never prunes anything.
docker rm -f bpmnstudio-smoke-c7 bpmnstudio-smoke-c8 2>&1 | grep -v "No such container"
exit 0
