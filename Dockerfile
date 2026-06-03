# AgentManager — production image
#
# Build:  docker build -t agent-manager .
# Run:    docker run -d -p 3001:3001 \
#           -e AUTH_PASSWORD=... -e SESSION_SECRET=... [-e GH_TOKEN=...] \
#           -v agent-manager-data:/data -v $HOME/git:/workspace \
#           agent-manager
#
# (or just use the Makefile: `make build run AUTH_PASSWORD=...`)

# ---- build stage: compile node-pty, build the SPA, prune dev deps ----------
FROM node:24-bookworm AS build
WORKDIR /app

# Install with only the manifests first so the layer caches across code edits.
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci

COPY server/ server/
COPY web/ web/
RUN npm run build \
    && npm prune --omit=dev

# ---- runtime stage ----------------------------------------------------------
FROM node:24-bookworm-slim

# tmux  -> session persistence across AgentManager restarts
# git   -> sidebar branch/diffstat
# gh    -> PR + CI check integration (auth via GH_TOKEN or a mounted gh config)
RUN apt-get update \
    && apt-get install -y --no-install-recommends tmux git curl ca-certificates \
    && mkdir -p /etc/apt/keyrings \
    && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
         -o /etc/apt/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
         > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    BIND_HOST=0.0.0.0 \
    PORT=3001 \
    DATA_DIR=/data \
    SHELL=/bin/bash

WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/web/dist ./web/dist
COPY --chown=node:node package.json ./

# /data: store.json (projects/prefs/session records). /workspace: mount your
# code here and add projects as /workspace/<name>.
RUN mkdir -p /data /workspace && chown node:node /data /workspace
VOLUME /data

USER node
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/me').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/src/index.js"]
