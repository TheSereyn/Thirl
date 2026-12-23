using Thirl.Engine.Tests;
using TUnit.Core.Interfaces;

[assembly: ParallelLimiter<ParallelLimit>]

namespace Thirl.Engine.Tests;

/// <summary>Many tests start a server and an engine. All at once, they would only wait for each other.</summary>
public sealed record ParallelLimit : IParallelLimit
{
    public int Limit => 2 * Environment.ProcessorCount;
}
