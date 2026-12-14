from pathlib import Path
import json, html, math
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor, Color, white
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.lib.utils import ImageReader
from PIL import Image

OUT=Path('/documents'); SHOTS=Path('/out'); SRC=Path('/source')
OUT.mkdir(exist_ok=True)
W,H=595.276,841.89
NAVY=HexColor('#14283d'); INK=HexColor('#20394b'); GOLD=HexColor('#cbb176'); TEAL=HexColor('#287b7e'); SOFT=HexColor('#f2f3ed'); MUTED=HexColor('#587080')
LOGO=SRC/'backend/assets/kcs-logo.jpg'
FONTS=next(Path('/usr/share/fonts').rglob('DejaVuSans.ttf')).parent
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
pdfmetrics.registerFont(TTFont('Body',str(FONTS/'DejaVuSans.ttf')))
pdfmetrics.registerFont(TTFont('Bold',str(FONTS/'DejaVuSans-Bold.ttf')))
pdfmetrics.registerFont(TTFont('Display',str(FONTS/'DejaVuSerif.ttf')))
STYLE=ParagraphStyle('body',fontName='Body',fontSize=9.2,leading=14,textColor=INK,spaceAfter=6)

def text(c,t,x,y,width,size=9.2,color=INK,bold=False):
    st=ParagraphStyle('t',parent=STYLE,fontSize=size,leading=size*1.48,textColor=color,fontName='Bold' if bold else 'Body')
    p=Paragraph(t,st); pw,ph=p.wrap(width,1000)
    if y-ph<65: raise ValueError('Page overflow: '+t[:90])
    p.drawOn(c,x,y-ph); return y-ph-7

def image(c,name,x,y,width,height):
    p=SHOTS/name
    im=Image.open(p); iw,ih=im.size; scale=min(width/iw,height/ih)
    ww,hh=iw*scale,ih*scale
    c.setFillColor(white);c.roundRect(x-3,y-height-3,width+6,height+6,7,fill=1,stroke=0)
    c.drawImage(str(p),x+(width-ww)/2,y-hh,width=ww,height=hh,mask='auto')

def chrome(c,title,n,total,lang):
    c.setFillColor(SOFT);c.rect(0,0,W,H,fill=1,stroke=0)
    c.saveState();c.setFillAlpha(.035);c.drawImage(str(LOGO),(W-290)/2,(H-290)/2,290,290,mask='auto');c.restoreState()
    c.setFillColor(NAVY);c.rect(0,H-74,W,74,fill=1,stroke=0)
    c.saveState();clip=c.beginPath();clip.circle(54.5,H-39.5,22);c.clipPath(clip,stroke=0,fill=0)
    c.drawImage(str(LOGO),33,H-61,43,43,mask='auto');c.restoreState()
    c.setFillColor(GOLD);c.setFont('Bold',9);c.drawString(87,H-29,'KINSHASA CHRISTIAN SCHOOL')
    c.setFillColor(white);c.setFont('Body',8);c.drawString(87,H-46,'KCS ORBIT SENTINEL | ASSET MANAGEMENT')
    c.setStrokeColor(GOLD);c.line(33,53,W-33,53)
    c.setFillColor(MUTED);c.setFont('Body',7);c.drawString(33,39,'PRODUCTION 0.6 | 14 DEC 2026 | '+title)
    c.drawRightString(W-33,39,str(n)+' / '+str(total)+' | '+lang.upper())
    c.setFont('Body',6.6);c.drawString(33,27,'kinshasachristianschool.org | Protect. Track. Preserve.')

def heading(c,kicker,title):
    c.setFillColor(TEAL);c.setFont('Bold',8);c.drawString(36,H-101,kicker.upper())
    return text(c,title,36,H-115,W-72,22,NAVY,True)-8

def para(c,title,body,y):
    y=text(c,title,38,y,W-76,11,TEAL,True)
    return text(c,body,38,y,W-76)-6

