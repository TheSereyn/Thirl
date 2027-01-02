using System.Diagnostics.CodeAnalysis;
using Renci.SshNet;
using Renci.SshNet.Security;
using SshNet.Agent;
using Thirl.Sessions;
using Session = Renci.SshNet.Session;

namespace Thirl.Ssh;

/// <summary>
/// Signs in with the user's keys, but reads a key file or asks the agent only once the host wants a key. When that does
/// not do, the next method gets its turn.
/// </summary>
/// <param name="username">Who signs in.</param>
/// <param name="progress">Follows the sign-in.</param>
/// <param name="request">Which keys, and who wants to know how it went.</param>
/// <param name="agents">The SSH agents of this computer.</param>
/// <param name="allowsOlder">Whether a key may sign with SHA-1.</param>
/// <param name="readLimit">The time to read the file, or for an agent to say which keys it has.</param>
internal sealed class KeySignIn(string username, SignInProgress progress, KeyRequest request, SshAgents agents, bool allowsOlder, TimeSpan readLimit) : AuthenticationMethod(username)
{
    private bool _hasTried;

    /// <summary>The keys that the host has to decide on now.</summary>
    private UserKeys? _offered;

    public override string Name => "publickey";

    /// <summary>The host let the user in with a signature with SHA-1.</summary>
    public bool HasUsedSha1 { get; private set; }

    public override AuthenticationResult Authenticate(Session session)
    {
        if (_hasTried)
        {
            // The host wants a second key, and there is none.
            return AuthenticationResult.Failure;
        }

        _hasTried = true;
        progress.Follow(session);
        var (loaded, problem) = progress.Ask(LoadAsync);
        using var keys = loaded;
        if (keys is null)
        {
            progress.Decided();
            request.Done(problem ?? KeyResult.Refused);
            return AuthenticationResult.Failure;
        }

        _offered = keys;
        var (result, hasDeclined) = Offer(keys, session);
        _offered = null;
        progress.Decided();
        HasUsedSha1 = result != AuthenticationResult.Failure && keys.HasUsedSha1;
        if (result != AuthenticationResult.Success)
        {
            request.Done(result == AuthenticationResult.PartialSuccess ? KeyResult.NeedsMore : hasDeclined ? KeyResult.AgentDeclined : KeyResult.Refused);
        }

        return result;
    }

    /// <summary>The host closed the connection. If that was its answer to the keys, it refused them.</summary>
    public void HungUp()
    {
        if (_offered is { IsSigning: false })
        {
            request.Done(KeyResult.Refused);
        }
    }

    private Task<(UserKeys? Keys, KeyResult? Problem)> LoadAsync(CancellationToken cancellationToken)
    {
        return request switch
        {
            KeyFileRequest file => KeyFile.LoadAsync(file.Path, allowsOlder, file.AskPassphraseAsync, readLimit, cancellationToken),
            AgentRequest agent => AgentKeys.LoadAsync(agents, agent.Choice.Fingerprint, allowsOlder, progress, readLimit, cancellationToken),
            _ => throw new InvalidOperationException("The kind of key is not known."),
        };
    }

    /// <summary>Goes on with the keys after one that did not sign, because the user can have allowed only some of them.</summary>
    [SuppressMessage("Reliability", "CA2000", Justification = "SSH.NET can use the method on another thread after it has returned. A disposed one would then crash the engine.")]
    private (AuthenticationResult Result, bool HasDeclined) Offer(UserKeys keys, Session session)
    {
        var left = keys.HostKeyAlgorithms;
        var hasDeclined = false;
        while (left.Count > 0)
        {
            var method = new PrivateKeyAuthenticationMethod(Username, new Source(left));
            try
            {
                var result = method.Authenticate(session);
                AllowedAuthentications = method.AllowedAuthentications;
                return (result, hasDeclined);
            }
            catch (SshAgentException)
            {
                hasDeclined = true;

                // Without the other ways to sign with that key, because whoever said no to one says no to all.
                var declined = keys.LastUsed;
                left = [.. left.SkipWhile(way => !way.Data.AsSpan().SequenceEqual(declined)).SkipWhile(way => way.Data.AsSpan().SequenceEqual(declined))];
            }
        }

        return (AuthenticationResult.Failure, hasDeclined);
    }

    private sealed record Source(IReadOnlyCollection<HostAlgorithm> HostKeyAlgorithms) : IPrivateKeySource;
}
