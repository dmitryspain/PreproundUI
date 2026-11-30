import { DOCUMENT } from '@angular/common';
import { InjectionToken, inject } from '@angular/core';

/** Saves a file on the device. A seam because jsdom has no `URL.createObjectURL`. */
export interface FileDownload {
  save(fileName: string, content: string, type: string): void;
}

/** The only way the app hands a file to the browser. */
export const FILE_DOWNLOAD = new InjectionToken<FileDownload>('FILE_DOWNLOAD', {
  providedIn: 'root',
  factory: () => {
    const doc = inject(DOCUMENT);
    return {
      save(fileName, content, type) {
        const url = URL.createObjectURL(new Blob([content], { type }));
        const link = doc.createElement('a');
        link.href = url;
        link.download = fileName;
        doc.body.appendChild(link);
        link.click();
        link.remove();
        // After the click has started the download; revoking at once can cancel it in some browsers.
        setTimeout(() => URL.revokeObjectURL(url));
      },
    };
  },
});
