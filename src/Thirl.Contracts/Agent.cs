namespace Thirl.Contracts;

/// <summary>Signs in with the SSH agent of the user. The file <c>hosts.json</c> has it in this form as well.</summary>
/// <param name="Key">The fingerprint of the one key to use, such as <c>SHA256:…</c>, or null for any key that the agent has.</param>
public sealed record AgentChoiceInfo(string? Key = null);

/// <param name="Fingerprint">Of the public key, such as <c>SHA256:…</c>.</param>
/// <param name="Type">Such as <c>ssh-ed25519</c>.</param>
/// <param name="Comment">What the user calls it. Can be empty.</param>
public sealed record AgentKeyInfo(string Fingerprint, string Type, string Comment);

/// <param name="IsRunning">Whether an SSH agent answered.</param>
/// <param name="Keys">The keys that it has and that Thirl can use.</param>
public sealed record ListAgentKeysResponse(bool IsRunning, IReadOnlyList<AgentKeyInfo> Keys);
