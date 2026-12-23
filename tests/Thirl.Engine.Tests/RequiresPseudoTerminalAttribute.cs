namespace Thirl.Engine.Tests;

/// <summary>Skips a test where there is no pseudo-terminal to stand in for a serial port.</summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class RequiresPseudoTerminalAttribute() : SkipAttribute("Needs a pseudo-terminal, which only Linux has in the form of a serial port")
{
    public override Task<bool> ShouldSkip(TestRegisteredContext context)
    {
        return Task.FromResult(!OperatingSystem.IsLinux());
    }
}
