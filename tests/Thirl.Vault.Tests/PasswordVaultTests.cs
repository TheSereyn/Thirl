using System.Text;
using Thirl.Sessions;
using Thirl.Sessions.Tests;

namespace Thirl.Vault.Tests;

/// <summary>The vault as the engine uses it, with the least work for a master password that a file may ask for.</summary>
public sealed class PasswordVaultTests : IDisposable
{
    private const string Master = "correct horse battery";
    private const string NewMaster = "staple battery horse";

    /// <summary>The master password of version-1.vault, which other software made from docs/vault-format.md.</summary>
    private const string MasterOfStored = "Grüße aus Köln";

    private static readonly HostPlace _switch = new("switch-1.example.com", 22);
    private static readonly HostPlace _other = new("switch-2.example.com", 22);

    /// <summary>Has the password "s3cr€t"\" with the id a1. Tests that need no vault of their own save a derivation with it.</summary>
    private static readonly byte[] _stored = File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "version-1.vault"));

    private readonly TestFile _file = new();
    private readonly TestGuard _guard = new();
    private readonly List<PasswordVault> _vaults = [];
    private int _changes;

    public void Dispose()
    {
        _vaults.ForEach(vault => vault.Dispose());
        _file.Dispose();
    }

    [Test]
    public async Task Create_ThenAdd_GivesThePasswordAfterARestart(CancellationToken cancellationToken)
    {
        var first = Open();
        await Assert.That(await first.ReadStateAsync(cancellationToken)).IsEqualTo(VaultState.None);
        await first.CreateAsync(Master, cancellationToken);
        await Assert.That(await first.ReadStateAsync(cancellationToken)).IsEqualTo(VaultState.Open);
        var id = await AddAsync(first, "s3cr€t \"\\", cancellationToken);
        await Assert.That(await TakeAsync(first, id, _switch, cancellationToken)).IsEqualTo("s3cr€t \"\\");

        var second = Open();
        await Assert.That(await second.ReadStateAsync(cancellationToken)).IsEqualTo(VaultState.Closed);
        await Assert.That(await TakeAsync(second, id, _switch, cancellationToken)).IsEqualTo("Closed");
        await second.UnlockAsync(Master, cancellationToken);

        await Assert.That(await second.ReadStateAsync(cancellationToken)).IsEqualTo(VaultState.Open);
        await Assert.That(await TakeAsync(second, id, _switch, cancellationToken)).IsEqualTo("s3cr€t \"\\");
        await Assert.That(_changes).IsEqualTo(3);
    }

    [Test]
    public async Task Unlock_OfAFileMadeByOtherSoftwareFromTheDocument_ReadsIt(CancellationToken cancellationToken)
    {
        _file.Bytes = _stored;
        var vault = Open();

        // The marks as characters of their own. NFC makes them the same as in the file.
        await vault.UnlockAsync("Gru\u0308ße aus Ko\u0308ln", cancellationToken);

        await Assert.That(await TakeAsync(vault, "a1", _switch, cancellationToken)).IsEqualTo("s3cr€t\"\\");
        await Assert.That(await TakeAsync(vault, "a1", new HostPlace("2001:db8::7", 2222), cancellationToken)).IsEqualTo("s3cr€t\"\\");
    }

    [Test]
    public async Task File_ShowsNothingOfWhatItHolds(CancellationToken cancellationToken)
    {
        var vault = Open();
        await vault.CreateAsync(Master, cancellationToken);
        var empty = Bytes();
        await AddAsync(vault, "s3cr3t-w0rd", cancellationToken);
        var one = Bytes();
        await AddAsync(vault, "a much longer password than the one before", cancellationToken);

        var text = Encoding.Latin1.GetString(Bytes());
        foreach (var hidden in new[] { "s3cr3t", "switch", "passwords", Master, Convert.ToBase64String("s3cr3t-w0rd"u8) })
        {
            await Assert.That(text).DoesNotContain(hidden);
        }

        await Assert.That(new[] { empty.Length, one.Length, Bytes().Length }.Distinct()).HasSingleItem();
        // The start stays, and every write has a nonce of its own.
        await Assert.That(one[..98]).IsEquivalentTo(empty[..98]);
        await Assert.That(one[98..110]).IsNotEquivalentTo(empty[98..110]);
    }

    [Test]
    [Arguments("grüße aus köln")]
    [Arguments("short")]
    [Arguments("")]
    [Arguments("Grüße aus Köln ")]
    [Arguments("Grüße aus Köl\ud800")]
    public async Task Unlock_WithAWrongMasterPassword_StaysClosed(string typed, CancellationToken cancellationToken)
    {
        _file.Bytes = _stored;
        var before = Bytes();
        var vault = Open();

        await Assert.That(await ProblemAsync(() => vault.UnlockAsync(typed, cancellationToken))).IsEqualTo(VaultProblem.WrongMasterPassword);

        await Assert.That(await vault.ReadStateAsync(cancellationToken)).IsEqualTo(VaultState.Closed);
        await Assert.That(Bytes()).IsEquivalentTo(before);
    }

    [Test]
    [Arguments("eleven char")]
    [Arguments("e\u0301e\u0301e\u0301e\u0301e\u0301e\u0301")]
    [Arguments("😀😀😀😀😀😀")]
    public async Task Create_WithTooFewCharacters_MakesNothing(string typed, CancellationToken cancellationToken)
    {
        await Assert.That(await ProblemAsync(() => Open().CreateAsync(typed, cancellationToken))).IsEqualTo(VaultProblem.MasterPasswordTooShort);
        await Assert.That(_file.Bytes).IsNull();
    }

    /// <summary>Each part of the file, by the place of a byte in it.</summary>
    [Test]
    [Arguments(0, VaultProblem.Damaged)]
    [Arguments(8, VaultProblem.Newer)]
    [Arguments(10, VaultProblem.Damaged)]
    [Arguments(17, VaultProblem.Damaged)]
    [Arguments(21, VaultProblem.WrongMasterPassword)]
    [Arguments(22, VaultProblem.WrongMasterPassword)]
    [Arguments(38, VaultProblem.WrongMasterPassword)]
    [Arguments(50, VaultProblem.WrongMasterPassword)]
    [Arguments(82, VaultProblem.WrongMasterPassword)]
    [Arguments(98, VaultProblem.Damaged)]
    [Arguments(110, VaultProblem.Damaged)]
    [Arguments(-1, VaultProblem.Damaged)]
    public async Task Unlock_OfAChangedFile_IsRefusedAndLeavesIt(int at, VaultProblem expected, CancellationToken cancellationToken)
    {
        _file.Bytes = _stored;
        var changed = Bytes();
        changed[at < 0 ? ^1 : at] ^= 1;
        _file.Bytes = changed;
        var vault = Open();

        await Assert.That(await ProblemAsync(() => vault.UnlockAsync(MasterOfStored, cancellationToken))).IsEqualTo(expected);
        await Assert.That(await ProblemAsync(() => vault.CreateAsync(Master, cancellationToken)))
            .IsEqualTo(at is 0 or 10 or 17 or 8 ? expected : VaultProblem.AlreadyThere);
        await Assert.That(Bytes()).IsEquivalentTo(changed);
    }

    [Test]
    [Arguments(0)]
    [Arguments(9)]
    [Arguments(60)]
    [Arguments(125)]
    [Arguments(2000)]
    public async Task ReadState_OfAFileThatWasCutOff_NeverOffersANewVault(int length, CancellationToken cancellationToken)
    {
        _file.Bytes = _stored;
        _file.Bytes = Bytes()[..length];
        var vault = Open();

        var state = await vault.ReadStateAsync(cancellationToken);

        // Only the master password can tell that the contents are cut off.
        await Assert.That(state).IsEqualTo(length == 2000 ? VaultState.Closed : VaultState.Damaged);
        await Assert.That(await ProblemAsync(() => vault.UnlockAsync(MasterOfStored, cancellationToken))).IsEqualTo(VaultProblem.Damaged);
    }

    [Test]
    [Arguments(10, 0x7FFFFFFF)]
    [Arguments(10, 0xFFFFFFFF)]
    [Arguments(10, 1024)]
    [Arguments(14, 9)]
    [Arguments(14, 1)]
    [Arguments(18, 9)]
    [Arguments(18, 0)]
    public async Task Unlock_OfAFileThatAsksForTooMuchOrTooLittleWork_IsRefusedAtOnce(int at, uint value, CancellationToken cancellationToken)
    {
        _file.Bytes = _stored;
        var changed = Bytes();
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(changed.AsSpan(at), value);
        _file.Bytes = changed;

        await Assert.That(await ProblemAsync(() => Open().UnlockAsync(MasterOfStored, cancellationToken))).IsEqualTo(VaultProblem.Damaged);
    }

    [Test]
    public async Task DamagedWhileOpen_IsReportedAndNotOverwritten(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        var changed = Bytes();
        changed[^1] ^= 1;
        _file.Bytes = changed;

        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("Unavailable");
        await Assert.That(await ProblemAsync(() => AddAsync(vault, "other", cancellationToken))).IsEqualTo(VaultProblem.Damaged);
        await Assert.That(Bytes()).IsEquivalentTo(changed);
    }

    [Test]
    public async Task Add_WhenTheDiskIsFull_KeepsTheOldVault(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        var before = Bytes();
        _file.WriteFailure = new IOException("No space left on device");

        await Assert.That(await ProblemAsync(() => AddAsync(vault, "other", cancellationToken))).IsEqualTo(VaultProblem.Unavailable);

        await Assert.That(Bytes()).IsEquivalentTo(before);
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("s3cret");
    }

    [Test]
    public async Task Create_WhenTheDiskIsFull_LeavesNoVaultOpen(CancellationToken cancellationToken)
    {
        _file.WriteFailure = new UnauthorizedAccessException();
        var vault = Open();

        await Assert.That(await ProblemAsync(() => vault.CreateAsync(Master, cancellationToken))).IsEqualTo(VaultProblem.Unavailable);

        await Assert.That(await vault.ReadStateAsync(cancellationToken)).IsEqualTo(VaultState.None);
        await Assert.That(_guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task Create_WhenAnotherThirlWasFaster_KeepsTheOther(CancellationToken cancellationToken)
    {
        _file.BeforeChange = () => _file.Bytes = [1, 2, 3];

        await Assert.That(await ProblemAsync(() => Open().CreateAsync(Master, cancellationToken))).IsEqualTo(VaultProblem.Damaged);

        await Assert.That(Bytes()).IsEquivalentTo(new byte[] { 1, 2, 3 });
    }

    [Test]
    public async Task Add_InTwoCopiesOfThirl_KeepsBoth(CancellationToken cancellationToken)
    {
        var (first, firstId) = await CreateWithPasswordAsync(cancellationToken);
        var second = Open();
        await second.UnlockAsync(Master, cancellationToken);

        var secondId = await AddAsync(second, "other", cancellationToken);

        await Assert.That(await TakeAsync(first, secondId, _switch, cancellationToken)).IsEqualTo("other");
        await Assert.That(await TakeAsync(second, firstId, _switch, cancellationToken)).IsEqualTo("s3cret");
    }

    [Test]
    public async Task Use_AfterTheFileWasReplacedByAnother_ClosesAndWritesNothing(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        _file.Bytes = null;
        await CreateWithPasswordAsync(cancellationToken);
        var other = Bytes();

        await Assert.That(await ProblemAsync(() => AddAsync(vault, "other", cancellationToken))).IsEqualTo(VaultProblem.Closed);

        await Assert.That(Bytes()).IsEquivalentTo(other);
        await Assert.That(await vault.ReadStateAsync(cancellationToken)).IsEqualTo(VaultState.Closed);
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("Closed");
        await Assert.That(vault.WaitUntilOpenAsync(cancellationToken).IsCompleted).IsFalse();
    }

    [Test]
    public async Task Take_ForAnotherHostOrPort_IsRefused(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);

        await Assert.That(await TakeAsync(vault, id, _other, cancellationToken)).IsEqualTo("other host");
        await Assert.That(await TakeAsync(vault, id, _switch with { Port = 23 }, cancellationToken)).IsEqualTo("other host");
        await Assert.That(await TakeAsync(vault, "nothing", _switch, cancellationToken)).IsEqualTo("Missing");
    }

    [Test]
    public async Task MoveHost_AllowsTheNewAddress_OnlyWhenTheOldOneWasAllowed(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        var stranger = new HostPlace("switch-9.example.com", 22);

        await vault.MoveHostAsync(id, from: stranger, to: _other, cancellationToken);
        await Assert.That(await TakeAsync(vault, id, _other, cancellationToken)).IsEqualTo("other host");

        await vault.MoveHostAsync(id, from: _switch, to: _other, cancellationToken);
        await Assert.That(await TakeAsync(vault, id, _other, cancellationToken)).IsEqualTo("s3cret");
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("s3cret");
    }

    [Test]
    public async Task Allow_LetsItGoToOneMoreHost_AndToTheOthersAsBefore(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);

        await vault.AllowHostAsync(id, _other, cancellationToken);
        await vault.AllowHostAsync(id, _other, cancellationToken);

        await Assert.That(await TakeAsync(vault, id, _other, cancellationToken)).IsEqualTo("s3cret");
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("s3cret");
        await Assert.That(await ProblemAsync(() => vault.AllowHostAsync("nothing", _other, cancellationToken))).IsEqualTo(VaultProblem.UnknownPassword);
        await Assert.That(await vault.AllowAsync("nothing", _other, knowsOfRefusal: false, cancellationToken)).IsEqualTo(SavedPasswordProblem.Missing);
    }

    [Test]
    public async Task Refused_IsRememberedAfterARestart_UntilTheUserSaysThatItIsRight(CancellationToken cancellationToken)
    {
        var (first, id) = await CreateWithPasswordAsync(cancellationToken);
        await first.RefuseAsync(Version(id));
        await Assert.That(await TakeAsync(first, id, _switch, cancellationToken)).IsEqualTo("refused");
        await Assert.That(await TakeAsync(first, id, _other, cancellationToken)).IsEqualTo("other host, refused");

        var second = Open();
        await second.UnlockAsync(Master, cancellationToken);
        await Assert.That(await TakeAsync(second, id, _switch, cancellationToken)).IsEqualTo("refused");
        await Assert.That((await second.ListAsync(cancellationToken)).Single().WasRefused).IsTrue();

        // Choosing it for a host, or agreeing without knowing, does not make it right.
        await second.AllowHostAsync(id, _other, cancellationToken);
        await second.AllowAsync(id, _other, knowsOfRefusal: false, cancellationToken);
        await Assert.That(await TakeAsync(second, id, _other, cancellationToken)).IsEqualTo("refused");

        await Assert.That(await second.AllowAsync(id, _other, knowsOfRefusal: true, cancellationToken)).IsNull();
        await Assert.That(await TakeAsync(second, id, _other, cancellationToken)).IsEqualTo("s3cret");
        await Assert.That(await TakeAsync(second, id, _switch, cancellationToken)).IsEqualTo("s3cret");
    }

    [Test]
    public async Task Refused_WhileTheUserSaysThatItIsRight_StaysRefused(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        await vault.RefuseAsync(Version(id));
        var second = Task.CompletedTask;
        _file.WhileWriting = () =>
        {
            _file.WhileWriting = null;
            second = vault.RefuseAsync(Version(id));
        };

        await vault.AllowAsync(id, _switch, knowsOfRefusal: true, cancellationToken);
        await second;

        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("refused");
    }

    [Test]
    public async Task Refused_WhenTheDiskIsFull_IsRememberedUntilThirlCloses(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        _file.WriteFailure = new IOException("No space left on device");

        await vault.RefuseAsync(Version(id));

        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("refused");
        await Assert.That(await vault.AllowAsync(id, _switch, knowsOfRefusal: true, cancellationToken)).IsEqualTo(SavedPasswordProblem.Unavailable);
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("refused");
    }

    [Test]
    public async Task Update_PutsAnotherPasswordInItsPlace_ForAllHosts_AndNobodyHasRefusedThat(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        await vault.AllowHostAsync(id, _other, cancellationToken);
        await vault.RefuseAsync(Version(id));
        using var password = Secret.Of("new one");

        await vault.UpdateAsync(Version(id), password, cancellationToken);

        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("new one");
        await Assert.That(await TakeAsync(vault, id, _other, cancellationToken)).IsEqualTo("new one");
        await Assert.That((await vault.ListAsync(cancellationToken)).Single()).IsEqualTo(new SavedPassword(id, "admin@switch-1.example.com", WasRefused: false));
        await Assert.That(await ProblemAsync(() => vault.UpdateAsync(Version("nothing"), password, cancellationToken))).IsEqualTo(VaultProblem.UnknownPassword);
    }

    [Test]
    public async Task Update_CountsOnlyForTheVersionThatTheUserSaw_AndSoDoesARefusal(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        using var first = Secret.Of("first");
        using var second = Secret.Of("second");
        await Assert.That(await vault.UpdateAsync(Version(id), first, cancellationToken)).IsTrue();

        await Assert.That(await vault.UpdateAsync(Version(id), second, cancellationToken)).IsFalse();
        await vault.RefuseAsync(Version(id));

        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("first");
        await vault.RefuseAsync(Version(id) with { Number = 1 });
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("refused");
    }

    [Test]
    public async Task Update_ThatCannotBeSaved_LeavesTheOldOneToBeRefused(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        using var password = Secret.Of("new one");
        _file.WriteFailure = new IOException("No space left on device");
        await Assert.That(await ProblemAsync(() => vault.UpdateAsync(Version(id), password, cancellationToken))).IsEqualTo(VaultProblem.Unavailable);
        _file.WriteFailure = null;

        await vault.RefuseAsync(Version(id));

        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("refused");
    }

    [Test]
    public async Task Update_ThatCannotBeSaved_KeepsTheOldOne(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        await vault.RefuseAsync(Version(id));
        _file.WriteFailure = new IOException("No space left on device");
        using var password = Secret.Of("new one");

        await Assert.That(await ProblemAsync(() => vault.UpdateAsync(Version(id), password, cancellationToken))).IsEqualTo(VaultProblem.Unavailable);

        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("refused");
        await vault.AllowAsync(id, _switch, knowsOfRefusal: true, cancellationToken);
        _file.WriteFailure = null;
        await vault.AllowAsync(id, _switch, knowsOfRefusal: true, cancellationToken);
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("s3cret");
    }

    [Test]
    [Arguments(true)]
    [Arguments(false)]
    public async Task ChangeMasterPassword_KeepsWhatIsSaved_AndOnlyOldCopiesOpenWithTheOldOne(bool isOpen, CancellationToken cancellationToken)
    {
        var (first, id) = await CreateWithPasswordAsync(cancellationToken);
        await first.RefuseAsync(Version(id));
        var copy = Bytes().ToArray();
        var vault = isOpen ? first : Open();

        await vault.ChangeMasterPasswordAsync(Master, NewMaster, cancellationToken);

        await Assert.That(await vault.ReadStateAsync(cancellationToken)).IsEqualTo(VaultState.Open);
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("refused");
        var changed = Bytes().ToArray();
        // The salt, and the vault key with its nonce.
        await Assert.That(changed[22..38]).IsNotEquivalentTo(copy[22..38]);
        await Assert.That(changed[50..82]).IsNotEquivalentTo(copy[50..82]);
        var second = Open();
        await Assert.That(await ProblemAsync(() => second.UnlockAsync(Master, cancellationToken))).IsEqualTo(VaultProblem.WrongMasterPassword);
        await second.UnlockAsync(NewMaster, cancellationToken);
        await second.AllowAsync(id, _switch, knowsOfRefusal: true, cancellationToken);
        await Assert.That(await TakeAsync(second, id, _switch, cancellationToken)).IsEqualTo("s3cret");

        _file.Bytes = copy;
        await Assert.That(await ProblemAsync(() => second.UnlockAsync(NewMaster, cancellationToken))).IsEqualTo(VaultProblem.WrongMasterPassword);
        await second.UnlockAsync(Master, cancellationToken);
    }

    [Test]
    public async Task ChangeMasterPassword_GivesAKeyThatTheOldFileDoesNotHave(CancellationToken cancellationToken)
    {
        var (vault, _) = await CreateWithPasswordAsync(cancellationToken);
        var copy = Bytes().ToArray();
        await vault.ChangeMasterPasswordAsync(Master, NewMaster, cancellationToken);
        var changed = Bytes().ToArray();

        // The start of the old file, which the old master password opens, before the new contents.
        _file.Bytes = [.. copy[..SealedVault.HeaderSize], .. changed[SealedVault.HeaderSize..]];

        await Assert.That(await ProblemAsync(() => Open().UnlockAsync(Master, cancellationToken))).IsEqualTo(VaultProblem.Damaged);
    }

    [Test]
    public async Task ChangeMasterPassword_ThatIsRefusedOrCannotBeSaved_LeavesTheVaultAsItIs(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        var before = Bytes().ToArray();

        await Assert.That(await ProblemAsync(() => vault.ChangeMasterPasswordAsync("not the right one", NewMaster, cancellationToken))).IsEqualTo(VaultProblem.WrongMasterPassword);
        await Assert.That(await ProblemAsync(() => vault.ChangeMasterPasswordAsync("short", NewMaster, cancellationToken))).IsEqualTo(VaultProblem.WrongMasterPassword);
        await Assert.That(await ProblemAsync(() => vault.ChangeMasterPasswordAsync(Master, "too short", cancellationToken))).IsEqualTo(VaultProblem.MasterPasswordTooShort);
        _file.WriteFailure = new IOException("No space left on device");
        await Assert.That(await ProblemAsync(() => vault.ChangeMasterPasswordAsync(Master, NewMaster, cancellationToken))).IsEqualTo(VaultProblem.Unavailable);

        await Assert.That(Bytes().ToArray()).IsEquivalentTo(before);
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("s3cret");
        await Open().UnlockAsync(Master, cancellationToken);
        _file.Bytes = null;
        await Assert.That(await ProblemAsync(() => vault.ChangeMasterPasswordAsync(Master, NewMaster, cancellationToken))).IsEqualTo(VaultProblem.Missing);
    }

    [Test]
    public async Task ChangeMasterPassword_KeepsAPasswordThatWasSavedInTheMeantime(CancellationToken cancellationToken)
    {
        var (vault, _) = await CreateWithPasswordAsync(cancellationToken);
        var before = Bytes().ToArray();
        using var password = Secret.Of("later");
        var added = await vault.AddAsync("Later", password, _other, cancellationToken);
        PutBackUntilTheChange(before);

        await vault.ChangeMasterPasswordAsync(Master, NewMaster, cancellationToken);

        await Assert.That(await TakeAsync(vault, added, _other, cancellationToken)).IsEqualTo("later");
    }

    [Test]
    public async Task ChangeMasterPassword_NeverClosesTheVaultForWhoeverUsesItAtThatMoment(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        var taken = Task.FromResult("");
        _file.AfterWriting = () =>
        {
            _file.AfterWriting = null;
            taken = TakeAsync(vault, id, _switch, cancellationToken);
        };

        await vault.ChangeMasterPasswordAsync(Master, NewMaster, cancellationToken);

        await Assert.That(await taken).IsEqualTo("s3cret");
        await Assert.That(await vault.ReadStateAsync(cancellationToken)).IsEqualTo(VaultState.Open);
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("s3cret");
    }

    [Test]
    public async Task ChangeMasterPassword_WhenAnotherCopyOfThirlWasFirst_ChangesNothing(CancellationToken cancellationToken)
    {
        var (vault, _) = await CreateWithPasswordAsync(cancellationToken);
        var before = Bytes().ToArray();
        await Open().ChangeMasterPasswordAsync(Master, "yet another one", cancellationToken);
        PutBackUntilTheChange(before);

        await Assert.That(await ProblemAsync(() => vault.ChangeMasterPasswordAsync(Master, NewMaster, cancellationToken))).IsEqualTo(VaultProblem.Closed);

        await Open().UnlockAsync("yet another one", cancellationToken);
    }

    [Test]
    public async Task Rename_KeepsEverythingElse_AndTakesNoNameOfAnother(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        using var password = Secret.Of("other");
        await vault.AddAsync("Office", password, _other, cancellationToken);

        await vault.RenameAsync(id, "Lab", cancellationToken);
        await vault.RenameAsync(id, "LAB", cancellationToken);

        await Assert.That(await ProblemAsync(() => vault.RenameAsync(id, "office", cancellationToken))).IsEqualTo(VaultProblem.NameTaken);
        await Assert.That((await vault.ListAsync(cancellationToken)).Select(saved => saved.Name)).IsEquivalentTo(["LAB", "Office"]);
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("s3cret");
    }

    [Test]
    public async Task Replace_CountsWhateverIsThere_AndNobodyHasRefusedTheNewOne(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        await vault.RefuseAsync(Version(id));
        using var password = Secret.Of("new one");

        await vault.ReplaceAsync(id, password, cancellationToken);
        await vault.ReplaceAsync(id, password, cancellationToken);
        await vault.RefuseAsync(Version(id));

        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("new one");
        await Assert.That(await ProblemAsync(() => vault.ReplaceAsync("nothing", password, cancellationToken))).IsEqualTo(VaultProblem.UnknownPassword);
    }

    [Test]
    public async Task List_GivesTheNames_AndOnlyOfAnOpenVault(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        using var password = Secret.Of("other");
        var lab = await vault.AddAsync("Lab", password, _other, cancellationToken, keepsName: true);

        await Assert.That(await vault.ListAsync(cancellationToken)).IsEquivalentTo([new SavedPassword(id, "admin@switch-1.example.com", WasRefused: false), new SavedPassword(lab, "Lab", WasRefused: false)]);

        await Assert.That(await ProblemAsync(() => vault.AddAsync("LAB", password, _other, cancellationToken, keepsName: true))).IsEqualTo(VaultProblem.NameTaken);
        await Assert.That((await vault.ListAsync(cancellationToken)).Count).IsEqualTo(2);
        await Assert.That(await ProblemAsync(() => Open().ListAsync(cancellationToken))).IsEqualTo(VaultProblem.Closed);
    }

    [Test]
    public async Task Delete_TakesOnlyThatPassword(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        var kept = await AddAsync(vault, "other", cancellationToken);

        await vault.DeleteAsync(id, cancellationToken);

        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("Missing");
        await Assert.That(await TakeAsync(vault, kept, _switch, cancellationToken)).IsEqualTo("other");
    }

    [Test]
    public async Task Add_OfMoreThanAVaultMayHold_IsRefusedAndKeepsTheOld(CancellationToken cancellationToken)
    {
        var (vault, id) = await CreateWithPasswordAsync(cancellationToken);
        var before = Bytes();

        // Longer than the format allows, so a vault with it could not be read again.
        await Assert.That(await ProblemAsync(() => AddAsync(vault, new string('x', (16 * 1024) + 1), cancellationToken))).IsEqualTo(VaultProblem.Damaged);

        await Assert.That(Bytes()).IsEquivalentTo(before);
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("s3cret");
    }

    [Test]
    public async Task Create_WhereTheKeyCannotBeProtected_MakesNothing(CancellationToken cancellationToken)
    {
        _guard.CanProtect = false;

        await Assert.That(await ProblemAsync(() => Open().CreateAsync(Master, cancellationToken))).IsEqualTo(VaultProblem.Unprotected);

        await Assert.That(_file.Bytes).IsNull();
    }

    [Test]
    public async Task Unlock_Twice_AtTheSameTime_RefusesTheSecond(CancellationToken cancellationToken)
    {
        await CreateWithPasswordAsync(cancellationToken);
        var vault = Open();
        var first = vault.UnlockAsync(Master, cancellationToken);

        await Assert.That(await ProblemAsync(() => vault.UnlockAsync(Master, cancellationToken))).IsEqualTo(VaultProblem.Busy);

        await first;
        await Assert.That(await vault.ReadStateAsync(cancellationToken)).IsEqualTo(VaultState.Open);
    }

    [Test]
    public async Task WaitUntilOpen_CompletesWithTheUnlock_AndDisposeTakesTheKeyAway(CancellationToken cancellationToken)
    {
        var (first, id) = await CreateWithPasswordAsync(cancellationToken);
        var vault = Open();
        var waiting = vault.WaitUntilOpenAsync(cancellationToken);
        await Assert.That(waiting.IsCompleted).IsFalse();

        await vault.UnlockAsync(Master, cancellationToken);
        await waiting;

        first.Dispose();
        vault.Dispose();
        await Assert.That(_guard.Held).IsEqualTo(0);
        await Assert.That(await TakeAsync(vault, id, _switch, cancellationToken)).IsEqualTo("Closed");
    }

    private PasswordVault Open()
    {
        var vault = new PasswordVault(_file, _guard, () => Interlocked.Increment(ref _changes), KeySettings.Least);
        _vaults.Add(vault);
        return vault;
    }

    private byte[] Bytes()
    {
        return _file.Bytes?.ToArray() ?? throw new InvalidOperationException("There is no vault.");
    }

    private async Task<(PasswordVault Vault, string Id)> CreateWithPasswordAsync(CancellationToken cancellationToken)
    {
        var vault = Open();
        await vault.CreateAsync(Master, cancellationToken);
        return (vault, await AddAsync(vault, "s3cret", cancellationToken));
    }

    private static async Task<string> AddAsync(PasswordVault vault, string password, CancellationToken cancellationToken)
    {
        using var secret = Secret.Of(password);
        return await vault.AddAsync("admin@switch-1.example.com", secret, _switch, cancellationToken);
    }

    /// <summary>Shows an earlier file, and the present one again as soon as somebody changes it.</summary>
    private void PutBackUntilTheChange(byte[] earlier)
    {
        var now = Bytes().ToArray();
        _file.Bytes = earlier;
        _file.BeforeChange = () => _file.Bytes = now;
    }

    /// <summary>The saved password before anybody replaced it.</summary>
    private static SavedPasswordVersion Version(string id)
    {
        return new SavedPasswordVersion(id, "", 0);
    }

    /// <summary>The password, or what is in the way.</summary>
    private static async Task<string> TakeAsync(PasswordVault vault, string id, HostPlace host, CancellationToken cancellationToken)
    {
        var (password, problem, question, _) = await vault.TakeAsync(id, host, cancellationToken);
        using (password)
        {
            return password is not null ? Encoding.UTF8.GetString(password.Bytes.Span)
                : question is null ? $"{problem}"
                : string.Join(", ", new[] { question.IsOtherHost ? "other host" : "", question.WasRefused ? "refused" : "" }.Where(reason => reason.Length > 0));
        }
    }

    private static async Task<VaultProblem?> ProblemAsync(Func<Task> use)
    {
        try
        {
            await use();
            return null;
        }
        catch (VaultException error)
        {
            return error.Problem;
        }
    }
}
