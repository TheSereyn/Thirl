using Thirl.Engine;

ProcessMemory.HideFromOthers();

if (args is not [var dataFolder] || !Path.IsPathFullyQualified(dataFolder))
{
    await Console.Error.WriteLineAsync("Usage: Thirl.Engine <data folder>");
    return 2;
}

// stdout carries the messages, so take it first and send any stray console output to stderr.
await using var input = Console.OpenStandardInput();
await using var output = Console.OpenStandardOutput();
Console.SetOut(Console.Error);

await using var connection = EngineConnection.Open(output, input, dataFolder);

// Completes when the interface closes stdin, so the engine never outlives it.
await connection.Completion;
return 0;