def cover(c,lang,kind,subtitle,total=1):
    chrome(c,kind,1,total,lang)
    y=heading(c,'KCS ORBIT ECOSYSTEM',kind)
    y=text(c,subtitle,38,y,W-76,12,MUTED)
    image(c,'command-center-desktop-4k.png',38,y-12,W-76,280)
    y-=310
    y=para(c,'Protect. Track. Preserve.',('A dedicated production workspace for institutional property, responsibility and protection. Every recorded operation follows the school-authorised scope.' if lang=='en' else 'Un espace de production dédié au patrimoine, aux responsabilités et à la protection institutionnelle. Chaque opération respecte le périmètre autorisé par l’école.'),y)
    text(c,('Official operational guide. Open kinshasachristianschool.org/kcs_orbit_sentinel/ or use KCS Assets in Nexus. Attendance Sentinel remains a separate application.' if lang=='en' else 'Guide opérationnel officiel. Ouvrez kinshasachristianschool.org/kcs_orbit_sentinel/ ou KCS Assets dans Nexus. Sentinel Présences reste une application distincte.'),38,y,W-76,10,INK,True)

CONTENT={
'en':{
'manual':'User guide', 'plan':'Deployment and integration plan','presentation':'Application presentation',
'intro':'Illustrated operational guide | English | Production edition',
'pages':[
('01 | ACCESS & RESPONSIBILITY','Two accounts, clear responsibilities','manager-access-desktop-4k.png',[
('Sign in','Only the Super Administrator and dedicated Assets manager may sign in. SuperAdmin keeps existing Nexus credentials. The manager uses the separate Assets email and password. Open the official /kcs_orbit_sentinel/ address; the SuperAdmin may also launch from Nexus.'),
('Read the Command Center','Counts and indicators are computed from accessible production records. A zero means no accessible recorded item, not a missing demonstration dataset. Check the active filters and scope before interpreting totals. Never treat an empty register as proof that the school owns no assets.'),
('Who may act?','SuperAdmin controls access, policy and independent approvals. The dedicated manager handles property, inventory, movements and operational records. Other school entities may be recorded as custodians without receiving access to this application.')]),
('02 | REGISTERS & PASSPORTS','A traceable record for every asset','passport-desktop-4k.png',[
('Create and identify','In Physical assets or Intangible assets, create a record with its category, department, location and appropriate identifiers. A stable institutional code and a revocable QR label identify the asset; the QR does not itself prove possession.'),
('Review the passport','Open a record to consult its recorded location, condition, custody, evidence and events. Financial fields require financial permission. A revision check prevents an older edit from overwriting a newer decision.'),
('Correct without erasing history','Use a recorded reason for corrections. Transfers and custody changes use their dedicated workflows. Disposal archives the lifecycle history. Identifier correction and label revocation are controlled server procedures; the dedicated correction interface remains a planned enhancement.')]),
('03 | MOVEMENTS & PROTECTION','Separate request, approval and verification','gate-desktop-4k.png',[
('Assignment and transfer','Create a request, select the assets and recipient, and record the reason. A second authorised person approves it. For recipients without Assets access, an authorized officer records physical acceptance only after identity/item checks and selection of the signed receipt attached to the request. The true recipient and recording officer remain distinct in the audit trail.'),
('Loan and return','State the validity period and expected return. Checkout, return and condition verification are distinct actions. A conflicting active loan is blocked. The current version reserves conservatively; advanced reservation calendars and extensions remain planned enhancements.'),
('Security gate','An approved pass is time limited and single use. Security checks the transporter and physical assets before recording exit. Return is recorded with condition. There is no offline exit authorisation and no claim that a QR alone prevents theft.')]),
('04 | FIELD OPERATIONS','Verify the expected, record the observed','inventory-desktop-4k.png',[
('Inventory campaign','Create a campaign for the authorised scope. The system freezes the expected list. Scan the label, record the actual location and condition, then submit the observation. An independent authorised person closes and reconciles the campaign.'),
('Missing is not stolen','An unobserved or displaced asset creates a discrepancy. A missing item is never automatically classified as theft. Incidents preserve facts and evidence for human review.'),
('Weak connection and consumables','Inventory and incident device drafts are encrypted, actor-bound and expire after 24 hours or sign-out. Review and submit them online explicitly; no server decision exists until acknowledgement. Stock movements use exact decimal arithmetic and cannot produce a negative balance.')]),
('05 | DOCUMENTS & GOVERNANCE','Evidence that can be reviewed and verified','reports-desktop-4k.png',[
('Prepare and read','Reports & documents produces authorised snapshots. Open a PDF in the full-screen reader, print it or download PDF, XLSX or CSV where available. Passport and inventory reports start from the relevant record or campaign.'),
('Understand the QR','Official generated reports include the KCS logo, a centred watermark, page numbering, a reference and a footer QR. Public verification checks the saved snapshot fingerprint without exposing private asset details. This is not a qualified electronic signature.'),
('Administration and audit','Only SuperAdmin manages the dedicated manager access and policy. Finance uses approved valuation policies. The runtime audit table is append-only and hash chained; the infrastructure owner remains a trust boundary. Confirmed production notifications use the Nexus relay. Encrypted daily backups and an isolated restoration have been verified. External backup storage is not configured yet.')])]},
'fr':{
'manual':'Manuel d’utilisation','plan':'Plan de déploiement et d’intégration','presentation':'Présentation de l’application',
'intro':'Guide opérationnel illustré | Français | Édition de production',
'pages':[
('01 | ACCÈS ET RESPONSABILITÉS','Deux comptes, des responsabilités précises','manager-access-desktop-4k.png',[
('Se connecter','Seuls le Superadministrateur et le gestionnaire du patrimoine dédié peuvent se connecter. Le SuperAdmin conserve ses identifiants Nexus. Le gestionnaire utilise un e-mail et un mot de passe propres à Patrimoine. Adresse officielle : /kcs_orbit_sentinel/ ; accès depuis Nexus pour le SuperAdmin.'),
('Lire le centre de contrôle','Les indicateurs proviennent des enregistrements de production accessibles. Un zéro signifie qu’aucun élément enregistré n’est visible dans ce périmètre. Vérifiez filtres et droits avant toute interprétation. Un registre vide ne prouve pas l’absence de biens dans l’école.'),
('Qui peut agir ?','Le SuperAdmin contrôle les accès, les règles et les validations indépendantes. Le gestionnaire dédié suit les biens, inventaires, mouvements et opérations. Les autres entités de l’école peuvent être désignées comme détenteurs sans obtenir un accès à cette application.')]),
('02 | REGISTRES ET PASSEPORTS','Un dossier traçable pour chaque bien','passport-desktop-4k.png',[
('Créer et identifier','Dans Patrimoine matériel ou immatériel, créez une fiche avec catégorie, département, emplacement et identifiants utiles. Un code institutionnel stable et une étiquette QR révocable identifient le bien. Le QR ne prouve pas, à lui seul, sa possession.'),
('Consulter le passeport','Ouvrez une fiche pour consulter emplacement enregistré, état, responsabilité, pièces et événements. Les données financières exigent un droit financier. Le contrôle de version empêche une ancienne modification d’écraser une décision récente.'),
('Corriger sans effacer l’histoire','Motivez les corrections. Les transferts et changements de responsabilité suivent leurs circuits dédiés. La réforme conserve l’historique. La correction des identifiants et la révocation d’étiquettes sont contrôlées côté serveur ; leur interface dédiée reste une amélioration prévue.')]),
('03 | MOUVEMENTS ET PROTECTION','Séparer demande, approbation et contrôle','gate-desktop-4k.png',[
('Attribution et transfert','Créez une demande, sélectionnez biens et destinataire, puis indiquez le motif. Une seconde personne habilitée approuve. Remise, réception et acceptation établissent la responsabilité ; créer une demande ne déplace pas automatiquement le bien.'),
('Prêt et restitution','Précisez la période de validité et le retour prévu. Sortie du prêt, retour et contrôle d’état constituent des actions distinctes. Un prêt actif incompatible est bloqué. La version actuelle réserve de manière prudente ; calendriers avancés de réservation et prolongations restent des améliorations prévues.'),
('Contrôle des sorties','Le laissez-passer approuvé est limité dans le temps et à usage unique. La sécurité contrôle le transporteur et les biens avant de consigner la sortie. Le retour précise l’état. Aucune autorisation de sortie hors ligne n’est possible ; le QR seul ne garantit pas l’absence de vol.')]),
('04 | OPÉRATIONS DE TERRAIN','Comparer l’attendu et le constaté','inventory-desktop-4k.png',[
('Campagne d’inventaire','Créez une campagne dans votre périmètre. Le système fige les biens attendus. Scannez l’étiquette, indiquez emplacement et état constatés, puis soumettez. Une autre personne habilitée clôture et rapproche la campagne.'),
('Manquant ne signifie pas volé','Un bien non observé ou déplacé produit un écart. Aucun bien n’est automatiquement déclaré volé. Les incidents conservent faits et preuves pour une décision humaine.'),
('Connexion difficile et consommables','Les brouillons locaux d’inventaire et d’incident sont chiffrés, liés à l’identité et expirent après 24 heures ou déconnexion. Vérifiez-les puis soumettez-les explicitement en ligne. Aucun enregistrement serveur n’est confirmé avant son accusé. Les stocks utilisent des décimales exactes et ne deviennent pas négatifs.')]),
('05 | DOCUMENTS ET GOUVERNANCE','Des preuves consultables et vérifiables','reports-desktop-4k.png',[
('Préparer et lire','Rapports et documents produit des situations figées autorisées. Ouvrez le PDF dans le lecteur plein écran, imprimez ou téléchargez PDF, XLSX ou CSV selon le rapport. Les rapports de passeport et d’inventaire partent de la fiche concernée.'),
('Comprendre le QR','Les rapports générés portent logo KCS, filigrane centré, pagination, référence et QR en pied de page. La vérification publique contrôle l’empreinte enregistrée sans exposer les biens privés. Elle ne constitue pas une signature électronique qualifiée.'),
('Administration et audit','Seul le SuperAdmin gère habilitations et règles. La finance utilise des politiques de valorisation approuvées. L’audit du compte applicatif est non modifiable et chaîné par empreintes ; le propriétaire de l’infrastructure reste une frontière de confiance. Les notifications de production confirmées utilisent le relais Nexus. Les sauvegardes quotidiennes chiffrées et une restauration isolée ont été vérifiées. Le stockage externe reste à configurer.')])]}}

