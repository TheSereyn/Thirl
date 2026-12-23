using System.Text;

namespace Thirl.Sessions.Tests;

/// <summary>How pasted text goes to a serial port, with a clock that the test controls.</summary>
public sealed class PasteTests : SessionScenario
{
    private static readonly TimeSpan _wait = TimeSpan.FromMilliseconds(50);
    private Session? _session;
    private TestSerialShell? _device;

    private Session Session => _session ?? throw new InvalidOperationException("No port is open.");

    private TestSerialShell Device => _device ?? throw new InvalidOperationException("No port is open.");

    [Before(Test)]
    public async Task OpenAsync(CancellationToken cancellationToken)
    {
        SerialAddress.Parse("COM3", new LineSettings(9600, 8, Parity.None, 1, FlowControl.None, dtr: true, rts: true, _wait), out var address);
        _session = Sessions.Open(address ?? throw new InvalidOperationException("The port is not valid."), new TerminalSize(80, 24));
        _device = await SerialPorts.AcceptAsync(cancellationToken);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
    }

    [Test]
    public async Task EachLine_IsSentAfterAWait(CancellationToken cancellationToken)
    {
        var paste = Paste("one\rtwo\rthree");

        await ExpectAsync("one\r", cancellationToken);
        await Time.UntilWaitingAsync(_wait, cancellationToken);
        Time.PassExactly(TimeSpan.FromMilliseconds(49));
        await Assert.That(Device.Written.Count).IsEqualTo(0);
        Time.PassExactly(TimeSpan.FromMilliseconds(1));
        await ExpectAsync("two\r", cancellationToken);
        await PassWaitAsync(cancellationToken);

        // The device does nothing yet with a line that has no end, so nothing waits for it.
        await ExpectAsync("three", cancellationToken);
        await paste;
    }

    [Test]
    public async Task TheWait_StartsWhenTheLineHasLeft(CancellationToken cancellationToken)
    {
        var left = new TaskCompletionSource();
        Device.Take = left.Task.WaitAsync;
        var paste = Paste("one\rtwo\r");
        await ExpectAsync("one\r", cancellationToken);
        Time.PassExactly(TimeSpan.FromMilliseconds(80));
        await Assert.That(Time.IsWaiting(_wait)).IsFalse();

        left.SetResult();
        await PassWaitAsync(cancellationToken);

        await ExpectAsync("two\r", cancellationToken);
        await PassWaitAsync(cancellationToken);
        await paste;
    }

    [Test]
    public async Task WhatIsTypedMeanwhile_IsSentAfterIt(CancellationToken cancellationToken)
    {
        var paste = Paste("one\rtwo\r");
        var typing = Type("abc", cancellationToken);
        var next = Paste("three");
        await ExpectAsync("one\r", cancellationToken);
        await PassWaitAsync(cancellationToken);
        await ExpectAsync("two\r", cancellationToken);
        await Time.UntilWaitingAsync(_wait, cancellationToken);
        await Assert.That(Device.Written.Count).IsEqualTo(0);
        Time.PassExactly(_wait);

        await ExpectAsync("abc", cancellationToken);
        await ExpectAsync("three", cancellationToken);
        await Task.WhenAll(paste, typing, next);
    }

    [Test]
    public async Task Stop_SendsNoMoreOfAnyPaste_AndThenWhatWasTyped(CancellationToken cancellationToken)
    {
        var paste = Paste("one\rtwo\r");
        var typing = Type("abc", cancellationToken);
        var next = Paste("three\r");
        await ExpectAsync("one\r", cancellationToken);
        await Time.UntilWaitingAsync(_wait, cancellationToken);

        await Session.StopPasteAsync();

        await ExpectAsync("abc", cancellationToken);
        await Task.WhenAll(paste, typing, next);
        await Assert.That(Device.Written.Count).IsEqualTo(0);

        // It stopped only what was pasted before.
        var later = Paste("four");
        await ExpectAsync("four", cancellationToken);
        await later;
    }

    [Test]
    public async Task Stop_WhileTheDeviceTakesNothing_DoesNotWaitForIt(CancellationToken cancellationToken)
    {
        Device.Take = stop => Task.Delay(Timeout.Infinite, stop);
        var paste = Paste("one\rtwo\r");
        await ExpectAsync("one\r", cancellationToken);

        await Session.StopPasteAsync();

        await paste;
        await Assert.That(Device.Written.Count).IsEqualTo(0);
    }

    [Test]
    public async Task Stop_InsideTheMarksOfAPaste_StillSendsTheLastMark(CancellationToken cancellationToken)
    {
        var paste = Paste("\e[200~one\rtwo\r");
        var rest = Paste("three\e[201~");
        await ExpectAsync("\e[200~one\r", cancellationToken);
        await Time.UntilWaitingAsync(_wait, cancellationToken);

        await Session.StopPasteAsync();

        await ExpectAsync("\e[201~", cancellationToken);
        await Task.WhenAll(paste, rest);
        await Assert.That(Device.Written.Count).IsEqualTo(0);
    }

