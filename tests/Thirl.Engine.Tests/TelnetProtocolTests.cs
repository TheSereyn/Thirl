using System.Buffers;
using System.Diagnostics.CodeAnalysis;
using System.Net.Sockets;
using System.Text;
using Thirl.Sessions;
using Thirl.Telnet;

namespace Thirl.Engine.Tests;

/// <summary>The bytes of Telnet, without a network. The numbers are those of RFC 854, 856, 857, 858, 1073 and 1091.</summary>
public sealed class TelnetProtocolTests
{
    [Test]
    [Arguments("FF FB 01", "FF FD 01", DisplayName = "The host echoes")]
    [Arguments("FF FB 03", "FF FD 03", DisplayName = "The host suppresses go-ahead")]
    [Arguments("FF FD 03", "FF FB 03", DisplayName = "Thirl suppresses go-ahead")]
    [Arguments("FF FB 00", "FF FD 00", DisplayName = "The host sends binary")]
    [Arguments("FF FD 00", "FF FB 00", DisplayName = "Thirl sends binary")]
    [Arguments("FF FD 18", "FF FB 18", DisplayName = "Terminal type")]
    [Arguments("FF FD 1F", "FF FB 1F", DisplayName = "Window size")]
    [Arguments("FF FD 01", "FF FC 01", DisplayName = "Thirl does not echo to the host")]
    [Arguments("FF FD 27", "FF FC 27", DisplayName = "No environment")]
    [Arguments("FF FD 24", "FF FC 24", DisplayName = "No old environment")]
    [Arguments("FF FD 20", "FF FC 20", DisplayName = "No speed")]
    [Arguments("FF FD 22", "FF FC 22", DisplayName = "No line mode")]
    [Arguments("FF FD 25", "FF FC 25", DisplayName = "No sign-in with the user's name")]
    [Arguments("FF FB 18", "FF FE 18", DisplayName = "The host has no terminal type to tell")]
    [Arguments("FF FB C8", "FF FE C8", DisplayName = "An unknown option")]
    public async Task Request_IsAnsweredOnce(string request, string answer)
    {
        var reader = new TelnetReader();

        await Assert.That(Read(reader, request).Replies).IsEqualTo(answer);
        await Assert.That(Read(reader, request).Replies).IsEqualTo("");
    }

    [Test]
    public async Task Request_AfterItWasTakenBack_IsAnsweredAgain()
    {
        var reader = new TelnetReader();

        await Assert.That(Read(reader, "FF FE 01 FF FC 01").Replies).IsEqualTo("");
        await Assert.That(Read(reader, "FF FB 01 FF FC 01 FF FB 01").Replies).IsEqualTo("FF FD 01 FF FE 01 FF FD 01");
        await Assert.That(Read(reader, "FF FD 27 FF FE 27 FF FD 27").Replies).IsEqualTo("FF FC 27 FF FC 27");
    }

    [Test]
    public async Task Size_IsOwed_WheneverTheHostBeginsToWantIt()
    {
        var reader = new TelnetReader();

        Read(reader, "FF FD 1F");
        await Assert.That(reader.TakeOwedSize()).IsTrue();
        Read(reader, "FF FD 1F");
        await Assert.That(reader.TakeOwedSize()).IsFalse();
        Read(reader, "FF FE 1F FF FD 1F");
        await Assert.That(reader.TakeOwedSize()).IsTrue();
        Read(reader, "FF FE 1F FF FD 1F FF FE 1F");
        await Assert.That(reader.TakeOwedSize()).IsFalse();
    }

    [Test]
    public async Task TerminalType_IsToldOnlyAfterTheAgreement()
    {
        var reader = new TelnetReader();

        await Assert.That(Read(reader, "FF FA 18 01 FF F0").Replies).IsEqualTo("");
        Read(reader, "FF FD 18");
        await Assert.That(Read(reader, "FF FA 18 01 FF F0").Replies)
            .IsEqualTo($"FF FA 18 00 {Hex("xterm-256color"u8)} FF F0");
    }

