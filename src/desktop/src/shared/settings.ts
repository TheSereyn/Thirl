/** What Thirl remembers about how the user wants it. */
export interface Settings {
  /** Lets a screen reader read what the terminal shows. */
  screenReaderMode: boolean
}

export interface StoredSettings {
  settings: Settings
  /** The file with the settings is damaged or cannot be opened, so these are the defaults. */
  isUnreadable: boolean
}
