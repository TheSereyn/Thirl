using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Thirl.Sessions;

/// <summary>What a host asks at sign-in, such as a one-time code. The words are the host's own.</summary>
public sealed partial record HostQuestions
{
    private const int MaxQuestions = 32;
    private const int MaxText = 4096;

    private HostQuestions(string instruction, IReadOnlyList<HostQuestion> questions, bool again)
    {
        Instruction = instruction;
        Questions = questions;
        Again = again;
    }

    /// <summary>What the host says about the questions. Can be empty.</summary>
    public string Instruction { get; }

    /// <summary>In the order of the host. Empty when the host only has something to say.</summary>
    public IReadOnlyList<HostQuestion> Questions { get; }

    /// <summary>The host refused the answers before these.</summary>
    public bool Again { get; }

    /// <summary>
    /// They are one hidden question that plainly asks for the user's password, and nothing else. Anything that could
    /// be a code, a new password or an explanation is for the user to read.
    /// </summary>
    public bool AskForPassword => Instruction.Length == 0 && Questions is [{ IsVisible: false } question] && PasswordQuestion().IsMatch(question.Text);

    /// <summary>They ask for another password than the one before, as a host does once that has expired.</summary>
    public bool AskForNewPassword => Questions.Any(question => NewPassword().IsMatch(question.Text));

    /// <summary>Takes the words of a host, and keeps only what is plain text.</summary>
    /// <exception cref="TransportException">There are more questions than a person can be asked.</exception>
    public static HostQuestions Create(string? instruction, IEnumerable<HostQuestion> questions, bool again)
    {
        List<HostQuestion> asked = [.. questions.Take(MaxQuestions + 1).Select(question => question with { Text = ToPlain(question.Text) })];
        return asked.Count > MaxQuestions
            ? throw new TransportException("The host asks too many questions.") { Reason = EndReason.SignInFailed }
            : new HostQuestions(ToPlain(instruction ?? ""), asked, again);
    }

    /// <summary>
    /// Leaves out what does not show, such as the marks that change the direction of the text. A host could
    /// use them to make its words look different from what they are.
    /// </summary>
    private static string ToPlain(string text)
    {
        var plain = new StringBuilder();
        foreach (var rune in text.ReplaceLineEndings("\n").EnumerateRunes())
        {
            var isHidden = Rune.GetUnicodeCategory(rune) is UnicodeCategory.Control or UnicodeCategory.Format or UnicodeCategory.PrivateUse or UnicodeCategory.OtherNotAssigned;
            if (plain.Length < MaxText && (rune.Value is '\n' or '\t' || !isHidden))
            {
                plain.Append(rune.Value == '\t' ? " " : rune.ToString());
            }
        }

        return plain.ToString().Trim();
    }

    /// <summary>Such as "Password:", "Password for admin@switch-1:" and "admin@switch-1's password:".</summary>
    [GeneratedRegex(@"\A(\S+['\u2019]s )?password( for \S+)?\s*:?\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture)]
    private static partial Regex PasswordQuestion();

    /// <summary>Such as "New password:", "Retype new password:" and "Enter new UNIX password:".</summary>
    [GeneratedRegex(@"\bnew\b.*\bpassword\b", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex NewPassword();
}

/// <param name="Text">The question, in the words of the host.</param>
/// <param name="IsVisible">Whether the host allows the answer to show while the user types it.</param>
public sealed record HostQuestion(string Text, bool IsVisible);
