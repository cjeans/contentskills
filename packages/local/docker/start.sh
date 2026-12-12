#!/bin/sh
# What the local-mode image (packages/local/Dockerfile) runs: `npm start`, inside a container.
set -e
built="$(cat /home/node/built-for)"
if [ "${PUBLIC_HOST:-localhost}" != "$built" ]; then
  echo "This image's web app was built for the name \"$built\", but PUBLIC_HOST is \"${PUBLIC_HOST:-localhost}\"." >&2
  echo "Build it again with --build-arg PUBLIC_HOST=${PUBLIC_HOST:-localhost} (docs/LAN.md)." >&2
  exit 1
fi
# A virtual display, so the shader transitions can open an OpenGL context.
Xvfb :99 -screen 0 1280x1024x24 -nolisten tcp >/dev/null 2>&1 &
export DISPLAY=:99
CHROME_BIN="$(cat /home/node/chrome-bin)"
CONTENTSKILLS_WEB_TOKEN="$(cat /home/node/web-token)"
export CHROME_BIN CONTENTSKILLS_WEB_TOKEN
cd /app
# `npm start` is `tsx packages/local/src/index.ts`; run it directly, so the stop signal reaches it and the database closes cleanly.
exec node --import tsx packages/local/src/index.ts
