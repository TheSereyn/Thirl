namespace Thirl.Sessions;

/// <summary>A connection failed. The reason is all that leaves the engine.</summary>
public class TransportException : Exception
{
    public EndReason Reason { get; init; } = EndReason.Failed;

    /// <summary>The ways to sign in that the host allows, by their SSH names, for <see cref="EndReason.NoSupportedSignIn"/>.</summary>
    public IReadOnlyList<string> SignInMethods { get; init; } = [];

    /// <summary>Who may use the serial port, for <see cref="EndReason.NoPermission"/>, when that is known.</summary>
    public PortGroup? PortGroup { get; init; }

    /// <summary>The older algorithms that the host needs, as <see cref="SessionStatus.Ended"/> has them.</summary>
    public IReadOnlyList<string>? OlderAlgorithms { get; init; }

    public TransportException()
    {
    }

    public TransportException(string message)
        : base(message)
    {
    }

    public TransportException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}

/// <summary>The host offered a key that was not accepted.</summary>
public sealed class HostKeyRefusedException : TransportException
{
    public HostKeyRefusedException()
    {
    }

    public HostKeyRefusedException(string message)
        : base(message)
    {
    }

    public HostKeyRefusedException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
