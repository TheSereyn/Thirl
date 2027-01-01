namespace Thirl.Engine;

/// <summary>A saved host is no longer what the user saw when they typed its password.</summary>
internal sealed class HostChangedException : Exception
{
    public HostChangedException()
        : this("The host was changed in the meantime.")
    {
    }

    public HostChangedException(string message)
        : base(message)
    {
    }

    public HostChangedException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
