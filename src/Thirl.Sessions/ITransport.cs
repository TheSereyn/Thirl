namespace Thirl.Sessions;

/// <summary>A way to reach a host, such as SSH.</summary>
public interface ITransport
{
    /// <summary>
    /// Connects, signs in and starts a shell.
    /// </summary>
    /// <exception cref="HostKeyRefusedException">
    /// <see cref="ConnectRequest.AcceptHostKey"/> refused the key. Nothing was sent to sign in.
    /// </exception>
    /// <exception cref="TransportException">The connection failed.</exception>
    Task<IShell> OpenAsync(ConnectRequest request, CancellationToken cancellationToken);
}

/// <summary>What a transport needs to connect.</summary>
/// <param name="Address">The host and the user.</param>
/// <param name="Size">The size of the terminal.</param>
/// <param name="PreferredKeyTypes">The types of host key to ask for first. The host chooses among all that are offered.</param>
/// <param name="AcceptHostKey">Decides on the host's key, before anything is sent to sign in.</param>
/// <param name="AskPasswordAsync">Gives the password, when the host wants it. True when the last one was wrong. The transport disposes it as soon as the host has answered.</param>
/// <param name="AskQuestionsAsync">Asks the user what the host asks. The answers are in the order of the questions.</param>
public sealed record ConnectRequest(
    HostAddress Address,
    TerminalSize Size,
    IReadOnlyList<string> PreferredKeyTypes,
    Func<HostKey, bool> AcceptHostKey,
    Func<bool, CancellationToken, Task<Secret>> AskPasswordAsync,
    Func<HostQuestions, CancellationToken, Task<IReadOnlyList<string>>> AskQuestionsAsync);

/// <summary>A running shell on a host.</summary>
public interface IShell : IAsyncDisposable
{
    /// <summary>The method that protects the session's keys.</summary>
    KeyExchange KeyExchange { get; }

    /// <summary>Completes when the shell or its connection ends, with the reason.</summary>
    Task<EndReason> Ended { get; }

    /// <summary>The next output, as the bytes the host sent. Empty when there is no more.</summary>
    ValueTask<ReadOnlyMemory<byte>> ReadOutputAsync(CancellationToken cancellationToken);

    Task WriteAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken);

    void Resize(TerminalSize size);
}
