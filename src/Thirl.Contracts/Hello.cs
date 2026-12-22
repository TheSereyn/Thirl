namespace Thirl.Contracts;

public sealed record HelloRequest(int ProtocolVersion);

public sealed record HelloResponse(int ProtocolVersion, string EngineVersion);
