
import {useState} from 'react';
import {BASE,Button,Icon,Modal,useApp} from './core';
export function InstallApplication({promptReady,onInstall}:any){
 const{t}=useApp(),[help,setHelp]=useState(false),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false);
 const address=new URL(BASE,location.origin).href;
 async function install(){
  if(!promptReady){setHelp(true);return}
  setBusy(true);try{await onInstall()}catch{setHelp(true)}finally{setBusy(false)}
 }
 return <><Button type="button" icon={busy?'LoaderCircle':'Download'} disabled={busy} onClick={install}>{busy?t('Preparing installation…','Préparation de l’installation…'):t('Install Orbit Sentinel','Installer Orbit Sentinel')}</Button>
 {help&&<Modal title={t('Install Orbit Sentinel · Assets','Installer Orbit Sentinel · Patrimoine')} onClose={()=>setHelp(false)}>
 <div className="install-identity"><img src={BASE+'icons/patrimoine-192.png'} alt="Orbit Sentinel Patrimoine"/><div><strong>KCS Orbit Sentinel</strong><p>{t('Your dedicated school Assets application.','Votre application dédiée au patrimoine de l’école.')}</p></div></div>
 <p>{t('Open this address in Chrome or Edge, then choose Install Orbit Sentinel in the browser menu or the install icon beside the address.','Ouvrez cette adresse dans Chrome ou Edge, puis choisissez Installer Orbit Sentinel dans le menu du navigateur ou l’icône d’installation près de l’adresse.')}</p>
 <div className="notice"><Icon name="ArrowUpRight"/>{t('If you are currently using the Nexus application, copy this address and open it in your browser to install the separate Assets application.','Si vous utilisez actuellement l’application Nexus, copiez cette adresse et ouvrez-la dans votre navigateur pour installer l’application Patrimoine distincte.')}</div>
 <code className="install-address">{address}</code><div className="install-actions"><Button type="button" icon={copied?'Check':'FileText'} onClick={async()=>{try{await navigator.clipboard.writeText(address);setCopied(true)}catch{setCopied(false)}}}>{copied?t('Address copied','Adresse copiée'):t('Copy the address','Copier l’adresse')}</Button><a className="button primary" href={address+'?install=1'} target="_blank" rel="noopener noreferrer"><Icon name="ArrowUpRight" size={16}/>{t('Open installation page','Ouvrir la page d’installation')}</a></div>
 <p className="muted">{t('On iPhone or iPad: Safari → Share → Add to Home Screen. Access remains reserved for the Super Administrator and dedicated Assets manager.','Sur iPhone ou iPad : Safari → Partager → Sur l’écran d’accueil. L’accès reste réservé au Superadministrateur et au gestionnaire du patrimoine dédié.')}</p>
 </Modal>}</>;
}