    [Test]
    public async Task Stop_InsideTheMarks_WhileTheDeviceTakesNothing_EndsThePasteAtOnce(CancellationToken cancellationToken)
    {
        Device.Take = stop => Task.Delay(Timeout.Infinite, stop);
        var room = new TaskCompletionSource();
        var paste = Paste("\e[200~one\rtwo\r\e[201~");
        await ExpectAsync("\e[200~one\r", cancellationToken);
        Time.PassExactly(TimeSpan.FromMilliseconds(250));
        Device.TakeTyping = room.Task;

        await Session.StopPasteAsync();

        // The last mark waits for the device, as typing does. The user does not look at a paste meanwhile.
        await ExpectAsync("\e[201~", cancellationToken);
        await Assert.That(Progress).IsEquivalentTo([new PasteProgress(0, 2), null]);
        var typing = Type("abc", cancellationToken);
        await Assert.That(Device.Written.Count).IsEqualTo(0);
        room.SetResult();
        await ExpectAsync("abc", cancellationToken);
        await Task.WhenAll(paste, typing);
    }

    [Test]
    public async Task TheWait_CanChangeMeanwhile_AndBeNothing(CancellationToken cancellationToken)
    {
        var paste = Paste("one\rtwo\rthree\rfour\r");
        await ExpectAsync("one\r", cancellationToken);
        await Time.UntilWaitingAsync(_wait, cancellationToken);
        Session.SetPasteWait(TimeSpan.FromSeconds(1));
        Time.PassExactly(_wait);
        await ExpectAsync("two\r", cancellationToken);
        await Time.UntilWaitingAsync(TimeSpan.FromSeconds(1), cancellationToken);

        Session.SetPasteWait(TimeSpan.Zero);
        Time.PassExactly(TimeSpan.FromSeconds(1));

        await ExpectAsync("three\r", cancellationToken);
        await ExpectAsync("four\r", cancellationToken);
        await paste;
    }

    [Test]
    public async Task APortThatGoesHalfway_FailsThePaste_AndEndsItsProgress(CancellationToken cancellationToken)
    {
        Session.SetPasteWait(TimeSpan.FromMilliseconds(300));
        var paste = Paste("one\rtwo\rthree\r");
        await ExpectAsync("one\r", cancellationToken);
        await Time.UntilWaitingAsync(TimeSpan.FromMilliseconds(300), cancellationToken);
        Device.Take = _ => throw new WrongStateException("The port did not take it.");
        Time.PassExactly(TimeSpan.FromMilliseconds(300));

        await Assert.That(() => paste).Throws<WrongStateException>();

        await ExpectAsync("two\r", cancellationToken);
        await Assert.That(Device.Written.Count).IsEqualTo(0);
        await Assert.That(Progress).IsEquivalentTo([new PasteProgress(1, 3), null]);
    }

    [Test]
    public async Task Progress_IsToldForALongPaste_AndEndsWithNull(CancellationToken cancellationToken)
    {
        Session.SetPasteWait(TimeSpan.FromMilliseconds(200));
        var paste = Paste("\e[200~one\rtwo\rthree\r\e[201~");
        foreach (var line in (string[])["\e[200~one\r", "two\r", "three\r"])
        {
            await ExpectAsync(line, cancellationToken);
            await Time.UntilWaitingAsync(TimeSpan.FromMilliseconds(200), cancellationToken);
            Time.PassExactly(TimeSpan.FromMilliseconds(200));
        }

        await ExpectAsync("\e[201~", cancellationToken);
        await paste;

        // At 250 and 500 ms. The marks are not lines.
        await Assert.That(Progress).IsEquivalentTo([new PasteProgress(2, 3), new PasteProgress(3, 3), null]);
    }

    [Test]
    public async Task Progress_IsNotToldForAShortPaste(CancellationToken cancellationToken)
    {
        var paste = Paste("one\rtwo");
        await ExpectAsync("one\r", cancellationToken);
        await PassWaitAsync(cancellationToken);
        await paste;
        Time.PassExactly(TimeSpan.FromSeconds(1));

        await Assert.That(Progress).IsEmpty();
    }

    [Test]
    [Arguments("one\r\ntwo\nthree", "one\r\n|two\n|three")]
    [Arguments("\r\r", "\r|\r")]
    [Arguments("one", "one")]
    public async Task EveryEndOfALine_Counts_AndEveryByteIsKept(string text, string expected, CancellationToken cancellationToken)
    {
        Session.SetPasteWait(TimeSpan.Zero);
        await Paste(text);

        foreach (var line in expected.Split('|'))
        {
            await ExpectAsync(line, cancellationToken);
        }

        await Assert.That(Device.Written.Count).IsEqualTo(0);
    }

    [Test]
    [Arguments(-1)]
    [Arguments(1001)]
    public async Task AWaitOutOfRange_IsRefused(int milliseconds)
    {
        await Assert.That(() => Session.SetPasteWait(TimeSpan.FromMilliseconds(milliseconds))).Throws<ArgumentOutOfRangeException>();
    }

    [Test]
    public async Task AnSshSession_TakesNoPaste(CancellationToken cancellationToken)
    {
        var (ssh, shell) = await ConnectAsync(cancellationToken);
        await using var _ = shell;

        await Assert.That(() => ssh.PasteAsync("one"u8.ToArray())).Throws<WrongStateException>();
    }

    private Task Paste(string text)
    {
        return Session.PasteAsync(Encoding.UTF8.GetBytes(text));
    }

    private Task Type(string text, CancellationToken cancellationToken)
    {
        return Session.WriteAsync(Encoding.UTF8.GetBytes(text), cancellationToken);
    }

    private async Task PassWaitAsync(CancellationToken cancellationToken)
    {
        await Time.UntilWaitingAsync(_wait, cancellationToken);
        Time.PassExactly(_wait);
    }

    private async Task ExpectAsync(string text, CancellationToken cancellationToken)
    {
        await Assert.That(await Device.Written.ReadAsync(cancellationToken)).IsEqualTo(text);
    }
}
