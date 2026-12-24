# Build context must contain only this file and the exact published archive.
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS unpack
COPY Keel-portable-0.1.0.tar.gz /tmp/Keel-portable-0.1.0.tar.gz
RUN printf '%s  %s\n' '33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78' '/tmp/Keel-portable-0.1.0.tar.gz' | sha256sum -c - \
 && mkdir -p /opt/keel \
 && tar -xzf /tmp/Keel-portable-0.1.0.tar.gz --strip-components=1 --no-same-owner -C /opt/keel \
 && test -f /opt/keel/bin/keel.mjs \
 && chmod -R a-w /opt/keel

FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
LABEL org.opencontainers.image.title="Keel" \
      org.opencontainers.image.description="Bounded local codebase specification and project memory CLI" \
      org.opencontainers.image.source="https://github.com/uniqueopensource/Keel" \
      org.opencontainers.image.revision="dcd9d74767ee73f3b5e3fdfb69e0d7ebea6e16fc" \
      org.opencontainers.image.version="0.1.0" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.uniqueoss.keel.portable-sha256="33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78"
COPY --from=unpack --chown=0:0 /opt/keel /opt/keel
RUN install -d -m 0755 -o 1000 -g 1000 /workspace
WORKDIR /workspace
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/node", "/opt/keel/bin/keel.mjs"]
CMD ["--help"]
