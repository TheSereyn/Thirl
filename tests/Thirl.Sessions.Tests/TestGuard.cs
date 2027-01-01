using System.Security.Cryptography;

namespace Thirl.Sessions.Tests;

/// <summary>A computer that protects keys, or does not, and counts those that it holds.</summary>
internal sealed class TestGuard : IKeyGuard
{
    private int _held;

    public bool CanProtect { get; set; } = true;

    /// <summary>Whether it gives a key back.</summary>
    public bool CanRead { get; set; } = true;

    public int Held => Volatile.Read(ref _held);

    public IGuardedKey? TryCreate()
    {
        return TryProtect(RandomNumberGenerator.GetBytes(32));
    }

    public IGuardedKey? TryProtect(ReadOnlySpan<byte> key)
    {
        return CanProtect ? new TestKey(this, key) : null;
    }

    private sealed class TestKey : IGuardedKey
    {
        private readonly TestGuard _guard;
        private readonly byte[] _key;
        private int _isDisposed;

        public TestKey(TestGuard guard, ReadOnlySpan<byte> key)
        {
            _key = key.ToArray();
            _guard = guard;
            Interlocked.Increment(ref guard._held);
        }

        public AesGcm CreateCipher()
        {
            ObjectDisposedException.ThrowIf(_isDisposed != 0, this);
            return _guard.CanRead ? new AesGcm(_key, AesGcm.TagByteSizes.MaxSize) : throw new CryptographicException("The key is gone.");
        }

        public void Dispose()
        {
            if (Interlocked.Exchange(ref _isDisposed, 1) == 0)
            {
                Interlocked.Decrement(ref _guard._held);
            }
        }
    }
}
