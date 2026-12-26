# Packages that can encrypt the vault on .NET 11

Research for [#67](https://github.com/TheSereyn/Thirl/issues/67), 26 December 2026. This is advice. No dependency is approved yet.

## Recommendation

1. **AES-256-GCM: use .NET's `AesGcm`.** The engine already uses it, and it adds no package.
2. **Argon2id: use BouncyCastle.Cryptography 2.7.0, not NSec.** The engine already ships it, because SSH.NET needs it. It is pure C#, so it adds no native library and needs no Visual C++ runtime on Windows. It can set all three costs, including the 4 lanes that RFC 9106 recommends, which NSec cannot.
3. **Settings to start from:** 256 MiB, 3 passes, 4 lanes, a 16-byte random salt and a 32-byte key. Never go below 64 MiB, 3 passes, 4 lanes, which is RFC 9106's second recommended option. The vault format ticket makes the final choice.

This differs from the design review, which chose NSec. NSec is sound, and it is faster and frees its memory at once. Choose it if unlock time matters more than an extra native library and a Windows prerequisite.

**Owner's approval:** still needed. Calling BouncyCastle directly means adding it to `Directory.Packages.props` and to a project. No new package would ship, but it becomes a dependency that Thirl chooses.

## Does .NET 11 have Argon2id?

No.

- The .NET 11 cryptography additions are X25519, AES Key Wrap, HPKE and others. Argon2 is not among them ([What's new in .NET 11 libraries](https://learn.microsoft.com/dotnet/core/whats-new/dotnet-11/libraries#cryptography)).
- A search of the .NET 11.0.1 reference assemblies in the dev container finds no "Argon2".
- The request for it is still open, with the milestone "Future" ([dotnet/runtime#19933](https://github.com/dotnet/runtime/issues/19933)).

OpenSSL has had Argon2 since 3.2 ([EVP_KDF-ARGON2](https://docs.openssl.org/3.5/man7/EVP_KDF-ARGON2/)), but .NET does not expose it, and .NET on Windows uses Windows' own cryptography.

## NSec

| Question | Finding |
|---|---|
| Version | 26.4.0, published 30 April 2026 ([NuGet](https://www.nuget.org/packages/NSec.Cryptography/26.4.0)) |
| Licence | MIT ([nuspec](https://api.nuget.org/v3-flatcontainer/nsec.cryptography/26.4.0/nsec.cryptography.nuspec)) |
| .NET 11 | It targets net9.0 and is "intended to run on all supported versions of .NET", but its list of tested versions stops at .NET 10 ([install page](https://github.com/ektrah/nsec/blob/26.4.0/docs/install.md)). It ran on .NET 11.0.1 on Linux x64 in our test |
| Native library | libsodium, ISC licence ([nuspec](https://api.nuget.org/v3-flatcontainer/libsodium/1.0.22/libsodium.nuspec)) |
| libsodium version | Exactly 1.0.22: the allowed range is `[1.0.22, 1.0.23)`. libsodium 1.0.23 came out on 21 December 2026 ([release](https://github.com/jedisct1/libsodium/releases/tag/1.0.23-RELEASE)) and is outside it. A libsodium fix reaches us only after NSec publishes a release |

**Self-contained app.** It works on Linux x64. A test app, published like the engine (self-contained, single file), ran on .NET 11. The publish puts `libsodium.so` (570 KB) beside the program, not inside it, and the app fails without that file. This is .NET's documented behaviour ([single-file deployment](https://learn.microsoft.com/dotnet/core/deploying/single-file/overview#native-libraries)).

**AppImage.** It should work, but was not tried. `electron-builder.yml` copies the engine's whole folder, so the library goes along. The library needs only glibc 2.14 or later (read from the file).

**Windows.** There is a catch. NSec's install page says that the Visual C++ Redistributable "is required" and "might not be present on a clean Windows installation". The file confirms it: `libsodium.dll` 1.0.22 imports `VCRUNTIME140.dll`, as does 1.0.23. A self-contained win-x64 publish of the test app did not include that DLL, and .NET's own program file does not import it. Thirl would have to install the redistributable or ship the DLL beside the engine. Microsoft advises against the second, because Windows Update cannot then update it, and limits who may distribute the files ([which DLLs to redistribute](https://learn.microsoft.com/cpp/windows/determining-which-dlls-to-redistribute), [licensing](https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files#redistributable-files-and-licensing)).

**Memory is not wiped.** libsodium runs Argon2 with `ARGON2_DEFAULT_FLAGS`, which is 0, so it does not clear its working memory before it gives it back ([argon2.c](https://github.com/jedisct1/libsodium/blob/1.0.22-RELEASE/src/libsodium/crypto_pwhash/argon2/argon2.c), [argon2.h](https://github.com/jedisct1/libsodium/blob/1.0.22-RELEASE/src/libsodium/crypto_pwhash/argon2/argon2.h)). RFC 9106 section 4 advises turning wiping on when in doubt.

## BouncyCastle

| Question | Finding |
|---|---|
| Version | 2.7.0, published 30 July 2026 ([NuGet](https://www.nuget.org/packages/BouncyCastle.Cryptography/2.7.0)) |
| Licence | MIT ([nuspec](https://api.nuget.org/v3-flatcontainer/bouncycastle.cryptography/2.7.0/bouncycastle.cryptography.nuspec)) |
| Already shipped | Yes. `src/Thirl.Engine/packages.lock.json` has 2.7.0, through SSH.NET 2026.0.1 |
| .NET 11 | Ran on 11.0.1 on Linux x64, in the same single-file test app |
| Native library | None |

- `Argon2BytesGenerator` takes memory, passes and lanes. It fills lanes in parallel only when it is given a `TaskFactory` ([source](https://github.com/bcgit/bc-csharp/blob/release-2.7.0/crypto/src/crypto/generators/Argon2BytesGenerator.cs)).
- It clears its blocks after use (same source). They are ordinary .NET objects, so the garbage collector can have moved some and left copies.
- **Checked results:** at 1 lane it gave the same key as NSec. At 4 lanes, with 64 and 256 MiB, it gave the same keys as OpenSSL 3.5.5.
- It takes the password as a `byte[]`, so Thirl can pass a pinned array and overwrite it.

## AES-256-GCM: .NET or NSec?

| | .NET `AesGcm` | NSec `Aes256Gcm` |
|---|---|---|
| Runs on | OpenSSL on Linux, Windows CNG on Windows ([docs](https://learn.microsoft.com/dotnet/standard/security/cross-platform-cryptography)) | libsodium |
| Processor | No requirement in .NET: `IsSupported` is always true on Windows, and on Linux it asks only for OpenSSL ([Windows](https://github.com/dotnet/runtime/blob/v11.0.1/src/libraries/Common/src/System/Security/Cryptography/AesGcm.Windows.cs), [Linux](https://github.com/dotnet/runtime/blob/v11.0.1/src/libraries/System.Security.Cryptography/src/System/Security/Cryptography/AesGcm.OpenSsl.cs)). OpenSSL uses AES instructions when present and falls back to code without them ([source](https://github.com/openssl/openssl/blob/openssl-3.5/providers/implementations/ciphers/cipher_aes_gcm_hw.c)) | Needs AES-NI, PCLMUL and AVX on x64 ([source](https://github.com/jedisct1/libsodium/blob/1.0.22-RELEASE/src/libsodium/crypto_aead/aes256gcm/aesni/aead_aes256gcm_aesni.c)). There is no fallback and none is planned ([docs](https://doc.libsodium.org/secret-key_cryptography/aead/aes-256-gcm)) |
| Sizes | 12-byte nonce, tag of 12 to 16 bytes | 12-byte nonce, 16-byte tag |

Use .NET's. A vault can be copied to another computer, so it must not depend on that computer's processor. It also gets fixes with the operating system. On Linux, .NET needs OpenSSL 1.1.1 or later to start at all ([breaking change](https://learn.microsoft.com/dotnet/core/compatibility/cryptography/10.0/openssl-version-requirement)), which the engine depends on already.

libsodium's documentation warns that a repeated nonce destroys AES-GCM's security. A new random nonce for every write is what the engine does today for kept passwords. The vault must never reuse one with the same key.

## Argon2id settings

| Source | Memory | Passes | Lanes |
|---|---|---|---|
| RFC 9106, first recommended | 2 GiB | 1 | 4 |
| RFC 9106, second recommended, "if much less memory is available" | 64 MiB | 3 | 4 |
| RFC 9106, example for disk encryption (3 seconds on 2 cores) | 6 GiB | not given | 4 |
| OWASP minimum, for storing login passwords | 19 MiB | 2 | 1 |
| libsodium "moderate" | 256 MiB | 3 | 1 |
| libsodium "sensitive" | 1 GiB | 4 | 1 |

Sources: [RFC 9106 section 4](https://www.rfc-editor.org/rfc/rfc9106#section-4), [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [libsodium header](https://github.com/jedisct1/libsodium/blob/1.0.22-RELEASE/src/libsodium/include/sodium/crypto_pwhash_argon2id.h). Both RFC options use a 128-bit salt and a 256-bit output.

OWASP's minimum is for servers that check many logins. A vault file can be stolen and attacked offline, and is unlocked rarely, so it should cost more. libsodium's guide accepts a 5 second wait in a desktop app when the password is asked for once per session ([guide](https://doc.libsodium.org/password_hashing/default_phf)).

**What each package can set**

| | Memory | Passes | Lanes | Salt |
|---|---|---|---|---|
| NSec 26.4.0 | yes | yes | only 1, anything else throws ([source](https://github.com/ektrah/nsec/blob/26.4.0/src/Cryptography/Argon2id.cs)) | exactly 16 bytes |
| BouncyCastle 2.7.0 | yes | yes | yes | yes |

So NSec cannot use either RFC 9106 option as written. A vault made with 4 lanes can never be opened with NSec.

**Time.** Median of 3 runs after a warm-up, on 4 cores of a Xeon E5-2680 v4 (2.4 GHz, 2016), in the dev container. Two other research jobs were sharing the machine (load average 1.3 to 2.2), so read these as rough. Where there were two rounds, both are shown.

| Memory, passes | NSec, 1 lane | BouncyCastle, 1 lane | BouncyCastle, 4 lanes in parallel |
|---|---|---|---|
| 19 MiB, 2 | 25 to 33 ms | | |
| 64 MiB, 3 | 164 to 171 ms | 597 to 656 ms | 362 ms |
| 256 MiB, 3 | 641 to 756 ms | 2557 ms | 1373 ms |
| 512 MiB, 3 | 1439 to 1883 ms | | |

For the same settings an attacker's cost is the same whichever package Thirl uses. The slower package costs the user time, not security, as long as the settings are not lowered to make up for it.

**Memory, one run each.** Both use about the memory asked for while they run. NSec was back near the start (26 to 31 MiB) at once. BouncyCastle stayed at 315 MiB after a 256 MiB run until a forced garbage collection, then fell to 45 MiB. The engine would have to collect after an unlock, or accept the higher figure for a while.

## Maintenance and vulnerabilities

- **NSec:** active, not archived, last release April 2026, one open issue. But almost every commit is by one person ([contributors](https://github.com/ektrah/nsec/graphs/contributors)). No advisories in GitHub's database.
- **libsodium:** active, with three releases in 2026. One recent vulnerability, CVE-2025-69277, is in an Ed25519 point check that Argon2id does not use ([advisory](https://github.com/advisories/GHSA-mrfv-m5wm-5w6w)). It was fixed in 1.0.21 ([release notes](https://github.com/jedisct1/libsodium/releases/tag/1.0.21-RELEASE)), so 1.0.22 has the fix.
- **BouncyCastle:** active. Its three advisories in GitHub's database date from May 2024 and were fixed long before 2.7.0 ([advisories](https://github.com/advisories?query=BouncyCastle.Cryptography)). Thirl must follow its fixes anyway, because SSH.NET uses it.
- `dotnet list package --vulnerable --include-transitive` found nothing for NSec 26.4.0, libsodium 1.0.22 and BouncyCastle 2.7.0 on 26 December 2026.

**Also considered:** Konscious.Security.Cryptography.Argon2 1.3.1 is another C# version, but its repository was last pushed to in June 2024 ([repository](https://github.com/kmaragon/Konscious.Security.Cryptography)), and it would be a new package with no gain over BouncyCastle. Calling libsodium directly is ruled out by its own package, which says "Please do not reference directly".

## Questions for later tickets

- **Vault format:** the final settings, and whether 4 lanes is fixed. One lane would keep NSec possible later, at about twice BouncyCastle's time.
- **Vault format:** upper limits for the settings read from the header. The file is untrusted until the key is known, and a changed header could ask for terabytes of memory.
- **Vault format:** whether the header is authenticated, as AES-GCM's associated data.
- **Memory:** an unlock with 100 sessions open needs 256 MiB more for a moment, and memory is already close to its limit.
- **Keeping the vault key:** `KeyGuard` only makes new random keys. It would need to take an existing one to hold the vault's key.
- **SSH.NET updates:** if SSH.NET stops using BouncyCastle, Thirl's own reference keeps it.

## Not verified

- Nothing was run on Windows or inside an AppImage. The Windows findings come from NSec's documentation and the imports of the DLL.
- Whether Windows CNG itself has a processor requirement for AES-GCM. Microsoft's table lists it as supported on Windows with no condition.
- Whether Thirl may distribute `VCRUNTIME140.dll` under its licence.
- Times on a typical user's computer, or on an idle machine.
