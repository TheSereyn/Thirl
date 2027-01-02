using System.Diagnostics.CodeAnalysis;
using Renci.SshNet;
using Thirl.Sessions;
using Session = Renci.SshNet.Session;

namespace Thirl.Ssh;

/// <summary>
/// Signs in with a key file, but reads it, and asks for its passphrase, only once the host wants a key. When that does
/// not do, the next method gets its turn.
/// </summary>
/// <param name="username">Who signs in.</param>
/// <param name="progress">Follows the sign-in.</param>
/// <param name="request">The key file.</param>
/// <param name="allowsOlder">Whether the key may sign with SHA-1.</param>
/// <param name="readLimit">The time to read the file.</param>
internal sealed class KeySignIn(string username, SignInProgress progress, KeyRequest request, bool allowsOlder, TimeSpan readLimit) : AuthenticationMethod(username)
{
    private bool _hasTried;
    private bool _isWaiting;

    public override string Name => "publickey";

    /// <summary>The host let the user in with a signature with SHA-1.</summary>
    public bool HasUsedSha1 { get; private set; }

    [SuppressMessage("Reliability", "CA2000", Justification = "SSH.NET can use the method on another thread after it has returned. A disposed one would then crash the engine.")]
    public override AuthenticationResult Authenticate(Session session)
    {
        if (_hasTried)
        {
            // The host wants a second key, and there is none.
            return AuthenticationResult.Failure;
        }

        _hasTried = true;
        progress.Follow(session);
        var (loaded, problem) = progress.Ask(cancellationToken => KeyFile.LoadAsync(request.Path, allowsOlder, request.AskPassphraseAsync, readLimit, cancellationToken));
        using var key = loaded;
        if (key is null)
        {
            progress.Decided();
            request.Done(problem ?? KeyResult.FileDamaged);
            return AuthenticationResult.Failure;
        }

        _isWaiting = true;
        var method = new PrivateKeyAuthenticationMethod(Username, key);
        var result = method.Authenticate(session);
        _isWaiting = false;
        progress.Decided();
        AllowedAuthentications = method.AllowedAuthentications;
        HasUsedSha1 = result != AuthenticationResult.Failure && key.HasUsedSha1;
        if (result != AuthenticationResult.Success)
        {
            request.Done(result == AuthenticationResult.PartialSuccess ? KeyResult.NeedsMore : KeyResult.Refused);
        }

        return result;
    }

    /// <summary>The host closed the connection. If that was its answer to the key, it refused that.</summary>
    public void HungUp()
    {
        if (_isWaiting)
        {
            request.Done(KeyResult.Refused);
        }
    }
}
