namespace Thirl.Sessions.Tests;

public sealed class TelnetAddressTests
{
    [Test]
    [Arguments("console-01", "console-01", 23)]
    [Arguments(" Console-01:2001 ", "console-01", 2001)]
    [Arguments("192.0.2.7", "192.0.2.7", 23)]
    [Arguments("2001:db8::7", "2001:db8::7", 23)]
    [Arguments("[2001:db8::7]:2001", "2001:db8::7", 2001)]
    public async Task Parse_TakesAHostAndAPort(string text, string host, int port)
    {
        var problem = TelnetAddress.Parse(text, out var address);

        await Assert.That(problem).IsNull();
        await Assert.That(address?.Host).IsEqualTo(host);
        await Assert.That(address?.Port).IsEqualTo(port);
    }
}
