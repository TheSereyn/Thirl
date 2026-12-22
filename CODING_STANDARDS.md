# Coding standards

These standards describe a preference, not a rulebook. Patterns are chosen on a sliding scale: use one where it earns its place, and judge proportion rather than ticking off a checklist. Reviews apply them the same way.

The language-neutral principles come first. Each part of the stack adds its own section below them.

## Readable, organised code

- Write clean, organised code that is easy to navigate and read. A newcomer should find where a feature lives from its name.
- Name things in the project's own terms. When the project keeps a glossary (`GLOSSARY.md`), use its words and avoid the synonyms it rules out.
- Keep units small: a function or type does one thing and reads easily.
- Prefer clear code to comments. Comment the reason for a non-obvious choice, not what the code already says.

## Modules and seams

- Build deep modules: a small interface with real behaviour behind it. Callers should need to know little to use a module.
- The core owns its interfaces. Infrastructure (databases, HTTP clients, messaging, the file system) implements them at the seams and depends inward.
- Put interfaces at the seams where they buy something: a real second implementation, a test double for something slow or external, or a boundary you expect to change. An interface with one implementation and no seam is ceremony.

## Patterns where they earn their place

Reach for well-established patterns when the project's size and problem call for them:

- **Mediator:** a request is sent to its handler through a mediator, so callers do not know the handler. This is the pattern, not a particular package; how a project implements it is its own decision.
- **CQRS:** commands (which change state) and queries (which read it) are kept apart, with their own models where that helps.
- **Events:** domain events record something that happened inside the core; integration events tell other services about it.
- **Command objects:** an operation and its inputs as one object that can be validated, logged, queued or retried.

## Proportion

Ceremony scales with the project. A small project can call a service directly, or keep reads and writes together, where a large one benefits from the full pattern. Splitting code into many tiny functions to keep each one small is as much a smell as one long function. When a significant choice is made, such as adopting or dropping a pattern, record it as an architecture decision record in `docs/adr/`, through `/grill-with-docs` or the `domain-modeling` skill, which keep the format.

## Errors and inputs

- Validate input at the boundary where it enters, and fail with a clear message.
- Handle an error where something useful can be done about it; otherwise let it propagate. Never swallow one silently.
- Make invalid states hard to represent: prefer types and constructors that reject bad values over checks scattered through the code.

## Tests

- Test behaviour through the public interface of a module, not its internals.
- Cover failure cases as well as success.
- A test name says the scenario and the expected result.


## .NET

`Directory.Build.props` turns on `AnalysisLevel=latest-all`, `EnforceCodeStyleInBuild`, nullable reference types and `TreatWarningsAsErrors`. `.editorconfig` holds the style and naming rules, and the build enforces them. Fix the cause of an analyzer warning; suppress only with a justification comment at the narrowest scope (see `code-analyzers`).

- **Nullable:** no `!` null-forgiving operator without a comment explaining why the value cannot be null.
- **Namespaces:** file-scoped, matching the folder.
- **Naming:** PascalCase for types, methods, properties and constants; camelCase for locals and parameters; `_camelCase` for private fields; `I` prefix for interfaces; `Async` suffix on async methods.
- **Guard clauses:** `ArgumentNullException.ThrowIfNull`, `ArgumentException.ThrowIfNullOrWhiteSpace` and friends at public boundaries.
- **Async all the way:** no `.Result`, `.Wait()` or `.GetAwaiter().GetResult()`. Every async method takes a `CancellationToken` and passes it on. Outbound I/O has an explicit timeout.
- **Configuration:** strongly-typed options classes bound with `services.Configure<T>(configuration.GetSection(T.SectionName))` and injected as `IOptions<T>`. Precedence, highest first: secret store, environment variables (`Section__Key`), `appsettings.{Environment}.json`, `appsettings.json`.
- **Observability:** OpenTelemetry for traces, metrics and logs through the unified `AddOpenTelemetry()` builder with the OTLP exporter, configured by `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_SERVICE_NAME`. Structured logging with message templates; custom spans through an `ActivitySource`, custom metrics through a `Meter`.
- **Tests:** TUnit (`[Test]`, `await Assert.That(...)`), never xUnit, NUnit or MSTest. Name tests `Method_Scenario_ExpectedResult`.
- **Patterns in .NET:** a mediator can be a small hand-written dispatcher over DI as easily as a package; choose by the project's size. Domain events can be raised from entities and dispatched after a unit of work commits. Prefer records for commands, queries and events.
- **Project structure:** folders in one project while it is small, separate class libraries once it has real substance. The core's projects reference no infrastructure packages.


## Desktop app

### Structure

- Business rules live in C# feature projects. A rule in a React component, the preload script or the main process is in the wrong place.
- The preload API names what the user can do (`orders.list()`), not how it travels. It never exposes a general "send any message" function.
- Contract records change in both halves in the same commit (see `electron-dotnet`).

### TypeScript

- Keep `strict` on. No `any`, unless a comment explains why no better type is possible; prefer `unknown` and narrow it.
- Validate data where it arrives. A type assertion on a message, a file or a parsed JSON value is a claim, not a check.
- Do not leave a promise unhandled: await it, return it, or handle its failure.
- Name files and exports after the feature, as in the C# half. Two-space indentation, as `.editorconfig` sets.

### React

- Function components and hooks. Keep components small, and move anything beyond display state into a hook or behind the preload API.
- Every call to the .NET process has a loading, a failure and a result state in the interface.
- Clean up in effects: a listener or subscription that an effect adds, its cleanup removes.
- Styles use design tokens, CUBE CSS and CSS Modules, and the theme follows the operating system unless the user picks one (the `css-design-system` skill and its `react.md`).

### Tests

- **TypeScript:** Vitest is the default for unit tests. Keep logic in plain functions and hooks, so most tests need no Electron.
- **C#:** TUnit, as in the .NET section. Test features directly, not through the interface.

### Exceptions to the .NET section

- **Logging:** the engine writes nothing to stdout, because stdout carries the messages to the interface. Send logs to stderr or a file in the user's app data folder, and configure any console logger to use stderr. Never use `Console.WriteLine` in the engine or in anything it calls.
- **Observability:** nothing leaves the user's machine until the user agrees. Leave the OTLP exporter unregistered by default, ask in the app, and respect a later change of mind. Local logs and traces for the developer are fine.
