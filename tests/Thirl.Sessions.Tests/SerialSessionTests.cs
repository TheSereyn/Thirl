namespace Thirl.Sessions.Tests;

/// <summary>What is different for a session on a serial port.</summary>
public sealed class SerialSessionTests : SessionScenario
{
    [Test]
    [Arguments(EndReason.DeviceRemoved)]
    [Arguments(EndReason.ConnectionLost)]
    public async Task End_IsNeverTriedAgain(EndReason reason, CancellationToken cancellationToken)
    {
        Open();
        await using var shell = await SerialPorts.AcceptAsync(cancellationToken);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await NextAsync<SessionStatus.Connected>(cancellationToken);

        shell.End(reason);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(reason);
    }

    [Test]
    public async Task NoPermission_SaysWhichGroupHasIt(CancellationToken cancellationToken)
    {
        var group = new PortGroup("dialout", IsOnlyInSystemFile: true, HasUser: false);
        Open();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        await SerialPorts.FailAsync(new TransportException { Reason = EndReason.NoPermission, PortGroup = group }, cancellationToken);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).PortGroup).IsEqualTo(group);
    }

    [Test]
    public async Task ControlLines_AreSwitched_UnlessFlowControlUsesThem(CancellationToken cancellationToken)
    {
        var session = Open();
        await using var shell = await SerialPorts.AcceptAsync(cancellationToken, new ControlLines(Dtr: true, Rts: null));
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await Assert.That((await NextAsync<SessionStatus.Connected>(cancellationToken)).ControlLines).IsEqualTo(new ControlLines(Dtr: true, Rts: null));

        await session.SetControlLineAsync(ControlLine.Dtr, isOn: false, cancellationToken);
        await Assert.That(() => session.SetControlLineAsync(ControlLine.Rts, isOn: false, cancellationToken)).Throws<WrongStateException>();

        await Assert.That(shell.Switched).IsEquivalentTo([(ControlLine.Dtr, false)]);
    }

    [Test]
    public async Task ControlLines_OfAnSshSession_CannotBeSwitched(CancellationToken cancellationToken)
    {
        var (session, shell) = await ConnectAsync(cancellationToken);
        await using var _ = shell;

        await Assert.That(() => session.SetControlLineAsync(ControlLine.Dtr, isOn: false, cancellationToken)).Throws<WrongStateException>();
    }

    private Session Open()
    {
        SerialAddress.Parse("COM3", new LineSettings(9600, 8, Parity.None, 1, FlowControl.None, dtr: true, rts: true, TimeSpan.FromMilliseconds(50)), out var address);
        return Sessions.Open(address ?? throw new InvalidOperationException("The port is not valid."), new TerminalSize(80, 24));
    }
}
