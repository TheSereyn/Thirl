# The .NET SDK comes from the official image, because the dev container image can
# lag behind .NET security releases. Keep global.json at or below this version.
FROM mcr.microsoft.com/dotnet/sdk:11.0.101-resolute@sha256:d50f6bd1a60bcc7a16eb0ea542e5663a7ddba5308a35f106c53e5c4465873831 AS sdk
# The dev container image makes this folder writable for every user
RUN chmod -R a+w /usr/share/dotnet

FROM mcr.microsoft.com/devcontainers/dotnet:11.0-resolute@sha256:e1ad6d87ed91afc347d9efd214531268f0f83bace13a9309ccdf162dd2876bf5
# Replace the bundled SDK, so that the older one cannot be used
RUN rm -rf /usr/share/dotnet
COPY --from=sdk /usr/share/dotnet /usr/share/dotnet
# Cleared because they describe the SDK that was removed
ENV DOTNET_VERSION= ASPNET_VERSION= DOTNET_SDK_VERSION=
# The Claude Code config volume mounts here. Creating the folder first gives the
# new volume vscode's ownership instead of root's.
RUN mkdir -p /home/vscode/.claude && chown vscode:vscode /home/vscode/.claude
# The tests start a real OpenSSH server (tests/openssh-server). Nothing starts it with the container.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssh-server \
    && rm -rf /var/lib/apt/lists/*
