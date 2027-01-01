using System.Buffers;
using System.Buffers.Text;
using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using Thirl.Sessions;

namespace Thirl.Vault;

/// <summary>A password in the vault.</summary>
/// <param name="Id">What the list of hosts knows it by.</param>
/// <param name="Name">What the user knows it by.</param>
/// <param name="Password">The password itself.</param>
/// <param name="Hosts">Where it may be sent.</param>
/// <param name="WasRefused">A host refused it, and the user has not said since that it is right.</param>
internal sealed record VaultEntry(string Id, string Name, Secret Password, IReadOnlyList<HostPlace> Hosts, bool WasRefused = false);

/// <summary>All that the vault holds, decrypted. Overwritten when it is disposed.</summary>
internal sealed class VaultContents : IDisposable
{
    public const int LongestName = 600;
    public const int LongestPassword = 16 * 1024;

    private const int LongestId = 100;

    /// <summary>The contents grow in steps of this, so that their size does not tell how long a password is.</summary>
    private const int Step = 4096;

    /// <summary>The writer asks for this much room at least, whatever it has to write.</summary>
    private const int RoomToWrite = 4096;

    /// <summary>What JSON needs for one entry or one host besides its values.</summary>
    private const int RoomForNames = 128;

    /// <summary>The most bytes that JSON makes of one character.</summary>
    private const int LongestEscape = 6;

    private readonly List<VaultEntry> _entries = [];

    public IReadOnlyList<VaultEntry> Entries => _entries;

    public VaultEntry? Find(string id)
    {
        return _entries.Find(entry => entry.Id == id);
    }

    /// <summary>Adds a password under a name that no other one has, and returns its id. It is disposed with the contents.</summary>
    public string Add(string name, Secret password, HostPlace host)
    {
        var entry = new VaultEntry(Guid.NewGuid().ToString("N"), FreeName(name), password, [host]);
        _entries.Add(entry);
        return entry.Id;
    }

    /// <param name="name">The name.</param>
    /// <param name="exceptId">A password that may have it.</param>
    public bool HasName(string name, string? exceptId = null)
    {
        return _entries.Exists(entry => entry.Id != exceptId && IsSameName(entry.Name, name));
    }

    /// <summary>Whether a password can have this name.</summary>
    public static bool IsName(string name)
    {
        return name.Length <= LongestName && !string.IsNullOrWhiteSpace(name) && !name.Any(char.IsControl);
    }

    /// <summary>Puts a changed entry in the place of the one with its id.</summary>
    public void Replace(VaultEntry changed)
    {
        _entries[_entries.FindIndex(entry => entry.Id == changed.Id)] = changed;
    }

    /// <summary>Gives an entry another password, which is disposed with the contents. No host has refused that one yet.</summary>
    /// <returns>Whether there is such an entry.</returns>
    public bool ChangePassword(string id, Secret password)
    {
        if (Find(id) is not { } entry)
        {
            password.Dispose();
            return false;
        }

        Replace(entry with { Password = password, WasRefused = false });
        entry.Password.Dispose();
        return true;
    }

    public void Remove(string id)
    {
        if (Find(id) is { } entry)
        {
            _entries.Remove(entry);
            entry.Password.Dispose();
        }
    }

    public void Dispose()
    {
        _entries.ForEach(entry => entry.Password.Dispose());
        _entries.Clear();
    }

    /// <exception cref="FormatException">It is not as docs/vault-format.md says.</exception>
    public static VaultContents Parse(ReadOnlySpan<byte> json)
    {
        var contents = new VaultContents();
        try
        {
            contents.Read(json);
            return contents;
        }
        catch (Exception error) when (error is JsonException or InvalidOperationException or FormatException)
        {
            contents.Dispose();
            throw new FormatException("The contents are not valid.", error);
        }
    }

    /// <summary>The JSON, with spaces up to a whole number of steps. The caller disposes it.</summary>
    public Secret Write()
    {
        // From the start as large as it can get, because a buffer that grows leaves copies behind.
        var room = RoomToWrite + RoomForNames + _entries.Sum(entry =>
            RoomForNames
            + (LongestEscape * (entry.Id.Length + entry.Name.Length))
            + Base64.GetMaxEncodedToUtf8Length(entry.Password.Bytes.Length)
            + entry.Hosts.Sum(host => RoomForNames + (LongestEscape * host.Host.Length)));
        var written = 0;
        using var json = Secret.Create(room, memory =>
        {
            var buffer = new FixedBuffer(memory);
            using (var writer = new Utf8JsonWriter(buffer))
            {
                Write(writer);
            }

            written = buffer.Written;
        });
        return Secret.Create((written + Step - 1) / Step * Step, memory =>
        {
            memory.Span.Fill((byte)' ');
            json.Bytes.Span[..written].CopyTo(memory.Span);
        });
    }

    private void Write(Utf8JsonWriter writer)
    {
        writer.WriteStartObject();
        writer.WriteStartArray("passwords");
        foreach (var entry in _entries)
        {
            writer.WriteStartObject();
            writer.WriteString("id", entry.Id);
            writer.WriteString("name", entry.Name);
            writer.WriteBase64String("password", entry.Password.Bytes.Span);
            writer.WriteStartArray("hosts");
            foreach (var host in entry.Hosts)
            {
                writer.WriteStringValue(host.ToString());
            }

            writer.WriteEndArray();
            if (entry.WasRefused)
            {
                writer.WriteBoolean("refused", true);
            }

            writer.WriteEndObject();
        }

        writer.WriteEndArray();
        writer.WriteEndObject();
    }

