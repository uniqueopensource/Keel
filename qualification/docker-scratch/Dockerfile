# Keel bounded local CLI scratch candidate; no runtime base layers.
# Build on native standard amd64 or arm64 Linux with a verified pinned base.
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS staging
ARG TARGETARCH
COPY prepare-scratch.mjs scratch-runtime-manifest.json /tmp/keel-build/
COPY Keel-portable-0.1.0.tar.gz /tmp/keel-build/Keel-portable-0.1.0.tar.gz
RUN node /tmp/keel-build/prepare-scratch.mjs "${TARGETARCH}" / /scratch-root /tmp/keel-build/scratch-runtime-manifest.json \
 && printf '%s  %s\n' '33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78' '/tmp/keel-build/Keel-portable-0.1.0.tar.gz' | sha256sum -c - \
 && tar -xzf /tmp/keel-build/Keel-portable-0.1.0.tar.gz --strip-components=1 --no-same-owner -C /scratch-root/opt/keel \
 && test -f /scratch-root/opt/keel/bin/keel.mjs \
 && chmod -R a-w /scratch-root/opt/keel

FROM scratch
LABEL org.opencontainers.image.title="Keel" \
      org.opencontainers.image.description="Bounded local codebase specification and project memory CLI" \
      org.opencontainers.image.source="https://github.com/uniqueopensource/Keel" \
      org.opencontainers.image.revision="dcd9d74767ee73f3b5e3fdfb69e0d7ebea6e16fc" \
      org.opencontainers.image.version="0.1.0" \
      org.uniqueoss.keel.portable-sha256="33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78" \
      org.uniqueoss.keel.runtime="scratch-allowlisted" \
      org.uniqueoss.keel.third-party-notices="/usr/share/doc/keel/THIRD-PARTY-SOURCES.txt"
COPY --from=staging /scratch-root/ /
ENV PATH=/usr/local/bin HOME=/home/keel LANG=C TZ=Etc/UTC
WORKDIR /workspace
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/node", "/opt/keel/bin/keel.mjs"]
CMD ["--help"]
