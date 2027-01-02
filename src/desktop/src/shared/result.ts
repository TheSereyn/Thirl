/** What a call returns, because an error's code does not survive `ipcMain.handle`. */
export type Result<T> = { ok: true; value: T } | { ok: false; code: number }

/** Matches ErrorCodes in Thirl.Contracts, apart from the negative ones, which come from the main process. */
export const errorCodes = {
  engineUnavailable: -1,
  agentNotAllowed: -2,
  unknownSession: 1002,
  wrongState: 1003,
  invalidHost: 1004,
  invalidPort: 1005,
  invalidUsername: 1006,
  missingUsername: 1007,
  settingsUnavailable: 1008,
  unexpectedUsername: 1009,
  invalidSerialPort: 1010,
  hostsUnavailable: 1011,
  unknownHost: 1012,
  folderNameTaken: 1013,
  folderTooDeep: 1014,
  folderChanged: 1015,
  passwordInAddress: 1016,
  folderInsideItself: 1017,
  vaultClosed: 1018,
  vaultMissing: 1019,
  vaultAlreadyThere: 1020,
  vaultDamaged: 1021,
  vaultNewer: 1022,
  vaultUnavailable: 1023,
  wrongMasterPassword: 1024,
  masterPasswordTooShort: 1025,
  vaultUnprotected: 1026,
  notEnoughMemory: 1027,
  vaultBusy: 1028,
  vaultFull: 1029,
  passwordNameTaken: 1030,
  unknownPassword: 1031,
  hostChanged: 1032
}
