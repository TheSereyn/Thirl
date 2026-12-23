using Thirl.Sessions;

namespace Thirl.Engine;

/// <summary>The file <c>known_hosts</c> in Thirl's data folder.</summary>
internal sealed class TrustedHostsFile(string dataFolder) : ITrustedHostsFile
{
    private readonly PrivateTextFile _file = new(dataFolder, "known_hosts");

    public async Task<string> ReadAsync(CancellationToken cancellationToken)
    {
        return await _file.ReadAsync(cancellationToken) ?? "";
    }

    public Task ChangeAsync(Func<string, string?> change, CancellationToken cancellationToken)
    {
        return _file.ChangeAsync(text => change(text ?? ""), cancellationToken);
    }
}
