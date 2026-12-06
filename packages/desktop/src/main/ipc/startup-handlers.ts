import type { LedgerService } from '@midnite/studio-feature-ledger/main';
import { createInvestorPorts, createStartupLedgerPort, startupModuleMain } from '@midnite/studio-module-startup/main';
import type { FeatureMainContext } from '@midnite/studio-runtime';
import { app, BrowserWindow, clipboard, dialog, ipcMain, shell, type OpenDialogOptions, type SaveDialogOptions } from 'electron';

import { defaultLogger } from '../log';
import { broadcastToAllWindows } from '../window-manager';
import { handle, handleBare, handleSend } from './handle';

/**
 * Studio's mount of the Startup module's main half: the one `startup` channel over a workspace under Studio's own
 * `<userData>/startup` (Settings ▸ Features ▸ Startup's "Delete this feature's data" removes it), its invoices posting
 * into the books Studio's Books view opens (`books`, the ledger service `registerLedgerHandlers` built), and the
 * native pieces Midnite Startup's host hands it: the invoice PDF printer, the save and open dialogs, the investor
 * update's model runner. Startup's MCP tools are not served here — they stay on Midnite Startup's own socket.
 *
 * Registered through Studio's `handle`, so the feature gate refuses the channel while Startup is switched off.
 */
export function registerStartupHandlers(
  books: LedgerService,
  getWindow: () => BrowserWindow | null,
  /** Boot's one login-shell PATH merge: awaited before the investor runner's first agent probe, never started twice. */
  loginShellReady: Promise<unknown>,
): void {
  const ctx: FeatureMainContext = {
    ipc: { handle, handleBare, send: handleSend },
    emit: broadcastToAllWindows,
    trashItem: (path) => shell.trashItem(path),
  };
  const save = async (options: SaveDialogOptions): Promise<string | null> => {
    const win = getWindow();
    const result = win && !win.isDestroyed() ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    return result.canceled ? null : (result.filePath ?? null);
  };
  const open = async (options: OpenDialogOptions): Promise<string | null> => {
    const win = getWindow();
    const result = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  };
  startupModuleMain.register(ctx, {
    electron: {
      ipcMain,
      trashItem: (path) => shell.trashItem(path),
      send: broadcastToAllWindows,
      userData: app.getPath('userData'),
      warn: (message) => defaultLogger.warn(message),
      pickContractFile: () => open({ properties: ['openFile'], filters: [{ name: 'Contracts', extensions: ['pdf', 'docx', 'png', 'jpg', 'jpeg'] }] }),
      openPath: (path) => shell.openPath(path),
    },
    ledger: createStartupLedgerPort(books),
    csv: { saveCsv: (defaultName) => save({ defaultPath: defaultName, filters: [{ name: 'CSV', extensions: ['csv'] }] }) },
    pdf: {
      printToPdf,
      savePdf: (defaultName) => save({ defaultPath: defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }] }),
    },
    investor: {
      ...createInvestorPorts({ ready: loginShellReady }),
      mail: { openExternal: (url) => shell.openExternal(url), writeClipboard: (text) => clipboard.writeText(text) },
      saveMarkdown: (defaultName) => save({ defaultPath: defaultName, filters: [{ name: 'Markdown', extensions: ['md'] }] }),
    },
  });
}

/** A hidden, script-less window prints an invoice's standalone HTML: the page cannot run code, whatever a customer's name says. */
async function printToPdf(htmlFile: string): Promise<Buffer> {
  const printer = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, javascript: false, contextIsolation: true, nodeIntegration: false },
  });
  try {
    await printer.loadFile(htmlFile);
    return await printer.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
  } finally {
    printer.destroy();
  }
}
