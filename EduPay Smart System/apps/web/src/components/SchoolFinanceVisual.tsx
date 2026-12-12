import { BookOpen, GraduationCap, Landmark, ReceiptText, ShieldCheck, WalletCards } from "lucide-react";
import "./school-finance-visual.css";
import {schoolBranding} from "../config/branding";

/** Decorative school-finance composition: no fabricated institutional figures. */
export function SchoolFinanceVisual({language}:{language:"fr"|"en"}) {
 const L=(fr:string,en:string)=>language==="fr"?fr:en;
 return <div className="ep-finance-art" aria-hidden="true">
  <div className="ep-finance-art-grid" />
  <div className="ep-finance-art-orbit ep-finance-art-orbit-one" /><div className="ep-finance-art-orbit ep-finance-art-orbit-two" />
  <div className="ep-finance-art-institution"><Landmark size={52} strokeWidth={1.2}/><span>{schoolBranding.schoolName.toUpperCase()}</span></div>
  <div className="ep-finance-art-ledger">
   <div className="ep-finance-art-ledger-top"><span><GraduationCap size={23}/>{L("Financement scolaire", "School finance")}</span><ShieldCheck size={21}/></div>
   <div className="ep-finance-art-columns"><span>{L("Scolarité", "Tuition")}</span><span>{L("Suivi", "Tracking")}</span></div>
   {[BookOpen, WalletCards, ReceiptText].map((Icon,index)=><div className="ep-finance-art-entry" key={index}><Icon size={20}/><div><i/><i/></div><b/><b/></div>)}
   <div className="ep-finance-art-ledger-bottom"><span>{L("Clarté · Confiance · Responsabilité", "Clarity · Trust · Accountability")}</span><span>✓</span></div>
  </div>
  <div className="ep-finance-art-receipt"><ReceiptText size={23}/><span>{L("Reçus officiels", "Official receipts")}</span><i/><i/><div className="ep-finance-art-seal"><ShieldCheck size={25}/></div></div>
  <div className="ep-finance-art-wallet"><WalletCards size={26}/><div><small>{schoolBranding.appName}</small><strong>{L("Paiements scolaires", "School payments")}</strong></div></div>
 </div>;
}
