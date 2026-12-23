namespace Thirl.Telnet;

/// <summary>The bytes that mean something in Telnet, from RFC 854 and the RFCs of the options.</summary>
internal static class TelnetCode
{
    public const byte SubnegotiationEnd = 240;
    public const byte Break = 243;
    public const byte Subnegotiation = 250;
    public const byte Will = 251;
    public const byte Wont = 252;
    public const byte Do = 253;
    public const byte Dont = 254;

    /// <summary>Starts a command. As text, it is doubled.</summary>
    public const byte Command = 255;

    public const byte Binary = 0;
    public const byte Echo = 1;
    public const byte SuppressGoAhead = 3;
    public const byte TerminalType = 24;
    public const byte WindowSize = 31;

    /// <summary>In an option that asks for a value.</summary>
    public const byte Is = 0;
    public const byte Send = 1;
}
