using TUnit.Assertions.Enums;

namespace Thirl.Sessions.Tests;

public sealed class HostQuestionsTests
{
    [Test]
    public async Task Create_SeveralQuestions_KeepsTheirOrderAndWhichAnswersMayShow()
    {
        var asked = HostQuestions.Create("Two steps", [new("Token name:", true), new("Code:", false)], again: true);

        await Assert.That(asked.Instruction).IsEqualTo("Two steps");
        await Assert.That(asked.Questions.Select(question => (question.Text, question.IsVisible))).IsEquivalentTo([("Token name:", true), ("Code:", false)], CollectionOrdering.Matching);
        await Assert.That(asked.Again).IsTrue();
    }

    [Test]
    [Arguments("Password: ", "Password:")]
    [Arguments("  one\r\n\ttwo  ", "one\n two")]
    [Arguments("Contraseña für 用户 🔑", "Contraseña für 用户 🔑")]
    [Arguments("a\u001b[31mred\u0007", "a[31mred")]
    [Arguments("safe\u202Eevil\u2066\u200B", "safeevil")]
    public async Task Create_HiddenCharacters_AreLeftOut(string text, string expected)
    {
        var asked = HostQuestions.Create(text, [new(text, false)], again: false);

        await Assert.That(asked.Instruction).IsEqualTo(expected);
        await Assert.That(asked.Questions[0].Text).IsEqualTo(expected);
    }

    [Test]
    public async Task Create_MoreThanAPersonCanRead_IsLimited()
    {
        await Assert.That(HostQuestions.Create(new string('a', 100_000), [], again: false).Instruction.Length).IsEqualTo(4096);
        await Assert.That(() => HostQuestions.Create(null, Enumerable.Repeat(new HostQuestion("?", true), 33), again: false)).Throws<TransportException>();
    }
}
