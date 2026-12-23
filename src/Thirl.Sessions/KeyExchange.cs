namespace Thirl.Sessions;

/// <summary>The method that protects the keys of a session.</summary>
/// <param name="Name">Its name in SSH, such as <c>mlkem768x25519-sha256</c>.</param>
/// <param name="IsPostQuantum">Whether what is recorded today stays secret from a quantum computer of the future.</param>
public sealed record KeyExchange(string Name, bool IsPostQuantum);
