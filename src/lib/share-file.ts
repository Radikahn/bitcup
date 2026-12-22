import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

const exportsFolder = () => new Directory(Paths.cache, 'exports');
let shares = 0;

/** Copies left behind when the app was closed with a share sheet open. */
export function clearExports() {
  try {
    const folder = exportsFolder();
    if (folder.exists) folder.delete();
  } catch {
    // Nothing is waiting on this, and it runs again at the next start.
  }
}
// Screens load when the app starts, before anything can be shared.
clearExports();

/**
 * Hands a file to the share sheet. What gets shared here is private, such as source and build logs, so
 * the copy exists only while the sheet is open. `name` may come from the server and is never a path.
 */
export async function shareFile(name: string, fill: (file: File) => unknown, options?: Sharing.SharingOptions) {
  // A folder each, so that two shares of the same name can't delete each other's file.
  const folder = new Directory(exportsFolder(), String(++shares));
  try {
    folder.create({ idempotent: true, intermediates: true });
    const file = new File(folder, name.slice(name.lastIndexOf('/') + 1).replace(/^\.+/, '') || 'file');
    await fill(file);
    await Sharing.shareAsync(file.uri, options);
  } finally {
    if (folder.exists) folder.delete();
  }
}