ROLE_GUIDANCE={'en': [('Restricted application', 'Only the canonical Nexus Super Administrator and the dedicated Assets manager can enter. Principal, Senior Teacher, staff, teacher, parent and learner accounts do not receive access through their school roles or former asset grants.'), ('Super Administrator', 'Open KCS Assets from Nexus or sign in with your existing Nexus email/access code and password. You retain full administration and independent approval powers. This application does not replace your Nexus credentials.'), ('Dedicated manager', 'Sign in at /kcs_orbit_sentinel/ using the manager email and Assets password provided securely by the school. This account is stored only in Assets. It does not create a new Nexus, Kitchen or EduPay login.'), ('Control the manager account', 'SuperAdmin: Administration > Manager access > Manage access. Update the name or email, suspend or restore access, or set a new password of at least 16 characters. Confirm the reason and decision. Saving closes every manager session.'), ('Update my own access', 'Manager: My access. Enter your current Assets password to update your email, name or password. Institutional emails already assigned to another Nexus account are reserved. Sign in again after saving; other applications keep their own credentials.'), ('Independent validation and documents', 'The manager prepares and records operations. Decisions requiring another authorized person remain for the Super Administrator; a request cannot approve itself. User guide opens EN/FR PDFs page by page with zoom, download and full-document print. Private PDFs are not cached by the PWA. For a custodian without access, the officer selects a signed receipt attached to the request and confirms identity, items and physical acknowledgement; both identities remain recorded.')], 'fr': [('Application à accès restreint', 'Seuls le Superadministrateur Nexus officiel et le gestionnaire du patrimoine dédié peuvent entrer. Les comptes Principal, ST, personnel, enseignant, parent et élève ne reçoivent pas d’accès par leur rôle scolaire ou leurs anciennes autorisations patrimoniales.'), ('Superadministrateur', 'Ouvrez KCS Assets depuis Nexus ou connectez-vous avec votre e-mail/code et votre mot de passe Nexus habituels. Vous conservez l’administration générale et les validations indépendantes. Patrimoine ne remplace pas vos identifiants Nexus.'), ('Gestionnaire dédié', 'Connectez-vous à /kcs_orbit_sentinel/ avec l’e-mail et le mot de passe Patrimoine remis de manière sécurisée par l’école. Ce compte appartient uniquement à Patrimoine. Il ne crée pas d’accès Nexus, Kitchen ou EduPay.'), ('Contrôler le compte du gestionnaire', 'SuperAdmin : Administration > Accès du gestionnaire > Gérer l’accès. Modifiez le nom ou l’e-mail, suspendez ou réactivez l’accès, ou définissez un mot de passe d’au moins 16 caractères. Confirmez le motif et la décision. L’enregistrement ferme toutes les sessions du gestionnaire.'), ('Modifier mon propre accès', 'Gestionnaire : Mon accès. Saisissez votre mot de passe Patrimoine actuel pour modifier l’e-mail, le nom ou le mot de passe. Les e-mails déjà attribués dans Nexus sont réservés. Reconnectez-vous après l’enregistrement ; les autres applications conservent leurs identifiants.'), ('Validation indépendante et documents', 'Le gestionnaire prépare et consigne les opérations. Les décisions exigeant une autre personne autorisée restent soumises au Superadministrateur ; aucune auto-approbation. Le manuel FR/EN se lit page par page avec zoom, téléchargement et impression complète. La PWA ne conserve pas les PDF privés. Pour un détenteur sans accès, l’opérateur sélectionne le reçu signé joint à la demande et confirme l’identité, les biens et la réception physique ; les deux identités restent enregistrées.')]}

