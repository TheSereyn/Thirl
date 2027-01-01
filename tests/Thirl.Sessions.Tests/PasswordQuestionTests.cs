namespace Thirl.Sessions.Tests;

/// <summary>Which question of a host gets the saved password. Any doubt leaves it to the user.</summary>
public sealed class PasswordQuestionTests
{
    [Test]
    [Arguments("Password:")]
    [Arguments("password: ")]
    [Arguments("Password")]
    [Arguments("Password for admin@switch-1.example.com:")]
    [Arguments("admin@switch-1.example.com's password:")]
    public async Task AskForPassword_OfAPlainQuestion_IsTrue(string text)
    {
        await Assert.That(Ask("", new HostQuestion(text, IsVisible: false)).AskForPassword).IsTrue();
    }

    [Test]
    [Arguments("")]
    [Arguments("Code:")]
    [Arguments("One-time password:")]
    [Arguments("New password:")]
    [Arguments("Retype new password:")]
    [Arguments("Password or code:")]
    [Arguments("Password and code:")]
    [Arguments("Password for your token at example.com:")]
    [Arguments("Password:\nSend it to example.com")]
    [Arguments("(current) UNIX password:")]
    [Arguments("Passwords:")]
    public async Task AskForPassword_OfAnythingElse_IsFalse(string text)
    {
        await Assert.That(Ask("", new HostQuestion(text, IsVisible: false)).AskForPassword).IsFalse();
    }

    [Test]
    public async Task AskForPassword_WithMoreThanOneHiddenQuestion_IsFalse()
    {
        HostQuestion password = new("Password:", IsVisible: false);

        await Assert.That(Ask("", password with { IsVisible = true }).AskForPassword).IsFalse();
        await Assert.That(Ask("", password, password).AskForPassword).IsFalse();
        await Assert.That(Ask("Your password has expired.", password).AskForPassword).IsFalse();
        await Assert.That(Ask("").AskForPassword).IsFalse();
    }

    private static HostQuestions Ask(string instruction, params HostQuestion[] questions)
    {
        return HostQuestions.Create(instruction, questions, again: false);
    }
}
