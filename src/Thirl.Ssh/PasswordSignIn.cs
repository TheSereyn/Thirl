using System.Diagnostics.CodeAnalysis;
using System.Runtime.InteropServices;
using Renci.SshNet;
using Thirl.Sessions;
using Session = Renci.SshNet.Session;

namespace Thirl.Ssh;

/// <summary>
/// Signs in with a password, but asks for it only once the host wants one, and again while it is wrong and
/// the host allows more attempts. SSH.NET's own method needs the password before it connects, and tries once.
/// </summary>
internal sealed class PasswordSignIn(string username, SignInProgress progress, Func<bool, CancellationToken, Task<Secret>> ask, Action refused) : AuthenticationMethod(username)
{
    public override string Name => "password";

    [SuppressMessage("Reliability", "CA2000", Justification = "SSH.NET can use the method on another thread after it has returned. A disposed one would then crash the engine.")]
    public override AuthenticationResult Authenticate(Session session)
    {
        progress.Follow(session);
        for (var again = false; ; again = true)
        {
            // Overwritten once the host has answered. SSH.NET sends it and waits for that in one call, and keeps no copy.
            using var password = progress.Ask(cancellationToken => ask(again, cancellationToken));
            var method = new PasswordAuthenticationMethod(Username, ArrayOf(password));
            var result = method.Authenticate(session);
            progress.Decided();
            AllowedAuthentications = method.AllowedAuthentications;
            if (result == AuthenticationResult.Failure)
            {
                refused();
            }

            if (result != AuthenticationResult.Failure || !AllowedAuthentications.Contains(Name))
            {
                return result;
            }
        }
    }

    private static byte[] ArrayOf(Secret password)
    {
        return MemoryMarshal.TryGetArray(password.Bytes, out var bytes) && bytes.Array is { } array
            ? array
            : throw new InvalidOperationException("The password is not in an array.");
    }
}
