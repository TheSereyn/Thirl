using System.Runtime.CompilerServices;
using Renci.SshNet;
using Renci.SshNet.Messages;
using Renci.SshNet.Messages.Connection;

namespace Thirl.Ssh;

/// <summary>
/// What Thirl needs of SSH.NET and SSH.NET does not offer: to ask a host for an answer while a session is
/// quiet. The tests of a silent host fail when an update of SSH.NET changes these.
/// </summary>
internal static class SshNetInternals
{
    /// <summary>The session of a client that is connected.</summary>
    public static Session SessionOf(SshClient client)
    {
        return (Session)GetSession(client);
    }

    /// <summary>Sends a request about the whole connection, to which the host has to answer.</summary>
    public static void SendRequest(Session session, byte[] name)
    {
        SendMessage(session, NewGlobalRequest(name, wantReply: true));
    }

    [UnsafeAccessor(UnsafeAccessorKind.Method, Name = "get_Session")]
    [return: UnsafeAccessorType("Renci.SshNet.ISession, Renci.SshNet")]
    private static extern object GetSession(BaseClient client);

    [UnsafeAccessor(UnsafeAccessorKind.Method)]
    private static extern void SendMessage(Session session, Message message);

    [UnsafeAccessor(UnsafeAccessorKind.Constructor)]
    private static extern GlobalRequestMessage NewGlobalRequest(byte[] requestName, bool wantReply);
}
