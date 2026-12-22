namespace Thirl.Sessions;

/// <summary>A session was asked for something that it cannot do at this point of its life.</summary>
public sealed class WrongStateException : InvalidOperationException
{
    public WrongStateException()
    {
    }

    public WrongStateException(string message)
        : base(message)
    {
    }

    public WrongStateException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
