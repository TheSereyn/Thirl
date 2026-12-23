using System.Net.Sockets;

namespace Thirl.Telnet;

/// <summary>Notices a host that has silently gone, through TCP, because Telnet has nothing for it.</summary>
internal static class KeepAlive
{
    /// <summary>The questions without an answer after which the system gives a connection up.</summary>
    private const int Questions = 3;

    /// <summary>IPPROTO_TCP and TCP_INFO of Linux, and where its answer has the fields that count here.</summary>
    private const int LinuxTcp = 6;
    private const int LinuxInfo = 11;
    private const int ProbesAt = 3;
    private const int UnansweredAt = 24;
    private const int LastAnswerAt = 56;
    private const int InfoLength = 60;

    /// <summary>
    /// Lets the system ask a quiet host whether it is still there, and give up after twice the heartbeat.
    /// </summary>
    public static void Start(Socket socket, TimeSpan heartBeat)
    {
        var seconds = Math.Max(1, (int)heartBeat.TotalSeconds);
        socket.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.KeepAlive, true);
        socket.SetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveTime, seconds);
        socket.SetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveInterval, Math.Max(1, seconds / Questions));
        socket.SetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveRetryCount, Questions);
    }

    /// <summary>
    /// Completes when a host leaves what the user sent unanswered for three heartbeats. The system asks only
    /// a quiet connection, and Linux otherwise repeats what was sent for a quarter of an hour. Windows gives
    /// up by itself within half a minute. A host that is only slow to read does answer.
    /// </summary>
    public static async Task WaitForSilenceAsync(Socket socket, TimeSpan heartBeat, CancellationToken cancellationToken)
    {
        if (!OperatingSystem.IsLinux())
        {
            await Task.Delay(Timeout.Infinite, cancellationToken);
        }

        var info = new byte[InfoLength];
        do
        {
            await Task.Delay(heartBeat / Questions, cancellationToken);
        }
        while (socket.GetRawSocketOption(LinuxTcp, LinuxInfo, info) < InfoLength || !IsSilent(info, Questions * heartBeat));
    }

    /// <param name="info">The tcp_info of Linux.</param>
    /// <param name="limit">How long the host may be silent.</param>
    internal static bool IsSilent(ReadOnlySpan<byte> info, TimeSpan limit)
    {
        var isWaiting = info[ProbesAt] > 0 || BitConverter.ToUInt32(info[UnansweredAt..]) > 0;
        return isWaiting && BitConverter.ToUInt32(info[LastAnswerAt..]) >= limit.TotalMilliseconds;
    }
}