    [Test]
    [Arguments("61 FF FF 62", "61 FF 62", DisplayName = "A doubled byte")]
    [Arguments("61 0D 00 62", "61 0D 62", DisplayName = "A lone carriage return")]
    [Arguments("61 0D 0A 62", "61 0D 0A 62", DisplayName = "The end of a line")]
    [Arguments("0D 0D 00 0A", "0D 0D 0A", DisplayName = "Two carriage returns")]
    [Arguments("61 00 62", "61 00 62", DisplayName = "Another zero")]
    [Arguments("61 FF F1 62 FF F9 63", "61 62 63", DisplayName = "Commands without an answer")]
    [Arguments("0D FF F1 00 61", "0D 00 61", DisplayName = "A command after a carriage return")]
    [Arguments("61 FF FA C8 01 FF FF 02 FF F0 62", "61 62", DisplayName = "The value of an unknown option")]
    [Arguments("61 FF FA 18 01 FF FB 01 62", "61 62", DisplayName = "A value without an end")]
    [Arguments("FF FB 00 61 0D 00 62", "61 0D 00 62", DisplayName = "A carriage return in binary")]
    public async Task Output_IsTheSame_HoweverItIsSplit(string received, string output)
    {
        var bytes = Convert.FromHexString(received.Replace(" ", "", StringComparison.Ordinal));
        for (var size = 1; size <= bytes.Length; size++)
        {
            var reader = new TelnetReader();
            var written = new ArrayBufferWriter<byte>();
            foreach (var packet in bytes.Chunk(size))
            {
                reader.Read(packet, written);
            }

            await Assert.That(Hex(written.WrittenSpan)).IsEqualTo(output);
        }
    }

    [Test]
    public async Task EndlessValue_IsNotKept()
    {
        var reader = new TelnetReader();
        Read(reader, "FF FD 18 FF FA 18 01");
        var endless = new byte[1024 * 1024];
        var before = GC.GetAllocatedBytesForCurrentThread();
        var output = new ArrayBufferWriter<byte>();
        for (var round = 0; round < 64; round++)
        {
            reader.Read(endless, output);
        }

        var allocated = GC.GetAllocatedBytesForCurrentThread() - before;
        await Assert.That(allocated).IsLessThan(64 * 1024);
        await Assert.That(output.WrittenCount).IsEqualTo(0);

        // It is not the question for the terminal's type, although it starts like that. And then all goes on.
        var (replies, text) = Read(reader, "FF F0 61");
        await Assert.That(replies).IsEqualTo("");
        await Assert.That(text).IsEqualTo("61");
    }

    [Test]
    [SuppressMessage("Security", "CA5394", Justification = "The bytes have to be the same in every run.")]
    public async Task RandomBytes_NeverFail()
    {
        var random = new Random(46);
        var bytes = new byte[4096];
        for (var round = 0; round < 2000; round++)
        {
            var reader = new TelnetReader();
            random.NextBytes(bytes);

            // Commands are rare by chance.
            for (var index = 0; index < bytes.Length; index += random.Next(1, 8))
            {
                bytes[index] = 0xFF;
            }

            var output = new ArrayBufferWriter<byte>();
            var replies = reader.Read(bytes, output);

            await Assert.That(output.WrittenCount).IsLessThanOrEqualTo(bytes.Length);
            await Assert.That(replies.Length).IsLessThanOrEqualTo(4 * bytes.Length);
        }
    }

    [Test]
    [Arguments(false, true, "61 0D 00 62 FF FF 0D 00 0A", DisplayName = "To a host that echoes")]
    [Arguments(false, false, "61 0D 0A 62 FF FF 0D 0A 0A", DisplayName = "To a host that does not")]
    [Arguments(true, true, "61 0D 62 FF FF 0D 0A", DisplayName = "In binary")]
    public async Task Input_SendsEnterAsTelnetDoes(bool isBinary, bool hostEchoes, string sent)
    {
        await Assert.That(Hex(TelnetWriter.Input([0x61, 0x0D, 0x62, 0xFF, 0x0D, 0x0A], isBinary, hostEchoes).Span)).IsEqualTo(sent);
    }

