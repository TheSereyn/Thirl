using System.Net;
using System.Net.Sockets;
using System.Text;

namespace Thirl.Engine.Tests;

/// <summary>A host on this computer that does what the test says, byte for byte.</summary>
internal sealed class TelnetServer : IDisposable
{
    private readonly TcpListener _listener = new(IPAddress.Loopback, 0);

    public TelnetServer()
    {
        _listener.Start();
    }

    public string Address => $"127.0.0.1:{((IPEndPoint)_listener.LocalEndpoint).Port}";

    /// <summary>The next connection from the engine.</summary>
    public async Task<TelnetConnection> AcceptAsync(CancellationToken cancellationToken)
    {
        return new TelnetConnection(await _listener.AcceptSocketAsync(cancellationToken).AsTask().WaitAsync(TimeSpan.FromSeconds(20), cancellationToken));
    }

    public void Dispose()
    {
        _listener.Dispose();
    }
}

/// <summary>One connection, as the host sees it.</summary>
internal sealed class TelnetConnection(Socket socket) : IDisposable
{
    public async Task SendAsync(string text, CancellationToken cancellationToken)
    {
        await SendAsync(Encoding.UTF8.GetBytes(text), cancellationToken);
    }

    public async Task SendAsync(ReadOnlyMemory<byte> bytes, CancellationToken cancellationToken)
    {
        while (!bytes.IsEmpty)
        {
            bytes = bytes[await socket.SendAsync(bytes, cancellationToken)..];
        }
    }

    /// <summary>Sends a byte as urgent, as BSD's Telnet server does with the mark after output that it threw away.</summary>
    public async Task SendUrgentAsync(byte value, CancellationToken cancellationToken)
    {
        await socket.SendAsync(new[] { value }, SocketFlags.OutOfBand, cancellationToken);
    }

    /// <summary>Checks that exactly these bytes come next.</summary>
    public async Task ExpectAsync(ReadOnlyMemory<byte> expected, CancellationToken cancellationToken)
    {
        await Assert.That(Convert.ToHexString(await ReadAsync(expected.Length, cancellationToken))).IsEqualTo(Convert.ToHexString(expected.Span));
    }

    public async Task ExpectAsync(string expected, CancellationToken cancellationToken)
    {
        await ExpectAsync(Encoding.UTF8.GetBytes(expected), cancellationToken);
    }

    /// <summary>Closes the connection in the usual way.</summary>
    public void Close()
    {
        socket.Shutdown(SocketShutdown.Both);
        socket.Close();
    }

    /// <summary>Closes the connection without a look at what still comes, and refuses that once this time has passed.</summary>
    public async Task HangUpAsync(TimeSpan distance, CancellationToken cancellationToken)
    {
        socket.Shutdown(SocketShutdown.Send);
        await Task.Delay(distance, cancellationToken);
        socket.Close();
    }

    /// <summary>Breaks the connection, as a router does when it restarts.</summary>
    public void Break()
    {
        socket.LingerState = new LingerOption(true, 0);
        socket.Close();
    }

    public void Dispose()
    {
        socket.Dispose();
    }

    public async Task<byte[]> ReadAsync(int length, CancellationToken cancellationToken)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(TimeSpan.FromSeconds(20));
        var bytes = new byte[length];
        for (var end = 0; end < length;)
        {
            var read = await socket.ReceiveAsync(bytes.AsMemory(end), limit.Token);
            end += read > 0 ? read : throw new InvalidOperationException($"The engine closed the connection after {Convert.ToHexString(bytes.AsSpan(0, end))}.");
        }

        return bytes;
    }
}
