using Thirl.Engine;

// stdout carries the messages, so take it first and send any stray console output to stderr.
await using var input = Console.OpenStandardInput();
await using var output = Console.OpenStandardOutput();
Console.SetOut(Console.Error);

using var connection = EngineConnection.Create(output, input, new EngineApi());
connection.StartListening();

// Completes when the interface closes stdin, so the engine never outlives it.
await connection.Completion;
