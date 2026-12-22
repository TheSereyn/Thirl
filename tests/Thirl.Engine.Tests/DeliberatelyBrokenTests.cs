namespace Thirl.Engine.Tests;

public sealed class DeliberatelyBrokenTests
{
    [Test]
    public async Task Check_WithABrokenTest_FailsTheRun()
    {
        await Assert.That("this test").IsEqualTo("a passing test");
    }
}
