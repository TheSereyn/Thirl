using System.Diagnostics.CodeAnalysis;

namespace Thirl.Sessions;

/// <summary>How much of the pasted text was sent.</summary>
/// <param name="Sent">The lines that were sent.</param>
/// <param name="Lines">All of them.</param>
public sealed record PasteProgress(int Sent, int Lines);

/// <summary>
/// A device on a serial port that gets a paste line by line, with a wait after each one, because many devices
/// lose characters otherwise. What the user types meanwhile is sent after the paste.
/// </summary>
internal sealed class PacedShell : IShell
{
    /// <summary>Often enough to follow, and a short paste is over before it.</summary>
    private static readonly TimeSpan _reportEvery = TimeSpan.FromMilliseconds(250);

    private readonly ISerialShell _shell;
    private readonly TimeProvider _time;
    private readonly Action<PasteProgress?> _onProgress;
    private readonly ITimer _reporting;
    private readonly Lock _lock = new();

    /// <summary>The last thing to send so far. Each one waits for the one before.</summary>
    private Task _last = Task.CompletedTask;

    [SuppressMessage("Usage", "CA2213", Justification = "It holds nothing to release, and a paste that is still stopping can use it.")]
    private CancellationTokenSource _stop = new();
    private TimeSpan _wait;

    /// <summary>The pastes that are not over, and the lines of those and of the ones just before them.</summary>
    private int _pastes;
    private int _lines;
    private int _sent;
    private PasteProgress? _reported;

    /// <summary>The device was told that a paste starts, and not yet that it ends. Only the paste that is sent now uses it.</summary>
    private bool _isInsideMarks;

    /// <param name="shell">The device.</param>
    /// <param name="wait">The wait after each pasted line.</param>
    /// <param name="time">The clock for the waits.</param>
    /// <param name="onProgress">Gets how far a paste is, if it takes long enough to follow, and then null at its end.</param>
    public PacedShell(ISerialShell shell, TimeSpan wait, TimeProvider time, Action<PasteProgress?> onProgress)
    {
        _shell = shell;
        _wait = wait;
        _time = time;
        _onProgress = onProgress;
        _reporting = time.CreateTimer(_ => Report(), null, Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
    }

    public Protection Protection => _shell.Protection;

    public bool CanBreak => _shell.CanBreak;

    public ControlLines? ControlLines => _shell.ControlLines;

    public Task<EndReason> Ended => _shell.Ended;

    public ValueTask<ReadOnlyMemory<byte>> ReadOutputAsync(CancellationToken cancellationToken)
    {
        return _shell.ReadOutputAsync(cancellationToken);
    }

    public Task WriteAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken)
    {
        lock (_lock)
        {
            return _last = AfterAsync(_last, () => _shell.WriteAsync(input, cancellationToken));
        }
    }

    /// <summary>
    /// Sends pasted text after all that was typed or pasted before. Completes when it was sent or stopped. Only
    /// <see cref="StopPasteAsync"/> stops it, so it takes no token.
    /// </summary>
    /// <exception cref="WrongStateException">The port has gone.</exception>
    public Task PasteAsync(ReadOnlyMemory<byte> text)
    {
        var lines = PastedText.Lines(text).Count(PastedText.IsText);
        lock (_lock)
        {
            if (_pastes++ == 0)
            {
                (_lines, _sent) = (0, 0);
                _reporting.Change(_reportEvery, _reportEvery);
            }

            _lines += lines;
            var stop = _stop.Token;
            return _last = AfterAsync(_last, () => SendPasteAsync(text, stop));
        }
    }

    /// <summary>Sends nothing more of what was pasted. What the user typed after it is sent now.</summary>
    public Task StopPasteAsync()
    {
        CancellationTokenSource stop;
        lock (_lock)
        {
            stop = _stop;
            _stop = new CancellationTokenSource();
        }

        return stop.CancelAsync();
    }

    /// <summary>Changes the wait after each line, from the next one on.</summary>
    public void SetPasteWait(TimeSpan wait)
    {
        lock (_lock)
        {
            _wait = wait;
        }
    }

    public Task SendBreakAsync(CancellationToken cancellationToken)
    {
        return _shell.SendBreakAsync(cancellationToken);
    }

    public Task SetControlLineAsync(ControlLine line, bool isOn, CancellationToken cancellationToken)
    {
        return _shell.SetControlLineAsync(line, isOn, cancellationToken);
    }

    public void Resize(TerminalSize size)
    {
        _shell.Resize(size);
    }

    public async ValueTask DisposeAsync()
    {
        await StopPasteAsync();
        await _shell.DisposeAsync();
        await _reporting.DisposeAsync();
    }

    private static async Task AfterAsync(Task last, Func<Task> send)
    {
        // Whoever asked for the last one hears of its failure.
        await last.ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
        await send();
    }

    private async Task SendPasteAsync(ReadOnlyMemory<byte> text, CancellationToken stop)
    {
        try
        {
            await SendLinesAsync(text, stop);
        }
        catch (OperationCanceledException) when (stop.IsCancellationRequested)
        {
            // What follows can wait for the device, and is not part of the paste for the user.
        }
        finally
        {
            EndPaste();
        }

        if (_isInsideMarks && stop.IsCancellationRequested)
        {
            // Otherwise the device takes all that the user types from now on for pasted text.
            _isInsideMarks = false;
            await _shell.WriteAsync(PastedText.End, CancellationToken.None);
        }
    }

    private async Task SendLinesAsync(ReadOnlyMemory<byte> text, CancellationToken stop)
    {
        foreach (var line in PastedText.Lines(text))
        {
            stop.ThrowIfCancellationRequested();
            _isInsideMarks |= PastedText.HasStart(line);
            await _shell.SendOutAsync(line, stop);
            _isInsideMarks &= !PastedText.HasEnd(line);
            if (PastedText.IsText(line))
            {
                lock (_lock)
                {
                    _sent++;
                }
            }

            if (PastedText.EndsLine(line))
            {
                await Task.Delay(CurrentWait(), _time, stop);
            }
        }
    }

    private TimeSpan CurrentWait()
    {
        lock (_lock)
        {
            return _wait;
        }
    }

    private void EndPaste()
    {
        lock (_lock)
        {
            if (--_pastes > 0)
            {
                return;
            }

            _reporting.Change(Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
            if (_reported is not null)
            {
                // Tells whether all of it was sent.
                ReportNow();
                _reported = null;
                _onProgress(null);
            }
        }
    }

    private void Report()
    {
        // Under the lock, so that the end of the paste is what comes last.
        lock (_lock)
        {
            if (_pastes > 0)
            {
                ReportNow();
            }
        }
    }

    private void ReportNow()
    {
        var progress = new PasteProgress(_sent, _lines);
        if (progress != _reported)
        {
            _reported = progress;
            _onProgress(progress);
        }
    }
}
