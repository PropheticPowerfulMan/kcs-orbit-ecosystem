import {create} from 'zustand'
import {persist,createJSONStorage} from 'zustand/middleware'

interface SidebarStore {
  sidebarOpen: boolean
  sidebarCollapsed: boolean
  toggleSidebar: () => void
  setSidebarOpen: (open: boolean) => void
  toggleSidebarCollapse: () => void
}

// Keep the saved preference from earlier Nexus versions without notifying page data stores.
const legacyCollapsed = () => {
  try { return JSON.parse(localStorage.getItem('kcs-ui') || '{}')?.state?.sidebarCollapsed === true }
  catch { return false }
}
// A blocked or full device store must never prevent opening or closing the menu.
const safeStorage = {
  getItem: (key: string) => { try { return localStorage.getItem(key) } catch { return null } },
  setItem: (key: string, value: string) => { try { localStorage.setItem(key,value) } catch { /* Session state remains usable. */ } },
  removeItem: (key: string) => { try { localStorage.removeItem(key) } catch { /* Optional device preference. */ } },
}
export const useSidebarStore = create<SidebarStore>()(persist((set) => ({
  sidebarOpen: false,
  sidebarCollapsed: legacyCollapsed(),
  toggleSidebar: () => set(state => ({sidebarOpen: !state.sidebarOpen})),
  setSidebarOpen: (open) => set(state => state.sidebarOpen === open ? state : {sidebarOpen: open}),
  toggleSidebarCollapse: () => set(state => ({sidebarCollapsed: !state.sidebarCollapsed})),
}), {
  name: 'kcs-nexus-sidebar',
  storage: createJSONStorage(() => safeStorage),
  partialize: state => ({sidebarCollapsed: state.sidebarCollapsed}),
  merge: (saved, current) => {
    const preference = saved as Partial<SidebarStore> | undefined
    return {...current, sidebarCollapsed: typeof preference?.sidebarCollapsed === 'boolean' ? preference.sidebarCollapsed : current.sidebarCollapsed}
  },
}))
