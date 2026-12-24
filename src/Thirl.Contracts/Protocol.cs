namespace Thirl.Contracts;

/// <summary>What both halves must agree on before they exchange anything else.</summary>
public static class Protocol
{
    /// <summary>Raise this with every breaking change to a message.</summary>
    public const int Version = 12;
}
