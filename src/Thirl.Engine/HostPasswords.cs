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

    /// <summary>Puts the password that a user typed in the place of the saved one that a host refused, for all hosts that use that.</summary>
    /// <param name="id">The host.</param>
    /// <param name="address">Where the new one was accepted.</param>
    /// <param name="password">The new one.</param>
    /// <param name="refused">The saved one that the host refused.</param>
    /// <param name="cancellationToken">Stops the wait for the files.</param>
    /// <returns>The hosts, and the saved password that has it now.</returns>
    /// <exception cref="VaultException">Nothing was saved.</exception>
    /// <exception cref="HostChangedException">Likewise, because the host or its password is not what the user saw when they typed it.</exception>
    /// <exception cref="KeyNotFoundException">There is no such host.</exception>
    public async Task<(HostList Hosts, string PasswordId)> UpdateAsync(string id, HostAddress address, Secret password, SavedPasswordVersion? refused, CancellationToken cancellationToken)
    {
        var list = (await hosts.ReadAsync(cancellationToken)).List;
        var details = Find(list, id);
        if (refused is null || details.PasswordId != refused.Id || !IsAt(details, address))
        {
            throw new HostChangedException();
        }

        return await vault.UpdateAsync(refused, password, cancellationToken) ? (list, refused.Id) : throw new HostChangedException();
    }

    /// <summary>Saves the password that a user typed for a saved host, which gets it. Until then it has none, or one that is not in the vault or that the host refused.</summary>
    /// <param name="id">The host.</param>
    /// <param name="address">Where the password was accepted.</param>
    /// <param name="password">The password.</param>
    /// <param name="refused">The saved one that the host refused, if there is one.</param>
    /// <param name="cancellationToken">Stops the wait for the files.</param>
    /// <returns>The hosts, and the saved password that has it now.</returns>
    /// <exception cref="VaultException">Nothing was saved.</exception>
    /// <exception cref="HostChangedException">Likewise, because the host is not what the user saw when they typed it.</exception>
    /// <exception cref="KeyNotFoundException">There is no such host.</exception>
    public async Task<(HostList Hosts, string PasswordId)> SaveTypedAsync(string id, HostAddress address, Secret password, SavedPasswordVersion? refused, CancellationToken cancellationToken)
    {
        var details = Find((await hosts.ReadAsync(cancellationToken)).List, id);
        var known = await vault.ListAsync(cancellationToken);
        if (!IsAt(details, address) || (details.PasswordId != refused?.Id && known.Any(saved => saved.Id == details.PasswordId)))
        {
            throw new HostChangedException();
        }

        var changed = await WithNewPasswordAsync(
            details,
            details.Address,
            password,
            keepsName: false,
            saved => hosts.ChangeAsync(
                list =>
                {
                    var now = Find(list, id);
                    return now.Address == details.Address && now.PasswordId == details.PasswordId
                        ? list.Change(id, now.WithPassword(saved.PasswordId!)) // It was just given one.
                        : throw new HostChangedException();
                },
                cancellationToken),
            cancellationToken);
        return (changed, Find(changed, id).PasswordId!); // It was just given one.
    }

    /// <summary>Deletes a saved password. The hosts that use it have none after that, so Thirl asks each time.</summary>
    /// <param name="passwordId">Which one.</param>
    /// <param name="users">How many hosts the user was told that use it, or null when the list could not be read.</param>
    /// <param name="cancellationToken">Stops the wait for the files, until the password is gone.</param>
    /// <exception cref="VaultException">Nothing was deleted.</exception>
    /// <exception cref="HostChangedException">Likewise, because another number of hosts uses it.</exception>
    /// <exception cref="IOException">It is deleted, but the hosts still refer to it. Thirl then says at the sign-in that it is not in the vault, and asks.</exception>
    /// <exception cref="UnauthorizedAccessException">Likewise.</exception>
    /// <exception cref="FormatException">Likewise, because the list of hosts is damaged.</exception>
    public async Task<HostList> DeleteAsync(string passwordId, int? users, CancellationToken cancellationToken)
    {
        if (users is not null && users != (await hosts.ReadAsync(cancellationToken)).List.Hosts.Count(host => host.Details.PasswordId == passwordId))
        {
            throw new HostChangedException();
        }

        await vault.DeleteAsync(passwordId, cancellationToken);

        // The password is gone, so nothing may stop this any more.
        return await hosts.ChangeAsync(list => list.WithoutPassword(passwordId), CancellationToken.None);
    }

    /// <summary>Whether a session with that address can be one of this host. Its own address can lack the username.</summary>
    private static bool IsAt(HostDetails details, HostAddress address)
    {
        _ = HostAddress.Parse(details.Address, out var own);
        return details.Place == address.Place && (own is null || own == address);
    }

    private static HostDetails Find(HostList list, string id)
    {
        return list.Hosts.FirstOrDefault(host => host.Id == id)?.Details ?? throw new KeyNotFoundException("There is no such host.");
    }

    /// <summary>The saved password that a host has now.</summary>
    /// <exception cref="KeyNotFoundException">There is no such host.</exception>
    private async Task<string?> PasswordOfAsync(string id, CancellationToken cancellationToken)
    {
        return Find((await hosts.ReadAsync(cancellationToken)).List, id).PasswordId;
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

        using var password = Secret.Of(newPassword.Text);
        return await WithNewPasswordAsync(details, newPassword.Name ?? details.Address, password, keepsName: newPassword.Name is not null, saveAsync, cancellationToken);
    }

    private async Task<HostList> WithNewPasswordAsync(HostDetails details, string name, Secret password, bool keepsName, Func<HostDetails, Task<HostList>> saveAsync, CancellationToken cancellationToken)
    {
        var host = details.Place ?? throw new ArgumentException("Only an SSH host has a saved password.", nameof(details));
        var id = await vault.AddAsync(name, password, host, cancellationToken, keepsName);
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
