import type { DocumentPickerAsset } from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { Platform } from 'react-native';

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** A picked file as a form upload. Expo's fetch takes anything with bytes(), but not React Native's {uri}. */
export function fileForm(asset: DocumentPickerAsset): FormData {
  const form = new FormData();
  const part = asset.file ?? { name: asset.name, type: asset.mimeType, bytes: () => new File(asset.uri).bytes() };
  form.append('file', part as Blob);
  return form;
}

/** Offers a downloaded file to the phone: save it, or open it in Excel or Sheets. */
export async function saveFile(name: string, type: string, bytes: ArrayBuffer) {
  if (Platform.OS === 'web') {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes], { type }));
    link.download = name;
    link.click();
    URL.revokeObjectURL(link.href);
    return;
  }
  if (!(await isAvailableAsync())) throw new Error('This phone cannot save or open the file.');
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(new Uint8Array(bytes));
  await shareAsync(file.uri, { mimeType: type, dialogTitle: name });
}
