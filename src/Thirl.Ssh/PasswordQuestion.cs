using Renci.SshNet;

namespace Thirl.Ssh;

/// <summary>
/// Signs in with a password, but asks for it only once the host wants one. SSH.NET's own method needs
/// the password before it connects. Also reports when the host ends the connection.
/// </summary>
internal sealed class PasswordQuestion(string username, Func<string> ask, Action onDisconnected) : AuthenticationMethod(username)
{
    public override string Name => "password";

    public override AuthenticationResult Authenticate(Session session)
    {
        // Only the session tells that the host said goodbye. The client and the shell do not pass it on.
        session.Disconnected += (_, _) => onDisconnected();

        // Held by this call only.
        using var method = new PasswordAuthenticationMethod(Username, ask());
        var result = method.Authenticate(session);
        AllowedAuthentications = method.AllowedAuthentications;
        return result;
    }
}
