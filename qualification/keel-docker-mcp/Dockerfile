# Both stages are pinned; no layer from either stage is inherited by the final image.
FROM ghcr.io/uniqueopensource/keel@sha256:720f6e54518117b83e1713427423b60c74af69578df9e18c95b69bf8b0ab8eb3 AS verified-runtime
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS staging
ARG TARGETARCH
COPY --from=verified-runtime / /verified-base/
COPY prepare-mcp-root.mjs scratch-runtime-manifest.json package-files.json uniqueoss-keel-mcp-0.1.0.tgz /build/
RUN printf '%s  %s\n' 'e2a88517af90391b82519c5bdd1f44e385c991a484d3725c298314fb8b190875' '/build/uniqueoss-keel-mcp-0.1.0.tgz' | sha256sum -c - \
 && mkdir /build/pkg \
 && tar -xzf /build/uniqueoss-keel-mcp-0.1.0.tgz --strip-components=1 --no-same-owner -C /build/pkg \
 && node /build/prepare-mcp-root.mjs "${TARGETARCH}" /verified-base /build/pkg /scratch-root
FROM scratch
LABEL org.opencontainers.image.title="Keel MCP" \
      org.opencontainers.image.description="Local read-only summaries of fixed Keel metadata" \
      org.opencontainers.image.version="0.1.0" \
      org.opencontainers.image.source="https://github.com/uniqueopensource/Keel" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.uniqueoss.keel.mcp.package-sha256="e2a88517af90391b82519c5bdd1f44e385c991a484d3725c298314fb8b190875" \
      org.uniqueoss.keel.runtime-base-index="sha256:720f6e54518117b83e1713427423b60c74af69578df9e18c95b69bf8b0ab8eb3" \
      org.uniqueoss.keel.third-party-notices="/usr/share/doc/keel-mcp/THIRD-PARTY-SOURCES.txt"
COPY --from=staging /scratch-root/ /
ENV PATH=/usr/local/bin HOME=/home/keel LANG=C TZ=Etc/UTC
WORKDIR /workspace
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/node","/opt/keel-mcp/bin/mcp.mjs","--root","/workspace"]
CMD []
