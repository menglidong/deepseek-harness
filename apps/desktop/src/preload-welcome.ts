import type { AccountView, SignInAttemptId } from '@deepseek-ai/dsh-deepseek-account/types'
/** Localized welcome copy and write-only credential actions. */

import { installLinuxCaption } from './linux-caption.ts'
import { contextBridge, ipcRenderer } from 'electron'
import { applyDesktopProductName, resolveDesktopLocale } from './locale.ts'
import { WELCOME_IPC, type WelcomeApi, type WelcomeNotice, type WelcomeSaveResult } from './welcome-api.ts'

const prefix = '--dsh-welcome-locale='
const localeId = process.argv.find(argument => argument.startsWith(prefix))?.slice(prefix.length)
if (localeId === undefined) throw new Error('desktop welcome: missing window locale')
if (process.platform === 'linux') installLinuxCaption(localeId)
const productNamePrefix = '--dsh-welcome-product-name='
const encodedProductName = process.argv.find(argument => argument.startsWith(productNamePrefix))?.slice(productNamePrefix.length)
let productName: string | undefined
if (encodedProductName !== undefined && encodedProductName !== '') {
  try { productName = decodeURIComponent(encodedProductName) } catch { productName = undefined }
}
const api: WelcomeApi = {
  ...applyDesktopProductName(resolveDesktopLocale(localeId), productName),
  analytics: async (eventName, attributes) => {
    if (await api.analyticsEnabled()) await ipcRenderer.invoke(WELCOME_IPC.analytics, eventName, attributes)
  },
  analyticsEnabled: () => ipcRenderer.invoke(WELCOME_IPC.analyticsEnabled) as Promise<boolean>,
  takeNotice: () => ipcRenderer.invoke(WELCOME_IPC.takeNotice) as Promise<WelcomeNotice | undefined>,
  startSignIn: () => ipcRenderer.invoke(WELCOME_IPC.start) as Promise<AccountView>,
  cancelSignIn: (id: SignInAttemptId) => ipcRenderer.invoke(WELCOME_IPC.cancel, id) as Promise<AccountView>,
  copySignInLink: (id: SignInAttemptId) => ipcRenderer.invoke(WELCOME_IPC.copyLink, id) as Promise<void>,
  onAccountState: (listener) => {
    const receive = (_event: Electron.IpcRendererEvent, state: AccountView): void =>{  listener(state) }
    ipcRenderer.on(WELCOME_IPC.state, receive)
    return () => { ipcRenderer.removeListener(WELCOME_IPC.state, receive) }
  },
  saveApiKey: (value: string) => ipcRenderer.invoke(WELCOME_IPC.saveApiKey, value) as Promise<WelcomeSaveResult>,
  skip: () => ipcRenderer.invoke(WELCOME_IPC.skip) as Promise<void>,
}
contextBridge.exposeInMainWorld('dshWelcome', api)