    private void Read(ReadOnlySpan<byte> json)
    {
        var reader = new Utf8JsonReader(json);
        Expect(ref reader, JsonTokenType.StartObject);
        Expect(ref reader, JsonTokenType.PropertyName);
        Check(reader.ValueTextEquals("passwords"));
        Expect(ref reader, JsonTokenType.StartArray);
        while (reader.Read() && reader.TokenType != JsonTokenType.EndArray)
        {
            Check(reader.TokenType == JsonTokenType.StartObject);
            ReadEntry(ref reader);
        }

        Expect(ref reader, JsonTokenType.EndObject);
        Check(!reader.Read());
    }

    [SuppressMessage("Reliability", "CA2000", Justification = "The entry has the password, and is disposed with the contents.")]
    private void ReadEntry(ref Utf8JsonReader reader)
    {
        string? id = null;
        string? name = null;
        Secret? password = null;
        IReadOnlyList<HostPlace>? hosts = null;
        var wasRefused = false;
        try
        {
            while (reader.Read() && reader.TokenType == JsonTokenType.PropertyName)
            {
                if (id is null && reader.ValueTextEquals("id"))
                {
                    id = ReadText(ref reader, LongestId);
                }
                else if (name is null && reader.ValueTextEquals("name"))
                {
                    name = ReadText(ref reader, LongestName);
                }
                else if (password is null && reader.ValueTextEquals("password"))
                {
                    password = ReadPassword(ref reader);
                }
                else if (hosts is null && reader.ValueTextEquals("hosts"))
                {
                    hosts = ReadHosts(ref reader);
                }
                else
                {
                    Check(!wasRefused && reader.ValueTextEquals("refused"));
                    Expect(ref reader, JsonTokenType.True);
                    wasRefused = true;
                }
            }

            if (id is null || name is null || password is null || hosts is null)
            {
                throw new FormatException("A value is missing.");
            }

            Check(_entries.TrueForAll(entry => entry.Id != id && !IsSameName(entry.Name, name)));
            _entries.Add(new VaultEntry(id, name, password, hosts, wasRefused));
        }
        catch
        {
            password?.Dispose();
            throw;
        }
    }

    private static string ReadText(ref Utf8JsonReader reader, int longest)
    {
        Expect(ref reader, JsonTokenType.String);
        var text = reader.GetString()!; // The token is a string.
        Check(text.Length <= longest && !string.IsNullOrWhiteSpace(text) && !text.Any(char.IsControl));
        return text;
    }

    private static Secret ReadPassword(ref Utf8JsonReader reader)
    {
        Expect(ref reader, JsonTokenType.String);
        Check(!reader.ValueIsEscaped);
        var encoded = reader.ValueSpan;
        var padding = encoded.EndsWith("=="u8) ? 2 : encoded.EndsWith("="u8) ? 1 : 0;
        var length = (encoded.Length / 4 * 3) - padding;
        Check(encoded.Length % 4 == 0 && length is >= 1 and <= LongestPassword);
        return Secret.Create(length, encoded, (password, text) => Check(Base64.DecodeFromUtf8(text, password, out _, out var written) == OperationStatus.Done && written == password.Length));
    }

    private static List<HostPlace> ReadHosts(ref Utf8JsonReader reader)
    {
        List<HostPlace> hosts = [];
        Expect(ref reader, JsonTokenType.StartArray);
        while (reader.Read() && reader.TokenType != JsonTokenType.EndArray)
        {
            Check(reader.TokenType == JsonTokenType.String);
            var text = reader.GetString()!; // The token is a string.
            var host = HostPlace.Of(text);
            // Only in the one way to write it, so that two that look different are different.
            if (host is null || host.ToString() != text || hosts.Contains(host))
            {
                throw new FormatException("A host cannot be right.");
            }

            hosts.Add(host);
        }

        return hosts;
    }

    private static void Expect(ref Utf8JsonReader reader, JsonTokenType type)
    {
        Check(reader.Read() && reader.TokenType == type);
    }

    private static void Check(bool isRight)
    {
        if (!isRight)
        {
            throw new FormatException("A value cannot be right.");
        }
    }

    private static bool IsSameName(string one, string other)
    {
        return one.Equals(other, StringComparison.OrdinalIgnoreCase);
    }

    private string FreeName(string wanted)
    {
        return Enumerable.Range(2, int.MaxValue - 2)
            .Select(number => $"{wanted} ({number})")
            .Prepend(wanted)
            .First(name => !HasName(name));
    }

    /// <summary>Writes into memory that does not grow.</summary>
    private sealed class FixedBuffer(Memory<byte> memory) : IBufferWriter<byte>
    {
        public int Written { get; private set; }

        public void Advance(int count)
        {
            Written += count;
        }

        public Memory<byte> GetMemory(int sizeHint = 0)
        {
            return memory[Written..];
        }

        public Span<byte> GetSpan(int sizeHint = 0)
        {
            return GetMemory(sizeHint).Span;
        }
    }
}
