import { contextBridge, ipcRenderer } from 'electron';

import { ACCOUNT_CHANNELS } from '@midnite/studio-shared/account';
import { REMOTE_CONFIG_CHANNELS } from '@midnite/studio-shared/remote-config';

import type { AppId } from '../common/catalog';
import { LAUNCHER_CHANNELS, type AppInstallProgress, type InstallProgress, type LauncherBridge } from '../common/bridge';

/** Main passes its version as `--launcher-version=…` (`additionalArguments`) — no sync IPC for one string. */
const versionArg = process.argv.find((arg) => arg.startsWith('--launcher-version='));

const bridge: LauncherBridge = {
  account: {
    get: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.get),
    signIn: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.signIn),
    signUp: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.signUp),
    signOut: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.signOut),
    cancel: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.cancel),
    onChanged: (listener) => {
      const handler = (_event: unknown, account: Parameters<typeof listener>[0]) => listener(account);
      ipcRenderer.on(ACCOUNT_CHANNELS.changed, handler);
      return () => ipcRenderer.removeListener(ACCOUNT_CHANNELS.changed, handler);
    },
  },
  accountExtras: {
    plan: () => ipcRenderer.invoke(LAUNCHER_CHANNELS.accountPlan),
    manage: () => ipcRenderer.invoke(LAUNCHER_CHANNELS.accountManage),
  },
  remoteConfig: {
    get: () => ipcRenderer.invoke(REMOTE_CONFIG_CHANNELS.get),
    onChanged: (listener) => {
      const handler = (_event: unknown, config: Parameters<typeof listener>[0]) => listener(config);
      ipcRenderer.on(REMOTE_CONFIG_CHANNELS.changed, handler);
      return () => ipcRenderer.removeListener(REMOTE_CONFIG_CHANNELS.changed, handler);
    },
  },
  launcherVersion: versionArg?.slice('--launcher-version='.length) ?? '0.0.0',
  platform: { os: process.platform, arch: process.arch },
  studio: {
    status: (options) => ipcRenderer.invoke(LAUNCHER_CHANNELS.studioStatus, options),
    install: () => ipcRenderer.invoke(LAUNCHER_CHANNELS.studioInstall),
    uninstall: () => ipcRenderer.invoke(LAUNCHER_CHANNELS.studioUninstall),
    reveal: () => ipcRenderer.invoke(LAUNCHER_CHANNELS.studioReveal),
    onProgress: (listener) => {
      const handler = (_event: unknown, progress: InstallProgress) => listener(progress);
      ipcRenderer.on(LAUNCHER_CHANNELS.studioProgress, handler);
      return () => ipcRenderer.removeListener(LAUNCHER_CHANNELS.studioProgress, handler);
    },
  },
  apps: {
    open: (id, featureId) => ipcRenderer.invoke(LAUNCHER_CHANNELS.appOpen, { id, featureId }),
    status: (options) => ipcRenderer.invoke(LAUNCHER_CHANNELS.appsStatus, options),
    install: (id) => ipcRenderer.invoke(LAUNCHER_CHANNELS.appInstall, { id }),
    uninstall: (id) => ipcRenderer.invoke(LAUNCHER_CHANNELS.appUninstall, { id }),
    onProgress: (listener) => {
      const handler = (_event: unknown, event: AppInstallProgress) => listener(event);
      ipcRenderer.on(LAUNCHER_CHANNELS.appProgress, handler);
      return () => ipcRenderer.removeListener(LAUNCHER_CHANNELS.appProgress, handler);
    },
    onShow: (listener) => {
      const handler = (_event: unknown, id: AppId) => listener(id);
      ipcRenderer.on(LAUNCHER_CHANNELS.appShow, handler);
      return () => ipcRenderer.removeListener(LAUNCHER_CHANNELS.appShow, handler);
    },
    takePending: () => ipcRenderer.invoke(LAUNCHER_CHANNELS.appPending),
  },
  self: {
    status: (options) => ipcRenderer.invoke(LAUNCHER_CHANNELS.selfStatus, options),
    update: () => ipcRenderer.invoke(LAUNCHER_CHANNELS.selfUpdate),
    onFailed: (listener) => {
      const handler = (_event: unknown, message: string) => listener(message);
      ipcRenderer.on(LAUNCHER_CHANNELS.selfUpdateFailed, handler);
      return () => ipcRenderer.removeListener(LAUNCHER_CHANNELS.selfUpdateFailed, handler);
    },
  },
  links: {
    open: (link) => ipcRenderer.invoke(LAUNCHER_CHANNELS.linkOpen, link),
  },
  changelog: {
    latest: (app) => ipcRenderer.invoke(LAUNCHER_CHANNELS.changelogLatest, { app }),
    openFull: (app) => ipcRenderer.invoke(LAUNCHER_CHANNELS.changelogOpen, { app }),
    get: () => ipcRenderer.invoke(LAUNCHER_CHANNELS.changelogGet),
  },
  privacy: {
    get: () => ipcRenderer.invoke(LAUNCHER_CHANNELS.privacyGet),
    set: (next) => ipcRenderer.invoke(LAUNCHER_CHANNELS.privacySet, next),
  },
  theme: {
    set: (source) => ipcRenderer.send(LAUNCHER_CHANNELS.themeSet, source),
  },
  banners: {
    dismissed: () => ipcRenderer.invoke(LAUNCHER_CHANNELS.bannersDismissed),
    dismiss: (id) => ipcRenderer.invoke(LAUNCHER_CHANNELS.bannersDismiss, id),
    onChanged: (listener) => {
      const handler = (_event: unknown, dismissed: string[]) => listener(dismissed);
      ipcRenderer.on(LAUNCHER_CHANNELS.bannersChanged, handler);
      return () => ipcRenderer.removeListener(LAUNCHER_CHANNELS.bannersChanged, handler);
    },
    openHref: (href) => ipcRenderer.invoke(LAUNCHER_CHANNELS.bannersOpenHref, href),
  },
};

contextBridge.exposeInMainWorld('midniteLauncher', bridge);
