import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {MemoryRouter} from 'react-router-dom'
import PortalActionDialogs from '../src/components/shared/PortalActionDialogs'
import EntityArchivesCenter from '../src/components/admin/EntityArchivesCenter'
import {requestArchiveDecision} from '../src/utils/portalActionDialogs'
import {registryAPI} from '../src/services/api'
import {useUIStore} from '../src/store/uiStore'
const params=new URL(location.href).searchParams,fr=params.get('lang')==='fr'
useUIStore.getState().setLanguage(fr?'fr':'en');useUIStore.getState().setTheme(params.get('theme')==='dark'?'dark':'light')
function Harness(){
 const [result,setResult]=useState('')
 const archive=async()=>{const reason=await requestArchiveDecision({name:'Alpha Family',kind:'parent',identifier:'QA-PARENT-001'});if(!reason)return;await registryAPI.deleteEntity('parent','qa-parent','orbitId',{confirmation:'ARCHIVER',reason});setResult(fr?'Archivage confirmé':'Archival confirmed')}
 return <MemoryRouter><main style={{padding:16,maxWidth:1280,margin:'0 auto',minWidth:0}}><button type="button" className="btn-primary mb-4" onClick={()=>void archive()}>{fr?'Archiver le parent de test':'Archive sample parent'}</button><output>{result}</output><EntityArchivesCenter/><PortalActionDialogs/></main></MemoryRouter>
}
createRoot(document.getElementById('root')!).render(<Harness/>)
