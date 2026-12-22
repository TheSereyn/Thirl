---
name: tunit-testing
description: "TUnit on Microsoft Testing Platform: writing, running and filtering tests in this .NET 11 project. Use when writing or fixing a test, running tests from the command line or CI, or translating xUnit, NUnit or MSTest habits."
---

# TUnit Testing

This project tests with **TUnit** on **Microsoft Testing Platform (MTP)**, run natively by `dotnet test` on .NET 11. The habits that break it are xUnit or NUnit syntax and VSTest command-line flags; the tables below give the TUnit form of each. Check anything not covered here against <https://tunit.dev/docs/intro>.

## Setup

- Test projects are console apps (`<OutputType>Exe</OutputType>`) that reference the `TUnit` package. Its version lives in `Directory.Packages.props`.
- Leave out `Microsoft.NET.Test.Sdk` and `coverlet.*`: both break TUnit discovery or coverage. Coverage and TRX reports come with the `TUnit` package.
- `global.json` sets `"test": { "runner": "Microsoft.Testing.Platform" }`, so `dotnet test` runs MTP directly. `TestingPlatformDotnetTestSupport` is not needed, and MTP flags go straight after `dotnet test` with no `--` separator.
- `dotnet new install TUnit.Templates` then `dotnet new TUnit -n {{PROJECT_NAME}}.Tests` scaffolds a project; delete the sample tests it generates.

## Running tests

```bash
dotnet test                                            # everything
dotnet test tests/{{PROJECT_NAME}}.Tests/              # one project
dotnet test --treenode-filter "/*/*/OrderTests/*"      # one class: /Assembly/Namespace/Class/Test
dotnet test --treenode-filter "/*/*/*/*[Category=Smoke]"
dotnet test -c Release --report-trx --coverage         # CI: TRX report and coverage
```

| Purpose | VSTest form (fails with "Zero tests ran") | MTP form |
|---|---|---|
| Filter | `--filter "Category=X"` | `--treenode-filter "/*/*/*/*[Category=X]"` |
| TRX report | `--logger "trx;LogFileName=results.trx"` | `--report-trx --report-trx-filename results.trx` |
| Coverage | `--collect:"XPlat Code Coverage"` | `--coverage` (`--coverage-output-format cobertura` for Cobertura) |

## Writing tests

Name tests `Method_Scenario_ExpectedResult` and arrange, act, assert. Every assertion is awaited; an assertion without `await` never runs (analyzer TUnitAssertions0002 flags it).

```csharp
public class OrderServiceTests
{
    [Test]
    public async Task Create_WithNoLines_ThrowsValidationException()
    {
        var service = new OrderService();

        await Assert.That(() => service.Create(lines: [])).Throws<ValidationException>();
    }

    [Test]
    [Arguments("abc", true)]
    [Arguments("ab1", false)]
    public async Task IsValidCode_ReturnsWhetherInputIsLettersOnly(string input, bool expected)
    {
        await Assert.That(CodeRules.IsValidCode(input)).IsEqualTo(expected);
    }
}
```

### Assertions

```csharp
await Assert.That(actual).IsEqualTo(expected);
await Assert.That(result).IsNotNull();
await Assert.That(items).Count().IsEqualTo(3);
await Assert.That(items).Contains("expected");
await Assert.That(items).DoesNotContain("excluded");
await Assert.That(items).IsEmpty();
var order = await Assert.That(orders).HasSingleItem();

var ex = await Assert.That(() => Parse("bad")).Throws<FormatException>();   // returns the exception
await Assert.That(() => Run()).Throws<InvalidOperationException>().WithMessage("Operation failed");
await Assert.That(() => Run()).ThrowsNothing();
```

`Throws<T>()` accepts `T` or a subclass; `ThrowsExactly<T>()` requires that exact type.

### Data and lifecycle

```csharp
[Test, Skip("Reason")]                       // skipped test

public static IEnumerable<(int, int)> Pairs() => [(1, 2), (2, 3)];

[Test]
[MethodDataSource(nameof(Pairs))]            // data from a method
public async Task Increment_AddsOne(int input, int expected) { }

[Before(Test)]     public Task SetUp() { }                   // before each test
[After(Test)]      public Task TearDown() { }                // after each test
[Before(Class)]    public static Task ClassSetUp() { }       // once per class
[After(Class)]     public static Task ClassTearDown() { }
[Before(Assembly)] public static Task AssemblySetUp() { }    // once per test assembly
[After(Assembly)]  public static Task AssemblyTearDown() { }
```

Mark tests that share state `[NotInParallel]`; TUnit runs tests in parallel by default.

### From xUnit, NUnit and MSTest

| Concept | xUnit | NUnit | TUnit |
|---|---|---|---|
| Test | `[Fact]` | `[Test]` | `[Test]` |
| Parameterised | `[Theory]` + `[InlineData]` | `[TestCase]` | `[Test]` + `[Arguments]` |
| Per-test setup / teardown | constructor / `IDisposable` | `[SetUp]` / `[TearDown]` | `[Before(Test)]` / `[After(Test)]` |
| Shared setup | `IClassFixture<T>` | `[OneTimeSetUp]` | static `[Before(Class)]` |
| Equal | `Assert.Equal(e, a)` | `Assert.AreEqual(e, a)` | `await Assert.That(a).IsEqualTo(e)` |
| Throws | `Assert.Throws<T>(...)` | `Assert.Throws<T>(...)` | `await Assert.That(...).Throws<T>()` |

## Integration tests with WebApplicationFactory

Replace hosted services and clients that reach real infrastructure:

```csharp
public sealed class ApiFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder) =>
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IHostedService>();
            services.AddSingleton<IPaymentGateway, FakePaymentGateway>();
        });
}
```

## References

- [TUnit documentation](https://tunit.dev/docs/intro)
- [Testing with `dotnet test` and Microsoft Testing Platform](https://learn.microsoft.com/dotnet/core/testing/unit-testing-with-dotnet-test)
