/**
 * Gives memory back that nobody will read again. With many sessions open, the garbage collector would let
 * hundreds of megabytes of printed output pile up first.
 */
export function freeMemoryOf(data: Uint8Array): void {
  if (data.buffer instanceof ArrayBuffer) data.buffer.transfer(0)
}
