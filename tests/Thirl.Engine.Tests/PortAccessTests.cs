using Thirl.Serial;
using Thirl.Sessions;

namespace Thirl.Engine.Tests;

/// <summary>What the user has to do to get at a serial port on Linux, from what the system knows about its group.</summary>
public sealed class PortAccessTests
{
    private const int GroupMayUseIt = 0b110_110_000;
    private const string Groups = "root:x:0:\nwheel:x:10:ada\ndialout:x:18:grace,linus\n";

    [Test]
    public async Task Group_OfTheUsersComputer_IsNamed()
    {
        await Assert.That(PortAccess.Find(18, GroupMayUseIt, "ada", Groups, "")).IsEqualTo(new PortGroup("dialout", IsOnlyInSystemFile: false, HasUser: false));
    }

    [Test]
    public async Task User_WhoIsInTheGroup_HasOnlyToSignInAgain()
    {
        await Assert.That(PortAccess.Find(18, GroupMayUseIt, "linus", Groups, "")).IsEqualTo(new PortGroup("dialout", IsOnlyInSystemFile: false, HasUser: true));
    }

    [Test]
    public async Task Group_OnAnAtomicSystem_IsOnlyInItsOwnFile()
    {
        await Assert.That(PortAccess.Find(18, GroupMayUseIt, "ada", "root:x:0:\n", Groups)).IsEqualTo(new PortGroup("dialout", IsOnlyInSystemFile: true, HasUser: false));
    }

    [Test]
    [Arguments(0, GroupMayUseIt, "root:x:0:\n", DisplayName = "The group of root, which nobody should join")]
    [Arguments(18, 0b110_000_000, Groups, DisplayName = "A port that its group may not use")]
    [Arguments(18, 0b110_100_000, Groups, DisplayName = "A port that its group may only read")]
    [Arguments(19, GroupMayUseIt, Groups, DisplayName = "A group that no file knows")]
    [Arguments(18, GroupMayUseIt, "dial;rm -rf ~:x:18:\n", DisplayName = "A name that would do something in a command")]
    [Arguments(18, GroupMayUseIt, "-aG:x:18:\n", DisplayName = "A name that would be an option")]
    [Arguments(18, GroupMayUseIt, "dialout\n:::\n", DisplayName = "A file that makes no sense")]
    public async Task Group_ThatIsNoHelp_IsNotNamed(int group, int mode, string groups)
    {
        await Assert.That(PortAccess.Find((uint)group, mode, "ada", groups, "")).IsNull();
    }
}
