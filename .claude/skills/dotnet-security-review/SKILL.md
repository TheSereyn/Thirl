---
name: "dotnet-security-review"
description: ".NET and ASP.NET Core examples for the language-neutral security review: where untrusted data enters and leaves a .NET app, the .NET form of common findings and their fixes, framework defaults to check, and reproducible .NET builds in CI. Use with security-review-core, owasp-secure-code-review and ci-cd-ssdf-security when the code under review is C# or .NET."
domain: "security"
confidence: "high"
source: "manual — authored from canonical references"
---

## Context

`security-review-core` (workflow, severity and confidence, finding schema, PR checklist), `owasp-secure-code-review` (manual review method) and `ci-cd-ssdf-security` (pipeline hardening) are language-neutral. This skill maps them onto .NET: the types, attributes, packages and settings that a reviewer looks for in C# code. Follow the neutral skill for the method and the output; use this one for what each step looks like in .NET.

The domain skills go deeper on their own areas: `secrets-and-configuration`, `data-access-and-validation`, `serialization-file-upload-and-deserialization`, `supply-chain-and-dependencies` and `csharp-codeql-cwe`, plus the web skills (`dotnet-authn-authz`, `aspnetcore-api-security`, `browser-security-headers`) in the web templates.

## Primary references

- [ASP.NET Core security overview](https://learn.microsoft.com/aspnet/core/security/)
- [OWASP .NET Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/DotNet_Security_Cheat_Sheet.html)

## Trust boundaries in .NET

**Ingress points** (untrusted data enters):

| Ingress | What to look for |
|---|---|
| HTTP query strings | Action parameters, `[FromQuery]`, minimal API parameter binding |
| HTTP bodies and forms | `[FromBody]`, `[FromForm]`, minimal API body binding, Razor Pages `[BindProperty]` |
| File uploads | `IFormFile`, `IFormFileCollection`, multipart streaming with `MultipartReader` |
| Message consumers | `IHostedService` and `BackgroundService` loops, MassTransit or NServiceBus consumers, Azure Service Bus processors |
| Background jobs | Hangfire jobs, Quartz.NET triggers, timed `BackgroundService` work |
| Real-time | Methods on `Hub` or `Hub<T>` that accept client-supplied arguments |
| gRPC | Service implementations accepting protobuf messages |
| Command line | `System.CommandLine` arguments and options, environment variables, files read by path |

**Egress points** (data leaves the trusted context):

- Database queries: EF Core (`FromSqlRaw`, `ExecuteSqlRaw` are the risky ones), Dapper, raw ADO.NET
- Outbound HTTP: `HttpClient` from `IHttpClientFactory`, Refit, RestSharp
- File system writes: `File.*`, `FileStream`, paths built with `Path.Combine`
- External services: Azure SDK clients and other third-party SDKs
- Child processes: `Process.Start`, `ProcessStartInfo`
- Logging: `ILogger` calls, which can leak data

## Findings in .NET form

The `security-review-core` severity tiers, in .NET terms:

| Severity | .NET examples |
|----------|---------------|
| Critical | `BinaryFormatter` deserialization of request data, authentication middleware missing, a connection string in the Blazor WebAssembly bundle |
| High | `FromSqlRaw` with string interpolation of user input, an admin endpoint without `[Authorize]` or `RequireAuthorization()`, an entity looked up by ID with no ownership check |
| Medium | No CSP header, `UseDeveloperExceptionPage()` reachable in production, no antiforgery on a cookie-authenticated form |
| Low | Missing `X-Content-Type-Options`, permissive CORS in `appsettings.Development.json` |

### Example finding

```
### Unauthenticated access to admin dashboard endpoint

- **Severity:** Critical
- **Confidence:** High
- **Category:** Implementation flaw
- **Affected files/components:** `src/Controllers/AdminController.cs`, `GET /api/admin/dashboard`
- **Why it matters:** The `/api/admin/dashboard` endpoint returns sensitive system metrics (user counts, error rates, configuration state) without requiring authentication. Any network-adjacent attacker can access this data.
- **CWE / OWASP:** CWE-306 (Missing Authentication for Critical Function), OWASP A07:2021
- **Recommended fix:** Add `[Authorize(Policy = "AdminOnly")]` to the `AdminController` class or the `GetDashboard()` method, or call `RequireAuthorization("AdminOnly")` on the minimal API route group. Verify the `AdminOnly` policy is registered in `Program.cs` and maps to the correct role or claim.
- **Re-review required:** Yes
```

### Mass assignment in .NET

```
### Mass assignment via unprotected model binding

- **Severity:** High
- **Confidence:** High
- **Category:** Implementation flaw
- **Affected files/components:** `src/Controllers/UserController.cs`, `PUT /api/users/{id}`
- **Why it matters:** The `UpdateUser` action binds directly to the `User` entity, which includes `IsAdmin` and `RoleId` properties. An attacker can send `{ "isAdmin": true }` in the request body to escalate privileges.
- **CWE / OWASP:** CWE-915 (Mass Assignment), OWASP API3:2023
- **Recommended fix:** Create an `UpdateUserRequest` record that includes only the fields the caller is allowed to modify. Map from it to the entity explicitly. Never bind request bodies directly to EF Core entities.
- **Re-review required:** Yes
```

### Stored XSS in Blazor

A bio stored as raw HTML and rendered with `@((MarkupString)user.Bio)` renders arbitrary HTML, including script tags. Remove the `MarkupString` cast to get Blazor's default encoding, or sanitise with a vetted library such as HtmlSanitizer when rich text is required.

## Framework defaults to check

- `[AllowAnonymous]` left on from scaffolding, or a controller with no `[Authorize]` where the app has no fallback policy (`AddAuthorizationBuilder().SetFallbackPolicy(...)`).
- `UseAuthorization()` without policies on the endpoints does nothing; middleware order matters (`UseAuthentication()` before `UseAuthorization()`, CORS before both).
- `app.UseDeveloperExceptionPage()` or detailed `ProblemDetails` without an environment check; production should use `UseExceptionHandler()` and strip internal detail.
- Swagger or OpenAPI UI exposed in production without authentication.
- `AllowAnyOrigin()` in a production CORS policy.
- `EnableSensitiveDataLogging()` outside development.

## Cryptography in .NET

- Use ASP.NET Core Data Protection for protecting payloads, and `System.Security.Cryptography` for primitives. No custom crypto.
- Hash passwords with `PasswordHasher<T>` (ASP.NET Core Identity) or a dedicated Argon2 or bcrypt library, never `SHA256.HashData` on a password.
- Generate keys, nonces and tokens with `RandomNumberGenerator`, never `Random`.
- Compare secrets with `CryptographicOperations.FixedTimeEquals`.

## Reproducible .NET builds in CI

- Commit `packages.lock.json` (`RestorePackagesWithLockFile`) and restore with `dotnet restore --locked-mode`.
- Pin the SDK in `global.json` and give `actions/setup-dotnet` an exact `dotnet-version` (for example `11.0.101`, not `11.x`).
- Run `dotnet list package --vulnerable --include-transitive` in CI and fail on findings.
- Enable CodeQL for `csharp` (see `csharp-codeql-cwe`).

## Common findings / likely remediations

| Finding | Severity | Remediation |
|---------|----------|-------------|
| Missing `[Authorize]` on controller or endpoint | High | Add `[Authorize]` with an appropriate policy, or `RequireAuthorization()` on the route group. Prefer a fallback policy with `[AllowAnonymous]` exceptions. |
| Hardcoded secret in source code | Critical | Move to `dotnet user-secrets` (development) and Azure Key Vault or an environment variable (production). Rotate the exposed secret immediately. |
| Raw SQL string concatenation | High | Use EF Core LINQ, `FromSql` with interpolated parameters, or Dapper parameters. Never pass interpolated user input to `FromSqlRaw`. |
| CORS allows wildcard origin in production | Medium | Restrict `AllowAnyOrigin()` to development. Use `WithOrigins(...)` with explicit allowed origins in production. |
| No CSP header configured | Medium | Add `Content-Security-Policy` in middleware. Start with a restrictive policy and loosen as needed (see `browser-security-headers` in the web templates). |
| Verbose error messages in production | Medium | Configure `app.UseExceptionHandler()` and Problem Details for production. Never return raw exception details to clients. |
| No rate limiting on auth endpoints | Medium | Add `AddRateLimiter` with a fixed-window or token-bucket policy on login, registration and reset endpoints. |
| Secrets logged in application output | High | Audit `ILogger` calls. Never log tokens, passwords, connection strings, or API keys. Use structured logging with redaction (`Microsoft.Extensions.Compliance.Redaction`). |
| Missing antiforgery token on form POST | Medium | Add `[ValidateAntiForgeryToken]` or `AutoValidateAntiforgeryToken` globally, or `app.UseAntiforgery()` for minimal APIs. Blazor forms include it automatically. |
| Insecure deserialization of user input | High | Never use `BinaryFormatter`, or `Newtonsoft.Json` with `TypeNameHandling` other than `None`. Use `System.Text.Json` with known types. |
| TOCTOU race on a balance or stock check | High | Wrap check-and-act in a transaction with the right isolation level, or use EF Core optimistic concurrency (`[ConcurrencyCheck]`, row version). |
| Open redirect via return URL | Medium | Check with `Url.IsLocalUrl()` or use `LocalRedirect()` before redirecting. |
