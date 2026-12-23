namespace Thirl.Sessions;

/// <summary>What a session is connected to once it can take input, such as a shell on a host.</summary>
public interface IShell : IAsyncDisposable
{
    Protection Protection { get; }

    /// <summary>Whether <see cref="SendBreakAsync"/> can do something.</summary>
    bool CanBreak { get; }

    /// <summary>Completes when the shell or its connection ends, with the reason.</summary>
    Task<EndReason> Ended { get; }

    /// <summary>The next output, as the bytes the host sent. Empty when there is no more.</summary>
    ValueTask<ReadOnlyMemory<byte>> ReadOutputAsync(CancellationToken cancellationToken);

    Task WriteAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken);

    void Resize(TerminalSize size);

    /// <summary>Only when <see cref="CanBreak"/> says so.</summary>
    Task SendBreakAsync(CancellationToken cancellationToken);
}
