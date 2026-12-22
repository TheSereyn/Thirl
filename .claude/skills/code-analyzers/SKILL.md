---
name: code-analyzers
description: "Roslyn analyzer configuration for this project: how CA and IDE rules run on build, changing a rule's severity, and suppressing a warning properly. Use when a build fails on an analyzer warning, when changing analyzer settings, or before suppressing a rule."
---

# Code Analyzers

The project uses the Roslyn analyzers that ship with the SDK: CA (code quality) and IDE (code style) rules. There is no third-party analyzer package.

## How the rules reach the build

- `Directory.Build.props` sets `AnalysisLevel=latest-all` (every CA rule on), `EnforceCodeStyleInBuild=true` (IDE rules run during `dotnet build`) and `TreatWarningsAsErrors=true`.
- `.editorconfig` holds the style options and the severities. Some IDE rules only run on build when they have an explicit severity: IDE0055 (formatting), IDE1006 (naming), IDE2000, IDE2002, IDE2003 (blank lines) and IDE0048 (parentheses) are set to `warning` there. A new style option needs the same treatment if it should fail the build.
- The editor's Format Document applies `using` ordering (`dotnet_sort_system_directives_first`); no build rule checks it. `dotnet format --verify-no-changes` does.
- `[Program.cs]` in `.editorconfig` lowers a few rules that the SDK's own starter code breaks. Keep that section for generated code only.

## Fixing a warning

1. Read the rule page: the build output links it (`https://learn.microsoft.com/dotnet/fundamentals/code-analysis/...`).
2. Fix the code. Most CA rules point at a real bug, security issue or performance cost.
3. Suppress only when the rule is wrong for this code, at the narrowest scope, with the reason:

```csharp
[SuppressMessage("Design", "CA1054:URI parameters should not be strings",
    Justification = "The external API contract takes a string.")]
public Task CallPartnerAsync(string url, CancellationToken cancellationToken) { ... }
```

`#pragma warning disable CA1054 // reason` with a matching `restore` works for a few lines. A project-wide change goes in `.editorconfig` with a comment and is an ask-first decision:

```ini
# CA2007: no ConfigureAwait needed in ASP.NET Core
dotnet_diagnostic.CA2007.severity = none
```

## Commands

```bash
dotnet build --no-incremental                          # every analyzer diagnostic
dotnet format --verify-no-changes                      # formatting, using order, style
dotnet format                                          # apply the fixes
```

## References

- [Code quality rules (CA)](https://learn.microsoft.com/dotnet/fundamentals/code-analysis/quality-rules/)
- [Code style rules (IDE)](https://learn.microsoft.com/dotnet/fundamentals/code-analysis/style-rules/)
- [Configuration files](https://learn.microsoft.com/dotnet/fundamentals/code-analysis/configuration-files)
