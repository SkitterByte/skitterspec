# The hub relay (feat-hosted-hub-relay-reach-the): one container, one volume.
# Build from the repo root, because the relay draws with the common package's
# own hub page:
#
#   docker build -f packages/relay/Dockerfile -t skitterspec-relay .
#   docker run -d --name skitterspec-relay -p 127.0.0.1:7792:7792 \
#     -v skitterspec-relay:/data -e SKITTERSPEC_RELAY_SECRET skitterspec-relay
#
# Put it behind your own TLS proxy (docs/hub.html has a Caddy example): the
# hub secret and the device cookie travel with every request.
#
# NO SECRET IS BAKED IN. The relay reads it at start from the variable
# RELAY_SECRET_ENV names (SKITTERSPEC_RELAY_SECRET by default), passed with
# `-e` from the host's environment, and refuses to start without one.

FROM node:24-slim

WORKDIR /app

# Zero third-party dependencies: the common package is copied in where Node
# resolves `@skitterbyte/skitterspec-common`, and nothing is installed.
COPY packages/common/package.json /app/node_modules/@skitterbyte/skitterspec-common/package.json
COPY packages/common/src /app/node_modules/@skitterbyte/skitterspec-common/src
COPY packages/common/assets /app/node_modules/@skitterbyte/skitterspec-common/assets
COPY packages/relay/package.json /app/relay/package.json
COPY packages/relay/src /app/relay/src
COPY packages/relay/bin /app/relay/bin

ENV NODE_ENV=production \
    PORT=7792 \
    RELAY_DATA=/data

RUN mkdir -p /data && chown node:node /data

# The image's own unprivileged user: the relay never needs root.
USER node

VOLUME ["/data"]
EXPOSE 7792

CMD ["node", "/app/relay/bin/relay.js"]
