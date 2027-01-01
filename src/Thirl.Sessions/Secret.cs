using System.Buffers;
using System.Security.Cryptography;
using System.Text;

namespace Thirl.Sessions;

/// <summary>A secret that can be read, for as short as possible. Its one copy does not move in memory, and is overwritten at the end.</summary>
public sealed class Secret : IDisposable
{
    private readonly byte[] _bytes;

    private Secret(int length)
    {
        _bytes = GC.AllocateArray<byte>(length, pinned: true);
    }

    /// <summary>The bytes themselves, in UTF-8, and no copy. Zeros once this is disposed.</summary>
    public ReadOnlyMemory<byte> Bytes => _bytes;

    public static Secret Of(string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        var secret = new Secret(Encoding.UTF8.GetByteCount(text));
        Encoding.UTF8.GetBytes(text, secret._bytes);
        return secret;
    }

    /// <summary>Lets something write the secret, and overwrites what it wrote when it fails.</summary>
    /// <param name="length">How many bytes it has.</param>
    /// <param name="state">What it is written from.</param>
    /// <param name="write">Writes it.</param>
    public static Secret Create<TState>(int length, TState state, SpanAction<byte, TState> write)
        where TState : allows ref struct
    {
        ArgumentNullException.ThrowIfNull(write);
        var secret = new Secret(length);
        try
        {
            write(secret._bytes, state);
            return secret;
        }
        catch
        {
            secret.Dispose();
            throw;
        }
    }

    /// <summary>Lets something write the secret, and overwrites what it wrote when it fails.</summary>
    public static Secret Create(int length, Action<Memory<byte>> write)
    {
        ArgumentNullException.ThrowIfNull(write);
        var secret = new Secret(length);
        try
        {
            write(secret._bytes);
            return secret;
        }
        catch
        {
            secret.Dispose();
            throw;
        }
    }

    /// <summary>Another copy, for something that outlives this one.</summary>
    public Secret Copy()
    {
        return Create(_bytes.Length, _bytes.CopyTo);
    }

    public void Dispose()
    {
        CryptographicOperations.ZeroMemory(_bytes);
    }
}
