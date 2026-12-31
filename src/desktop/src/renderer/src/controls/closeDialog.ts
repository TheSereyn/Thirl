import { createContext } from 'react'

/** Closes the dialog around a component, and gives the focus back to where it was. */
export const CloseDialog = createContext<() => void>(() => {})
