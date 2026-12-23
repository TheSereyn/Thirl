using System.Net;
using System.Net.Sockets;

namespace Thirl.Engine.Tests;

/// <summary>Stands between the engine and a server, for one connection at a time, and can fall silent.</summary>
internal sealed class Relay : IAsyncDisposable
{
    private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
    private readonly CancellationTokenSource _closing = new();
    private readonly int _target;
    private readonly Task _work;
    private volatile bool _silent;
    private volatile bool _frozen;
    private volatile TcpClient? _client;
    private volatile Task _connection = Task.CompletedTask;

    public Relay(int target)
    {
        _target = target;
        _listener.Start();
        _work = AcceptAsync();
    }

    public int Port => ((IPEndPoint)_listener.LocalEndpoint).Port;

    /// <summary>Completes when the engine has closed its last connection.</summary>
    public Task Closed => _connection;

    /// <summary>Passes nothing on from now, but keeps the connection open.</summary>
    public void FallSilent()
    {
        _silent = true;
    }

    /// <summary>Takes nothing in any more, so that what the engine sends gets stuck on its side.</summary>
    public void Freeze()
    {
        _frozen = true;
    }

    /// <summary>Breaks the connection with the engine, as a router does when it restarts.</summary>
    public void Break()
    {
        // Without a goodbye: the other side gets a reset.
        _client?.Client.LingerState = new LingerOption(true, 0);
        _client?.Client.Close();
    }

    public async ValueTask DisposeAsync()
    {
        await _closing.CancelAsync();
        await _work;
        _listener.Dispose();
        _closing.Dispose();
    }

    private async Task AcceptAsync()
    {
        try
        {
            while (true)
            {
                var client = await _listener.AcceptTcpClientAsync(_closing.Token);
                _client = client;
                _connection = ConnectAsync(client);
                await _connection;
            }
        }
        catch (OperationCanceledException)
        {
            // The test is over.
        }
    }

    private async Task ConnectAsync(TcpClient client)
    {
        using (client)
        using (var server = new TcpClient())
        {
            await server.ConnectAsync(IPAddress.Loopback, _target, _closing.Token);
            await Task.WhenAll(PassAsync(client, server), PassAsync(server, client));
        }
    }

    private async Task PassAsync(TcpClient from, TcpClient to)
    {
        var buffer = new byte[16 * 1024];
        try
        {
            while (await from.GetStream().ReadAsync(buffer, _closing.Token) is > 0 and var length)
            {
                if (_frozen)
                {
                    await Task.Delay(Timeout.Infinite, _closing.Token);
                }

                if (!_silent)
                {
                    await to.GetStream().WriteAsync(buffer.AsMemory(0, length), _closing.Token);
                }
            }
        }
        catch (Exception error) when (error is IOException or ObjectDisposedException or InvalidOperationException)
        {
            // One of the two sides closed the connection.
        }

        // The end of one side is the end of the other.
        to.Close();
    }
}
