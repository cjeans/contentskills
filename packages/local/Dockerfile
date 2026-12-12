# syntax=docker/dockerfile:1.7
# ContentSkills in its one-person mode (`npm start`) as one container, for a computer on your own network: the web
# app, the API, the agent server, the preview and the render worker, with the pipeline's tools installed at build
# time. docs/LAN.md says how to run it (docker compose, Kubernetes, Coolify).
#
#   listens on   0.0.0.0: 3000 web app, 4000 API, 4100 agent (MCP) server, 4200 preview
#   keeps        /app/.data (database, uploads, videos, settings): mount a volume there
#   is ready     when GET http://127.0.0.1:3000/ answers (the web app starts last); alive while GET :4000/health does.
#                A probe from outside must send `Host: localhost` (or PUBLIC_HOST): any other name is refused.
#
#   docker build -f packages/local/Dockerfile --build-arg PUBLIC_HOST=media-box.lan -t contentskills-local .
#
# PUBLIC_HOST is the name (or IP address) other computers reach this one by. The web app is built with it, so the
# image is built for one name: change it, build again.

FROM node:22-bookworm-slim
# The pipeline's needs, as in the worker image (packages/worker-render/Dockerfile): ffmpeg and git; the libraries
# headless Chrome needs; Mesa and a virtual display for the shader transitions; espeak for the local voice; a compiler,
# because some Python packages build from source on arm64; yt-dlp for a reference reel from a link. And tini, so the
# browsers and tools the jobs start are reaped and a stop reaches ContentSkills, which closes its database cleanly.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git unzip ffmpeg espeak-ng build-essential pkg-config tini \
      libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 \
      libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 libpango-1.0-0 libcairo2 fonts-liberation \
      libegl1 libgl1 libgl1-mesa-dri libglx-mesa0 libosmesa6 xvfb xauth \
      yt-dlp \
    && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

# The image's `node` user (uid 1000) runs everything, from /app. Its data folder is /app/.data.
RUN mkdir -p /app && chown node:node /app
USER node
WORKDIR /app

# --- The pipeline's tools: the voice, effects and transcriber environments, the voice model and headless Chrome
# (about 2.5 GB). Only the files that decide them go in first, so a change to the code does not download them again.
# SETUP_FLAGS=--lite leaves out the footage tools (about 1 GB in all): videos from a topic or a script only.
ARG SETUP_FLAGS=""
COPY --chown=node pipeline/setup.mjs pipeline/tools.mjs pipeline/requirements-voice.txt pipeline/requirements-effects.txt pipeline/requirements-transcribe.txt .pipeline/pipeline/
RUN cd .pipeline \
    && printf '{"name":"contentskills-pipeline","private":true,"type":"module"}\n' > package.json \
    && CONTENTSKILLS_MEDIA_ROOT=/nonexistent node pipeline/setup.mjs $SETUP_FLAGS \
    && rm -rf /home/node/.cache/uv /home/node/.npm/_npx \
    && echo "$(find /app/.pipeline/.tools/browser -name chrome-headless-shell -type f | head -1)" > /home/node/chrome-bin \
    && test -s /home/node/chrome-bin

# --- The code and its packages
COPY --chown=node . .
RUN --mount=type=cache,target=/home/node/.npm,uid=1000,gid=1000 npm ci --no-audit --no-fund
# The theme art, sounds and videos are kept in Git LFS: a checkout without git-lfs has placeholders in their place.
ARG LFS_REPO=blotato/contentskills
RUN --mount=type=cache,target=/home/node/lfs-cache,uid=1000,gid=1000 LFS_CACHE=/home/node/lfs-cache node packages/local/docker/fetch-lfs.mjs . "$LFS_REPO"

# --- The web app, built for the name it is reached by. Its scripts carry the token they call the API with, made here
# for this image; ContentSkills is told it at start (CONTENTSKILLS_WEB_TOKEN). Anyone who can open the web app can read
# it, which is why this image belongs on a network you trust (docs/LAN.md).
ARG PUBLIC_HOST=localhost
RUN node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))" > /home/node/web-token \
    && printf '%s' "$PUBLIC_HOST" > /home/node/built-for \
    && cd packages/web \
    && NODE_ENV=production \
       NEXT_PUBLIC_API_URL="http://$PUBLIC_HOST:4000" \
       NEXT_PUBLIC_PREVIEW_URL="http://$PUBLIC_HOST:4200" \
       NEXT_PUBLIC_LOCAL_TOKEN="$(cat /home/node/web-token)" \
       MCP_URL="http://$PUBLIC_HOST:4100" \
       WEB_URL="http://$PUBLIC_HOST:3000" \
       PUBLIC_HOST="$PUBLIC_HOST" \
       npx next build

# Chrome goes through the same wrapper as in the worker image: the jobs' filtering proxy, and its own sandbox only
# when the container is allowed it (CHROME_SANDBOX=1 with seccomp/chrome.json).
COPY --chown=node packages/worker-render/chrome-wrapper.sh /home/node/chrome
COPY --chown=node packages/local/docker/start.sh /home/node/start
RUN chmod +x /home/node/chrome /home/node/start && mkdir -p .data

ENV NODE_ENV=production \
    CONTENTSKILLS_HOST=0.0.0.0 \
    PUBLIC_HOST=$PUBLIC_HOST \
    CHROME_PATH=/home/node/chrome \
    LOG_LEVEL=warn
# The videos, uploads, settings and database: the one folder to keep (a volume, owned by uid 1000).
VOLUME /app/.data
EXPOSE 3000 4000 4100 4200
HEALTHCHECK --interval=30s --timeout=5s --start-period=300s --retries=3 CMD curl -fsS http://127.0.0.1:4000/health || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/home/node/start"]
