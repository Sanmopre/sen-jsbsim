#!/bin/sh
# Starts the fleet without its own window, and opens its page in the browser. Ctrl+C stops the fleet.
here=$(dirname "$(readlink -f "$0")")/..
ELECTRON_RUN_AS_NODE=1 exec "$here/app/talos" "$here/app/resources/app/start.js" "$@"
