using System.Diagnostics.CodeAnalysis;
using Renci.SshNet;

namespace Thirl.Ssh;

/// <summary>
/// Signs in with a password, but asks for it only once the host wants one, and again while it is wrong and
/// the host allows more attempts. SSH.NET's own method needs the password before it connects, and tries once.
/// </summary>
internal sealed class PasswordSignIn(string username, SignInProgress progress, Func<bool, CancellationToken, Task<string>> ask) : AuthenticationMethod(username)
{
    public override string Name => "password";

    [SuppressMessage("Reliability", "CA2000", Justification = "SSH.NET can use the method on another thread after it has returned. A disposed one would then crash the engine.")]
    public override AuthenticationResult Authenticate(Session session)
    {
        progress.Follow(session);
        for (var again = false; ; again = true)
        {
            // Held by this attempt only.
            var method = new PasswordAuthenticationMethod(Username, progress.Ask(cancellationToken => ask(again, cancellationToken)));
            var result = method.Authenticate(session);
            progress.Decided();
            AllowedAuthentications = method.AllowedAuthentications;
            if (result != AuthenticationResult.Failure || !AllowedAuthentications.Contains(Name))
            {
                return result;
            }
        }
    }
}