def manual(lang):
    d=CONTENT[lang];total=8;c=canvas.Canvas(str(OUT/('user-guide-'+lang+'.pdf')),pagesize=(W,H));c.setTitle('KCS Orbit Sentinel - '+d['manual'])
    cover(c,lang,d['manual'],d['intro'],total);c.showPage()
    for n,(kick,title,shot,sections) in enumerate(d['pages'],2):
        chrome(c,d['manual'],n,total,lang);y=heading(c,kick,title)
        image(c,shot,38,y,W-76,218);y-=236
        for title,body in sections:y=para(c,title,body,y)
        c.showPage()
    chrome(c,d['manual'],7,total,lang);y=heading(c,'06 | MODULES',('Your workspace map' if lang=='en' else 'Repères de votre espace'))
    y=text(c,('Only modules permitted by your active grants are shown. Illustrations were captured in the validation environment; their sample values are not official inventory. Switch the application language with EN/FR. User guide is available to every authorised role.' if lang=='en' else 'Seuls les modules autorisés sont affichés. Les illustrations proviennent de l’environnement de validation ; leurs valeurs ne constituent pas l’inventaire officiel. Utilisez EN/FR pour la langue. Le manuel est disponible pour chaque rôle autorisé.'),38,y,W-76)
    modules=json.loads((SRC/'shared/modules.json').read_text())
    for i,m in enumerate(modules):
        col=i//13;row=i%13;x=38+col*267;yy=y-row*34
        c.setFillColor(white);c.roundRect(x,yy-28,251,29,4,fill=1,stroke=0)
        text(c,str(i+1).zfill(2)+'  '+html.escape(m[lang]),x+7,yy-5,237,8.1,NAVY,True)
    c.showPage()
    chrome(c,d['manual'],8,total,lang);y=heading(c,'07 | RESPONSIBILITIES' if lang=='en' else '07 | RESPONSABILITÉS','Restricted access and account security' if lang=='en' else 'Accès restreint et sécurité du compte')
    for title,body in ROLE_GUIDANCE[lang]:y=para(c,title,body,y)
    c.showPage();c.save()

