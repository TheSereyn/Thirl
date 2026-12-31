import { createContext, useContext, useEffect } from 'react'

/** Keeps the dialog around it open, or lets it close again. */
export const HoldDialog = createContext<(isHeld: boolean) => void>(() => {})

/** Keeps the dialog open while something goes on whose result the user has to see. */
export function useHoldDialog(isHeld: boolean): void {
  const hold = useContext(HoldDialog)
  useEffect(() => {
    if (!isHeld) return
    hold(true)
    return () => hold(false)
  }, [hold, isHeld])
}
