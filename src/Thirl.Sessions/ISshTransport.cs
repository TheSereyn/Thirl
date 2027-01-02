namespace Thirl.Sessions;

/// <summary>Reaches hosts over SSH.</summary>
public interface ISshTransport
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
/// <param name="Key">The key to sign in with before anything else, or null for none.</param>
/// <param name="AllowsOlderAlgorithms">The user allowed algorithms for this host that are less safe, for when it has no better ones.</param>
/// <param name="AcceptHostKey">Decides on the host's key, before anything is sent to sign in.</param>
/// <param name="AskPasswordAsync">Gives the password, when the host wants it. True when the last one was wrong. The transport disposes it as soon as the host has answered.</param>
/// <param name="AskQuestionsAsync">Asks the user what the host asks. The answers are in the order of the questions.</param>
/// <param name="Refused">Called each time that the host refuses a password or the answers to its questions, before anything is asked again. Also when it hangs up instead.</param>
public sealed record ConnectRequest(
    HostAddress Address,
    TerminalSize Size,
    IReadOnlyList<string> PreferredKeyTypes,
    KeyRequest? Key,
    bool AllowsOlderAlgorithms,
    Func<HostKey, bool> AcceptHostKey,
    Func<bool, CancellationToken, Task<Secret>> AskPasswordAsync,
    Func<HostQuestions, CancellationToken, Task<IReadOnlyList<string>>> AskQuestionsAsync,
    Action Refused);

/// <summary>A key file to sign in with.</summary>
/// <param name="Path">Where it is. Nothing of it is read before the host wants a key.</param>
/// <param name="AskPassphraseAsync">Gives the passphrase, when the key has one. True when the last one was wrong. The transport disposes it at once.</param>
/// <param name="Done">Called when the key did not sign the user in, or not by itself, before anything else is asked.</param>
public sealed record KeyRequest(string Path, Func<bool, CancellationToken, Task<Secret>> AskPassphraseAsync, Action<KeyResult> Done);
