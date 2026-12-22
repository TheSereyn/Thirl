using Renci.SshNet;

namespace Thirl.Ssh;

/// <summary>
/// Signs in with a password, but asks for it only once the host wants one. SSH.NET's own method needs
/// the password before it connects.
/// </summary>
internal sealed class PasswordQuestion(string username, Func<string> ask) : AuthenticationMethod(username)
{
    public override string Name => "password";

    public override AuthenticationResult Authenticate(Session session)
    {
        // Held by this call only.
        using var method = new PasswordAuthenticationMethod(Username, ask());
        var result = method.Authenticate(session);
        AllowedAuthentications = method.AllowedAuthentications;
        return result;
    }
}
