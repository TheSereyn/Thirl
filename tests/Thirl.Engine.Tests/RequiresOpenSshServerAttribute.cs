namespace Thirl.Engine.Tests;

/// <summary>Skips a test where the tests cannot start an OpenSSH server.</summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class RequiresOpenSshServerAttribute() : SkipAttribute("Needs an OpenSSH server, which the tests start on Linux only")
{
    public override Task<bool> ShouldSkip(TestRegisteredContext context)
    {
        return Task.FromResult(!OperatingSystem.IsLinux());
    }
}
