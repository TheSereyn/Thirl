using Thirl.Hosts;
using Thirl.Sessions;
using Thirl.Vault;

namespace Thirl.Engine;

/// <summary>A password to save with a host.</summary>
/// <param name="Text">The password.</param>
/// <param name="Name">What the user calls it, or null to call it after the address.</param>
internal sealed record NewPassword(string Text, string? Name)
{
    /// <summary>Leaves the password out, so that no log can hold it.</summary>
    public override string ToString()
    {
        return nameof(NewPassword);
    }
}

/// <summary>
/// Saves hosts together with their passwords. The vault changes first, so that the list never points to a password that
/// was not saved, or that may not go to the host.
/// </summary>
internal sealed class HostPasswords(HostListFile hosts, PasswordVault vault)
{
    /// <summary>Saves a host, with a new password or one that the user chose for it. For the other exceptions see <see cref="HostListFile.ChangeAsync"/>.</summary>
    /// <exception cref="VaultException">The vault was not changed, and so the host was not saved either.</exception>
    public async Task<HostList> AddAsync(HostDetails details, NewPassword? newPassword, CancellationToken cancellationToken)
    {
        if (newPassword is null)
        {
            await AllowAsync(details, cancellationToken);
        }

        return await WithPasswordAsync(details, newPassword, saved => hosts.ChangeAsync(list => list.Add(saved), cancellationToken, startAgain: true), cancellationToken);
    }

    /// <summary>
    /// Changes a host, with a new password or another one that the user chose for it. A saved password that it keeps may
    /// also go to the new address, when the vault is open.
    /// </summary>
    /// <exception cref="VaultException">The vault was not changed, and so the host was not either.</exception>
    /// <exception cref="ArgumentException">Something else gave the host another password in the meantime.</exception>
    public async Task<HostList> ChangeAsync(string id, HostDetails details, NewPassword? newPassword, CancellationToken cancellationToken)
    {
        var isChosen = newPassword is null && details.PasswordId is not null && await PasswordOfAsync(id, cancellationToken) != details.PasswordId;
        if (isChosen)
        {
            await AllowAsync(details, cancellationToken);
        }

        HostDetails? before = null;
        var changed = await WithPasswordAsync(
            details,
            newPassword,
            saved => hosts.ChangeAsync(
                list =>
                {
                    before = list.Hosts.FirstOrDefault(host => host.Id == id)?.Details;
                    return !isChosen && details.PasswordId is not null && before is not null && before.PasswordId != details.PasswordId
                        ? throw new ArgumentException("The host does not have this password.", nameof(details))
                        : list.Change(id, saved);
                },
                cancellationToken),
            cancellationToken);
        if (newPassword is null && !isChosen)
        {
            await FollowAddressAsync(before, details, cancellationToken);
        }

        return changed;
    }

    /// <summary>The saved password that a host has now.</summary>
    /// <exception cref="KeyNotFoundException">There is no such host.</exception>
    private async Task<string?> PasswordOfAsync(string id, CancellationToken cancellationToken)
    {
        var (list, _, _) = await hosts.ReadAsync(cancellationToken);
        var host = list.Hosts.FirstOrDefault(host => host.Id == id) ?? throw new KeyNotFoundException("There is no such host.");
        return host.Details.PasswordId;
    }

    /// <summary>Lets the password in the details go to the host in them.</summary>
    private async Task AllowAsync(HostDetails details, CancellationToken cancellationToken)
    {
        if (details is { PasswordId: { } id, Place: { } host })
        {
            await vault.AllowHostAsync(id, host, cancellationToken);
        }
    }

    private async Task<HostList> WithPasswordAsync(HostDetails details, NewPassword? newPassword, Func<HostDetails, Task<HostList>> saveAsync, CancellationToken cancellationToken)
    {
        if (newPassword is null)
        {
            return await saveAsync(details);
        }

        var host = details.Place ?? throw new ArgumentException("Only an SSH host has a saved password.", nameof(details));
        using var password = Secret.Of(newPassword.Text);
        var id = await vault.AddAsync(newPassword.Name ?? details.Address, password, host, cancellationToken, keepsName: newPassword.Name is not null);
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
