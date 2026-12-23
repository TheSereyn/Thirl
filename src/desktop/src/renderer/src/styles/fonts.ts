/**
 * Loads the fonts that come with the app. A terminal measures its columns once, when it opens, so its font
 * has to be there by then. A file that cannot be read is no reason not to start.
 */
export async function loadFonts(): Promise<void> {
  const loading = await Promise.allSettled([...document.fonts].map((font) => font.load()))
  for (const result of loading) {
    if (result.status === 'rejected') console.error('A font was not loaded:', result.reason)
  }
}
