using Thirl.Hosts;
using Thirl.Sessions;
using Thirl.Vault;

namespace Thirl.Engine;

/// <summary>
/// Saves hosts together with their passwords. The password goes into the vault first, so that the list never points
/// to one that was not saved.
/// </summary>
internal sealed class HostPasswords(HostListFile hosts, PasswordVault vault)
{
    /// <summary>Saves a host, and a password for it when there is one. For the other exceptions see <see cref="HostListFile.ChangeAsync"/>.</summary>
    /// <exception cref="VaultException">The password was not saved, and so the host was not either.</exception>
    public Task<HostList> AddAsync(HostDetails details, string? newPassword, CancellationToken cancellationToken)
    {
        return WithPasswordAsync(details, newPassword, saved => hosts.ChangeAsync(list => list.Add(saved), cancellationToken, startAgain: true), cancellationToken);
    }

    /// <summary>
    /// Changes a host, and gives it a new password when there is one. A saved password that it keeps may also go to the new
    /// address, when the vault is open.
    /// </summary>
    /// <exception cref="VaultException">The password was not saved, and so the host was not changed.</exception>
    /// <exception cref="ArgumentException">The password in the details is not the one that the host has.</exception>
    public async Task<HostList> ChangeAsync(string id, HostDetails details, string? newPassword, CancellationToken cancellationToken)
    {
        HostDetails? before = null;
        var changed = await WithPasswordAsync(
            details,
            newPassword,
            saved => hosts.ChangeAsync(
                list =>
                {
                    before = list.Hosts.FirstOrDefault(host => host.Id == id)?.Details;
                    return details.PasswordId is not null && before is not null && before.PasswordId != details.PasswordId
                        ? throw new ArgumentException("The host does not have this password.", nameof(details))
                        : list.Change(id, saved);
                },
                cancellationToken),
            cancellationToken);
        if (newPassword is null)
        {
            await FollowAddressAsync(before, details, cancellationToken);
        }

        return changed;
    }

    private async Task<HostList> WithPasswordAsync(HostDetails details, string? newPassword, Func<HostDetails, Task<HostList>> saveAsync, CancellationToken cancellationToken)
    {
        if (newPassword is null)
        {
            return await saveAsync(details);
        }

        var host = details.Place ?? throw new ArgumentException("Only an SSH host has a saved password.", nameof(details));
        using var password = Secret.Of(newPassword);
        var id = await vault.AddAsync(details.Address, password, host, cancellationToken);
        try
        {
            return await saveAsync(details.WithPassword(id));
        }
        catch
        {
            await DeleteUnusedAsync(id);
            throw;
        }
    }

    private async Task FollowAddressAsync(HostDetails? before, HostDetails after, CancellationToken cancellationToken)
    {
        if (after.PasswordId is not { } id || before?.Place is not { } from || after.Place is not { } to || from == to)
        {
            return;
        }

        try
        {
            await vault.MoveHostAsync(id, from, to, cancellationToken);
        }
        catch (VaultException error)
        {
            // The host is saved. Its password then does not go to the new address, and the user is told so at the sign-in.
            Report($"A saved password was not allowed for a new address: {error.Message}");
        }
    }

    private async Task DeleteUnusedAsync(string id)
    {
        try
        {
            await vault.DeleteAsync(id, CancellationToken.None);
        }
        catch (VaultException error)
        {
            // It stays in the vault, where it does no harm.
            Report($"An unused password was not deleted: {error.Message}");
        }
    }

    private static void Report(string message)
    {
        Console.Error.WriteLine(message);
    }
}
