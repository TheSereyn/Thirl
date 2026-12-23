using Renci.SshNet;

namespace Thirl.Ssh;

/// <summary>
/// Signs in with a password, but asks for it only once the host wants one. SSH.NET's own method needs
/// the password before it connects. Also reports when the host ends the connection.
/// </summary>
internal sealed class PasswordQuestion(string username, Func<string> ask, Action onDisconnected) : AuthenticationMethod(username)
{
    private volatile Session? _session;

    public override string Name => "password";

    /// <summary>Whether the host has the password, and has not said if it is right.</summary>
    public bool AwaitsVerdict { get; private set; }

    /// <summary>Hangs up while signing in. SSH.NET itself waits for the host until the time is up.</summary>
    public void HangUp()
    {
        _session?.Disconnect();
    }

    public override AuthenticationResult Authenticate(Session session)
    {
        // Only the session tells that the host said goodbye. The client and the shell do not pass it on.
        session.Disconnected += (_, _) => onDisconnected();
        _session = session;

        // Held by this call only.
        using var method = new PasswordAuthenticationMethod(Username, ask());
        AwaitsVerdict = true;
        var result = method.Authenticate(session);
        AwaitsVerdict = false;
        AllowedAuthentications = method.AllowedAuthentications;
        return result;
    }
}
