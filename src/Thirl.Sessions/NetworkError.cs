using System.Net.Sockets;

namespace Thirl.Sessions;

/// <summary>What the system says when it cannot connect, as a reason for the user.</summary>
public static class NetworkError
{
    public static EndReason ReasonOf(SocketError error)
    {
        return error switch
        {
            SocketError.HostNotFound or SocketError.NoData or SocketError.TryAgain or SocketError.NoRecovery => EndReason.NameNotFound,
            SocketError.ConnectionRefused => EndReason.Refused,
            SocketError.TimedOut or SocketError.HostUnreachable or SocketError.HostDown => EndReason.NoAnswer,

            // The ways in which this computer says that nothing leads to the address.
            SocketError.NetworkUnreachable or SocketError.NetworkDown or SocketError.AddressNotAvailable
                or SocketError.AddressFamilyNotSupported or SocketError.AccessDenied or SocketError.InvalidArgument => EndReason.NoAnswer,
            _ => EndReason.Failed,
        };
    }
}