def plan(lang):
    fr=lang=='fr';title=CONTENT[lang]['plan'];c=canvas.Canvas(str(OUT/('deployment-plan-'+lang+'.pdf')),pagesize=(W,H));c.setTitle('KCS Orbit Sentinel - '+title)
    pages=[
    ('01 | PÉRIMÈTRE' if fr else '01 | SCOPE','Staging maintenant, production après validation' if fr else 'Staging now, production after validation',[
    ('Adresse active' if fr else 'Active review URL','https://staging.kinshasachristianschool.org/assets/'),
    ('Adresse proposée pour la production' if fr else 'Proposed production URL','https://assets.kinshasachristianschool.org/ - '+('non créée, non active ; DNS/TLS et approbation restent nécessaires.' if fr else 'not created or active; DNS/TLS and approval are still required.')),
    ('Identité de l’application' if fr else 'Application identity','KCS_ASSET_SENTINEL - '+('application patrimoniale distincte de KCS_SENTINEL, qui conserve son rôle de gestion des présences.' if fr else 'a property application separate from KCS_SENTINEL, which retains its attendance purpose.')),
    ('État de livraison' if fr else 'Release status','READY_FOR_PRODUCTION_REVIEW = NO. '+('Version de démonstration opérationnelle 0.1, avec données DEMO et contrôles testés. Elle ne couvre pas encore toutes les fonctions avancées du cahier des charges.' if fr else 'Operational review build 0.1, with DEMO records and tested controls. It does not yet implement every advanced requirement in the master specification.')),
    ('Autre livraison terminée' if fr else 'Separate completed delivery','EduPay web : '+('lecteur PDF plein écran et visuel de connexion dédié aux finances scolaires. PR 133 fusionnée et seul EduPay web déployé.' if fr else 'full-screen PDF reader and school-finance login visual. PR 133 merged; only EduPay web was deployed.'))]),
    ('02 | INTÉGRATION' if fr else '02 | INTEGRATION','Raccorder sans confondre les responsabilités' if fr else 'Connect without mixing responsibilities',[
    ('Nexus et l’identité' if fr else 'Nexus and identity',('Le pont de staging vérifie le compte Nexus et le rôle actif. Un ticket opaque de deux minutes permet un lancement délégué. Aucun nouveau mot de passe scolaire n’est créé. Le bouton commun de lancement dans Nexus reste à intégrer derrière un indicateur désactivé par défaut.' if fr else 'The staging bridge verifies the Nexus account and active workspace. A two-minute opaque ticket supports delegated launch. No new school password is created. The common Nexus launch button still needs integration behind a default-off feature flag.')),
    ('Orbit',('Enregistrer officiellement KCS_ASSET_SENTINEL dans le catalogue central et ses droits. L’adaptateur actuel consulte seulement l’état de staging avec une clé de staging. Il n’utilise aucun secret de production.' if fr else 'Register KCS_ASSET_SENTINEL in the central catalogue and access controls. The current adapter reads staging state only with a staging key. It does not reuse a production secret.')),
    ('Données propres' if fr else 'Owned data',('PostgreSQL, pièces privées, sessions et journal propres à l’application. Les références Nexus relient les personnes ; les mots de passe, notes, paiements et présences restent dans leurs systèmes propriétaires.' if fr else 'Dedicated PostgreSQL, private attachments, sessions and event history. Nexus references link people; passwords, grades, payments and attendance remain in their owning systems.')),
    ('PWA et échanges' if fr else 'PWA and events',('Manifeste et icônes distincts. Aucun cache de réponses privées. L’ouverture automatique d’une autre PWA dépend du navigateur et du système. Le relais de notifications Nexus est préparé mais désactivé en staging ; il doit être validé avant activation.' if fr else 'Separate manifest and icons. Private responses are not cached. Automatic opening of another installed PWA depends on the browser and operating system. The Nexus notification relay is prepared but disabled in staging and must be verified before activation.'))]),
    ('03 | DÉPLOIEMENT' if fr else '03 | DEPLOYMENT','Un déploiement par étapes contrôlées' if fr else 'A staged, controlled release',[
    ('1. Revue et périmètre' if fr else '1. Review and scope',('Faire tester la démonstration par patrimoine, IT, sécurité et finance. Confirmer catégories, départements, approbateurs et règles de prêt. Aucune donnée DEMO ne doit être transférée dans la future base de production.' if fr else 'Have property, IT, security and finance review the demonstration. Confirm categories, departments, approvers and loan policies. No DEMO records should be copied into the future production database.')),
    ('2. Préparation technique' if fr else '2. Technical preparation',('Produire une image immuable, des migrations suivies, des secrets propres et le paramétrage PWA à la racine du futur domaine. Ajouter le stockage chiffré des sauvegardes et prouver une restauration isolée. Vérifier espace disque et capacité du VPS avant installation.' if fr else 'Build an immutable image, tracked migrations, separate secrets and root-domain PWA configuration. Add encrypted backups and prove isolated restoration. Check VPS disk space and capacity before installation.')),
    ('3. Intégration centrale' if fr else '3. Central integration',('Enregistrer Orbit, ajouter le bouton Nexus pour les rôles autorisés, tester les tickets, blocages de comptes, périmètres et notifications. La migration Nexus ajoute uniquement la table de tickets ; aucune migration globale ne doit être appliquée par défaut.' if fr else 'Register Orbit, add the authorised Nexus launch button, and test tickets, account blocking, scopes and notifications. The Nexus migration adds only the launch-ticket table; do not apply unrelated global migrations.')),
    ('4. Autorisation et mise en ligne' if fr else '4. Approval and release',('Après revue et autorisation explicite, créer DNS/TLS et lancer uniquement la nouvelle application, sa base, ses volumes et le pont Nexus nécessaire. Vérifier connexion, lecture, écritures contrôlées, PDF, QR et PWA sur ordinateur, tablette et téléphone.' if fr else 'After review and explicit approval, configure DNS/TLS and start only the new application, its database, volumes and required Nexus bridge. Verify login, reads, controlled writes, PDFs, QR and PWA on desktop, tablet and phone.'))]),
    ('04 | QUALITÉ ET LIMITES' if fr else '04 | QUALITY AND LIMITS','Ce qui est testé, ce qui reste à valider' if fr else 'Tested controls and remaining gates',[
    ('Résultats obtenus' if fr else 'Completed evidence',('26 tests métier sur une base PostgreSQL de contrôle séparée : doublons, concurrence, rôles départementaux, révisions, approbation indépendante, prêts, sorties, inventaire, stocks, dépréciation, audit et exports. 23 contrôles navigateur réussis ; aucune erreur JavaScript relevée. Captures réelles en clair/sombre et sur trois tailles d’écran.' if fr else '26 business tests against a separate PostgreSQL QA database cover duplicates, concurrency, departmental grants, revisions, independent approval, loans, gate passes, inventory, stock, depreciation, audit and exports. 23 browser checks passed with no JavaScript errors. Real light/dark captures cover three viewport sizes.')),
    ('Fonctions avancées restantes' if fr else 'Remaining advanced work',('Réservations non chevauchantes et prolongations, retours partiels, réaffectation après expédition, interface de correction des identifiants, import assisté et modèles, pagination des archives et restitution historique complète. Ces éléments ne sont pas présentés comme terminés.' if fr else 'Non-overlapping reservations and extensions, partial returns, reassignment after dispatch, identifier correction UI, assisted import templates, archive pagination and fully reconstructed historical views. These items are not represented as complete.')),
    ('Services optionnels' if fr else 'Optional services',('RFID, NFC, MDM, GPS et fournisseur IA externe ne sont pas configurés. Les analyses actuelles utilisent des règles et des données vérifiées. Aucun e-mail réel n’a été envoyé par cette démonstration.' if fr else 'RFID, NFC, MDM, GPS and an external AI provider are not configured. Current insights use verified rules and data. No real email was sent by this demonstration.')),
    ('Condition de passage' if fr else 'Release gate',('La production exige une restauration prouvée, une revue de sécurité sans blocage non traité, les essais de rôles réels et l’acceptation de l’école. Les tests réduisent les risques ; ils ne constituent pas une garantie d’absence totale de défaut.' if fr else 'Production requires proven restoration, a security review with no unresolved blocker, real-role acceptance tests and school acceptance. Tests reduce risk; they do not guarantee the absence of all defects.'))]),
    ('05 | RETOUR ARRIÈRE' if fr else '05 | ROLLBACK','Limiter l’impact et conserver les preuves' if fr else 'Limit impact and preserve evidence',[
    ('Périmètre autorisé' if fr else 'Allowed release scope',('Nouvelle application Assets, sa base et ses pièces, ajout de route du domaine, enregistrement Orbit précis et pont/bouton Nexus ciblés. Ne pas redéployer Kitchen, EduPay, Academy, Jury, élections ou Sentinel Présences pour livrer cette application.' if fr else 'New Assets app, its database and attachments, the domain route, precise Orbit registration and targeted Nexus bridge/button. Do not redeploy Kitchen, EduPay, Academy, Jury, elections or attendance Sentinel to release this app.')),
    ('Désactivation rapide' if fr else 'Fast disable',('Désactiver le bouton et le drapeau du pont Nexus, retirer uniquement la route Assets et arrêter son service web. Conserver base, volumes, rapports et audit. Ne pas supprimer les données pour effectuer un retour arrière.' if fr else 'Disable the Nexus button and bridge flag, remove only the Assets route and stop its web service. Preserve its database, volumes, reports and audit. Do not delete data as a rollback mechanism.')),
    ('Restauration' if fr else 'Restoration',('Utiliser une sauvegarde vérifiée dans une base isolée, contrôler les empreintes et pièces, puis choisir la remise en service. Ce protocole doit encore être implémenté et exercé avant production ; il n’est pas revendiqué comme disponible dans la démonstration.' if fr else 'Restore a verified backup into an isolated database, check fingerprints and attachments, then decide on reactivation. This procedure still needs implementation and rehearsal before production; it is not claimed as available in this demonstration.')),
    ('Traçabilité de livraison' if fr else 'Release evidence',('Conserver commits, manifeste d’image, migrations, résultats de tests, captures et inventaire des services avant/après. La branche de staging est destinée à une PR de revue ; aucune fusion ni production automatique n’est prévue pour cette nouvelle application.' if fr else 'Retain commits, image manifest, migrations, test results, screenshots and before/after service inventory. The staging branch is intended for a review PR; no automatic merge or production release is planned for this new application.'))])]
    for n,(kick,h,parts) in enumerate(pages,1):
        chrome(c,title,n,len(pages),lang);y=heading(c,kick,h)
        for sub,body in parts:y=para(c,sub,html.escape(body.replace('26 tests','30 tests').replace('26 business tests','30 business tests').replace('23 contrôles','24 contrôles').replace('23 browser','24 browser')),y)
        if n==2:
            # Source-of-truth boundaries, not a claim of a deployed production link.
            labels=['NEXUS\nIdentity / roles','ORBIT\nAccess registry','ASSETS API\nDomain policy','POSTGRESQL\nAsset records']
            for j,label in enumerate(labels):
                x=38+j*133;c.setFillColor(NAVY);c.roundRect(x,180,119,61,7,fill=1,stroke=0)
                for k,line in enumerate(label.split('\n')):
                    c.setFillColor(GOLD if k==0 else white);c.setFont('Bold' if k==0 else 'Body',8 if k==0 else 7);c.drawCentredString(x+59.5,218-k*17,line)
                if j<3:
                    c.setStrokeColor(TEAL);c.setLineWidth(1.4);c.line(x+121,210,x+131,210)
            text(c,('Schéma logique proposé. Les droits et la navigation centrale restent à finaliser avant production.' if fr else 'Proposed logical boundaries. Central registration and navigation remain preproduction work.'),38,162,W-76,8,MUTED)
        c.showPage()
    c.save()

def presentation(lang):
    d=CONTENT[lang];c=canvas.Canvas(str(OUT/('presentation-'+lang+'.pdf')),pagesize=(W,H));c.setTitle('KCS Orbit Sentinel - '+d['presentation']);cover(c,lang,d['presentation'],('Protect. Track. Preserve. | Demonstration 0.1' if lang=='en' else 'Protect. Track. Preserve. | Démonstration 0.1'));c.showPage();c.save()

for lang in ['en','fr']:manual(lang)
# Produce legible previews of actual screenshots, without changing application content.
for name in ['command-center-desktop-4k','command-center-light-4k','command-center-tablet']:
    im=Image.open(SHOTS/(name+'.png')).convert('RGB');im.thumbnail((1800,1400));im.save(SHOTS/(name+'-preview.jpg'),quality=92)
im=Image.open(SHOTS/'command-center-mobile-dark.png').convert('RGB');im.crop((0,0,im.width,min(im.height,1688))).save(SHOTS/'mobile-viewport-preview.jpg',quality=94)
print(json.dumps({'documents':[p.name for p in OUT.glob('*.pdf')],'logo':str(LOGO)}))
