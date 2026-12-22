namespace Thirl.Sessions;

/// <summary>The size of the terminal, in characters.</summary>
public readonly record struct TerminalSize
{
    private const int Max = 10_000;

    public TerminalSize(int columns, int rows)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(columns, 1);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(columns, Max);
        ArgumentOutOfRangeException.ThrowIfLessThan(rows, 1);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(rows, Max);
        Columns = columns;
        Rows = rows;
    }

    public int Columns { get; }

    public int Rows { get; }
}