    [Test]
    [Arguments(80, 24, "FF FA 1F 00 50 00 18 FF F0")]
    [Arguments(255, 13, "FF FA 1F 00 FF FF 00 0D FF F0")]
    [Arguments(10_000, 1, "FF FA 1F 27 10 00 01 FF F0")]
    public async Task Size_DoublesTheByteOfACommand(int columns, int rows, string sent)
    {
        await Assert.That(Hex(TelnetWriter.Size(new TerminalSize(columns, rows)).Span)).IsEqualTo(sent);
    }

    [Test]
    [Arguments("ls\r", "ls\r\n", DisplayName = "Enter")]
    [Arguments("lx\u007fs", "lx\b \bs", DisplayName = "Backspace")]
    [Arguments("\u007f\u007fa\r\u007f", "a\r\n", DisplayName = "Backspace before the first character")]
    [Arguments("é\u007f\u007f", "é\b \b", DisplayName = "Backspace after a character of two bytes")]
    [Arguments("\u001b[A\u0003", "^[[A^C", DisplayName = "Keys that are no text")]
    [Arguments("a\tb", "a^Ib", DisplayName = "Tab, which Backspace has to take back")]
    [Arguments("\t\u007f", "^I\b \b\b \b", DisplayName = "Backspace after a key that is no text")]
    [Arguments("漢\u007f", "漢\b \b\b \b", DisplayName = "Backspace after a wide character")]
    [Arguments("😀\u007f", "😀\b \b\b \b", DisplayName = "Backspace after an emoji")]
    public async Task LocalEcho_ShowsWhatTheUserTypes(string typed, string shown)
    {
        await Assert.That(Encoding.UTF8.GetString(new LocalEcho().Show(Encoding.UTF8.GetBytes(typed)).Span)).IsEqualTo(shown);
    }

    [Test]
    [Arguments(0, 1u, 45_000u, true, DisplayName = "What was sent is unanswered for too long")]
    [Arguments(0, 1u, 44_999u, false, DisplayName = "What was sent is unanswered for a while")]
    [Arguments(2, 0u, 45_000u, true, DisplayName = "A question is unanswered for too long")]
    [Arguments(0, 0u, 900_000u, false, DisplayName = "Nothing was sent")]
    public async Task Silence_CountsOnlyWhenTheHostOwesAnAnswer(int probes, uint unanswered, uint lastAnswer, bool isSilent)
    {
        var info = new byte[60];
        info[3] = (byte)probes;
        BitConverter.TryWriteBytes(info.AsSpan(24), unanswered);
        BitConverter.TryWriteBytes(info.AsSpan(56), lastAnswer);

        await Assert.That(KeepAlive.IsSilent(info, TimeSpan.FromSeconds(45))).IsEqualTo(isSilent);
    }

    [Test]
    public async Task KeepAlive_AsksAfter15Seconds_AndGivesUpAfter30()
    {
        using var socket = new Socket(SocketType.Stream, ProtocolType.Tcp);

        KeepAlive.Start(socket, TimeSpan.FromSeconds(15));

        // These options always have a value.
        var quiet = (int)socket.GetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveTime)!;
        var interval = (int)socket.GetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveInterval)!;
        var questions = (int)socket.GetSocketOption(SocketOptionLevel.Tcp, SocketOptionName.TcpKeepAliveRetryCount)!;
        await Assert.That((int)socket.GetSocketOption(SocketOptionLevel.Socket, SocketOptionName.KeepAlive)!).IsNotEqualTo(0);
        await Assert.That(quiet).IsEqualTo(15);
        await Assert.That(quiet + (interval * questions)).IsEqualTo(30);
    }

    private static (string Replies, string Text) Read(TelnetReader reader, string received)
    {
        var output = new ArrayBufferWriter<byte>();
        var replies = reader.Read(Convert.FromHexString(received.Replace(" ", "", StringComparison.Ordinal)), output);
        return (Hex(replies.Span), Hex(output.WrittenSpan));
    }

    private static string Hex(ReadOnlySpan<byte> bytes)
    {
        return Convert.ToHexString(bytes).Chunk(2).Aggregate("", (all, pair) => $"{all} {new string(pair)}").TrimStart();
    }
}
