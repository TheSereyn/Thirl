using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using Thirl.Sessions;

namespace Thirl.Engine;

/// <summary>Protects keys with what the operating system has for that. It never makes do with less.</summary>
internal sealed class KeyGuard : IKeyGuard
{
    private const int KeySize = 32;

    public IGuardedKey? TryCreate()
    {
        var key = GC.AllocateArray<byte>(KeySize, pinned: true);
        try
        {
            RandomNumberGenerator.Fill(key);
            return TryProtect(key);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(key);
        }
    }

    public IGuardedKey? TryProtect(ReadOnlySpan<byte> key)
    {
        ArgumentOutOfRangeException.ThrowIfNotEqual(key.Length, KeySize);
        try
        {
            return OperatingSystem.IsWindows() ? new WindowsKey(key)
                : OperatingSystem.IsLinux() ? new LinuxKey(key)
                : null;
        }
        catch (Exception error) when (error is Win32Exception or DllNotFoundException or EntryPointNotFoundException)
        {
            Console.Error.WriteLine($"This computer cannot protect a key in memory: {error.Message}");
            return null;
        }
    }

    /// <summary>A key at a fixed place outside the memory that .NET manages.</summary>
    private abstract class GuardedKey : IGuardedKey
    {
        private readonly Lock _lock = new();
        private nint _address;

        ~GuardedKey()
        {
            Release();
        }

        public AesGcm CreateCipher()
        {
            lock (_lock)
            {
                if (_address == 0)
                {
                    throw new CryptographicException("The key is gone.");
                }

                Open(_address);
                var key = GC.AllocateArray<byte>(KeySize, pinned: true);
                try
                {
                    Marshal.Copy(_address, key, 0, KeySize);
                    return new AesGcm(key, AesGcm.TagByteSizes.MaxSize);
                }
                finally
                {
                    CryptographicOperations.ZeroMemory(key);
                    if (!TryClose(_address))
                    {
                        // Rather no password than one whose key can be read.
                        Release();
                    }
                }
            }
        }

        public void Dispose()
        {
            Release();
            GC.SuppressFinalize(this);
        }

        /// <summary>Puts the key there.</summary>
        /// <exception cref="Win32Exception">The system refuses to protect it.</exception>
        protected void Start(nint address, ReadOnlySpan<byte> key)
        {
            _address = address;
            var copy = GC.AllocateArray<byte>(KeySize, pinned: true);
            try
            {
                key.CopyTo(copy);
                Marshal.Copy(copy, 0, address, KeySize);
            }
            finally
            {
                CryptographicOperations.ZeroMemory(copy);
            }

            if (!TryClose(address))
            {
                var error = new Win32Exception();
                Dispose();
                throw error;
            }
        }

        /// <summary>Makes the key readable for a moment.</summary>
        /// <exception cref="CryptographicException">The system does not give it back.</exception>
        protected abstract void Open(nint address);

        /// <summary>Ends that moment. False when the system refuses.</summary>
        protected abstract bool TryClose(nint address);

        protected abstract void Free(nint address);

        private void Release()
        {
            lock (_lock)
            {
                if (_address != 0)
                {
                    Marshal.Copy(new byte[KeySize], 0, _address, KeySize);
                    Free(_address);
                    _address = 0;
                }
            }
        }
    }

    /// <summary>In memory that is never swapped to disk, and that the kernel maps for this process alone.</summary>
    [SupportedOSPlatform("linux")]
    private sealed class LinuxKey : GuardedKey
    {
        /// <summary>The number of the system call memfd_secret, on x64 and on ARM64.</summary>
        private const int MemfdSecret = 447;

        /// <summary>Not for programs that the engine would start.</summary>
        private const uint CloseOnExec = 0x80000;

        private const int ReadWrite = 1 | 2;
        private const int Shared = 1;
        private const nint Failed = -1;

        private static readonly nuint _size = (nuint)Environment.SystemPageSize;

        public LinuxKey(ReadOnlySpan<byte> key)
        {
            var file = (int)syscall(MemfdSecret, CloseOnExec);
            if (file < 0)
            {
                throw new Win32Exception();
            }

            nint address;
            try
            {
                if (ftruncate(file, (nint)_size) != 0)
                {
                    throw new Win32Exception();
                }

                address = mmap(0, _size, ReadWrite, Shared, file, 0);
                if (address == Failed)
                {
                    throw new Win32Exception();
                }
            }
            finally
            {
                // The memory stays until it is unmapped.
                _ = close(file);
            }

            Start(address, key);
        }

        protected override void Open(nint address)
        {
            // Nobody else can read it, so there is nothing to open or close.
        }

        protected override bool TryClose(nint address)
        {
            return true;
        }

        protected override void Free(nint address)
        {
            _ = munmap(address, _size);
        }

        [DllImport("libc", SetLastError = true)]
        [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
        private static extern nint syscall(nint number, nuint flags);

        [DllImport("libc", SetLastError = true)]
        [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
        private static extern int ftruncate(int file, nint length);

        [DllImport("libc", SetLastError = true)]
        [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
        private static extern nint mmap(nint address, nuint length, int protection, int flags, int file, nint offset);

        [DllImport("libc", SetLastError = true)]
        [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
        private static extern int munmap(nint address, nuint length);

        [DllImport("libc", SetLastError = true)]
        [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
        private static extern int close(int file);
    }

    /// <summary>Encrypted by Windows, for this process alone. It can be read for the moment that a cipher takes it.</summary>
    [SupportedOSPlatform("windows")]
    private sealed class WindowsKey : GuardedKey
    {
        private const uint SameProcess = 0;

        public WindowsKey(ReadOnlySpan<byte> key)
        {
            Start(Marshal.AllocHGlobal(KeySize), key);
        }

        protected override void Open(nint address)
        {
            if (!CryptUnprotectMemory(address, KeySize, SameProcess))
            {
                throw new CryptographicException(Marshal.GetLastPInvokeError());
            }
        }

        protected override bool TryClose(nint address)
        {
            return CryptProtectMemory(address, KeySize, SameProcess);
        }

        protected override void Free(nint address)
        {
            Marshal.FreeHGlobal(address);
        }

        [DllImport("crypt32", SetLastError = true)]
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptProtectMemory(nint address, uint length, uint flags);

        [DllImport("crypt32", SetLastError = true)]
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptUnprotectMemory(nint address, uint length, uint flags);
    }
}
