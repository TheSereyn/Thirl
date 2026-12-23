namespace Thirl.Sessions;

/// <summary>What the user wants to do about a host's key.</summary>
public enum HostKeyDecision
{
    /// <summary>Do not connect.</summary>
    Cancel,

    /// <summary>Connect to a host that is not trusted yet, and do not remember it.</summary>
    Once,

    /// <summary>Connect to a host that is not trusted yet, and trust it from now on.</summary>
    Trust,

    /// <summary>Connect to a trusted host with another key, and trust only that key from now on.</summary>
    Replace,
}
