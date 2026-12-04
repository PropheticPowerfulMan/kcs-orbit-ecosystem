import type {ReactNode} from 'react'
import {ChevronLeft,ChevronRight} from 'lucide-react'
import {useSidebarStore} from '@/store/sidebarStore'
import {useUIStore} from '@/store/uiStore'

// Keep content mounted: only the frame, spacer and toggle subscribe to width changes.
export function SidebarFrame({children}:{children:ReactNode}) {
  const collapsed=useSidebarStore(state=>state.sidebarCollapsed)
  return <aside id="nexus-desktop-sidebar" data-nexus-sidebar="desktop" data-collapsed={collapsed} style={{width:collapsed?80:272}} className="nexus-sidebar-rail nexus-glass-rail fixed inset-y-0 left-0 z-40 hidden h-dvh flex-col overflow-hidden border-r lg:flex">{children}</aside>
}
export function SidebarSpacer() {
  const collapsed=useSidebarStore(state=>state.sidebarCollapsed)
  return <div data-nexus-sidebar-spacer style={{width:collapsed?80:272}} className="hidden shrink-0 lg:block" aria-hidden="true"/>
}
export function SidebarCollapseButton() {
  const collapsed=useSidebarStore(state=>state.sidebarCollapsed)
  const toggle=useSidebarStore(state=>state.toggleSidebarCollapse)
  const fr=useUIStore(state=>state.language)==='fr'
  return <button type="button" data-kcs-no-processing="true" data-nexus-sidebar-collapse aria-controls="nexus-desktop-sidebar" aria-expanded={!collapsed} aria-label={collapsed?(fr?'Déployer le menu':'Expand menu'):(fr?'Réduire le menu':'Collapse menu')} onClick={toggle} className="absolute top-1/2 -right-3 transform -translate-y-1/2 w-6 h-6 bg-white dark:bg-kcs-blue-800 border border-gray-200 dark:border-kcs-blue-700 rounded-full flex items-center justify-center text-gray-500 dark:text-gray-400 hover:text-kcs-blue-600 dark:hover:text-kcs-blue-300 transition-colors duration-100 shadow-sm z-10">{collapsed?<ChevronRight size={12}/>:<ChevronLeft size={12}/>}</button>
}
