# .NET

## Root namespace

Ask for the **root namespace**, default: the project name when it is a valid .NET namespace (letters, digits and dots, for example `Acme.Orders`), otherwise the project name in PascalCase. Replace the namespace token with it in every file this finds, which leaves the setup skill and hooks alone:

```bash
grep -rlF '{{NAMESPACE}}' . --exclude-dir=.git --exclude-dir=setup --exclude-dir=hooks
```

## Solution

If there is no solution file at the root yet, create one: `dotnet new sln -n <project name>`.

## Checks

Run these and add each to the setup report:

| Check | Command | Passes when |
|-------|---------|-------------|
| .NET SDK | `dotnet --version` | It succeeds (the SDK satisfies `global.json`) |
| Build | `dotnet build` | No errors. A solution with no projects yet only warns "Unable to find a project to restore"; that is expected |
| MCP servers | `claude mcp list` | `microsoft-learn` and `nuget` are connected; if pending, the fix is to approve them with `/mcp` |

Done when the grep above finds nothing, a solution file exists, and the three checks are in the setup report.
