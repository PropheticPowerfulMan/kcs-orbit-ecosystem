# KCS Orbit – récupération après incident

## Ce que protège un point

Sur le VPS de production, Restic chiffre les exports PostgreSQL de huit instances (y compris Patrimoine), les sept volumes de fichiers métier définis dans continuity.py et les réglages d’exploitation sélectionnés. Il conserve les blocs déjà sauvegardés. Les mots de passe d’accès au dépôt et à Google Drive sont séparés de ce dépôt. Les anciennes archives au format tar conservent leur format et leur lecteur historique.

Les tables profiles, lesson_plans, app_messages et curriculum_items sont exportées depuis Eduplanner en NDJSON avec comptage et empreinte. Une indisponibilité Supabase n’empêche pas le point local et déclenche EDUPLANNER_INCOMPLETE. Les exports ne constituent pas une copie des identités Supabase Auth, des objets Storage ou de la configuration du fournisseur. Préserver les sauvegardes natives du projet. Pour restaurer les profils, rétablir d’abord les identifiants Auth correspondants, puis réimporter les lignes dans une copie avec le schéma et les relations de la version choisie.

Les exports de chaque base sont cohérents séparément. Ils se suivent sur quelques minutes. Il n'y a pas de transaction globale entre applications, ni de restauration à la seconde. Les caches, sessions et fichiers temporaires sont régénérés. Le dépôt Git, les images de services, les rôles PostgreSQL et les clés de reprise doivent être disponibles séparément. Les clés TLS du proxy sont renouvelées lors de la reconstruction.

## Exploitation

Toutes les heures suivantes sont celles de Kinshasa. La prise d’un point démarre à 00 h 10, 06 h 10, 12 h 10 et 18 h 10. La copie vers le compte Google Drive de l’école est proposée 35 minutes après chaque démarrage. L’objectif local est de perdre au maximum six heures de saisie si les tâches aboutissent. En cas de sinistre total, la limite réelle est la date du dernier point vérifié hors site. Un transfert interrompu ne remplace pas la copie précédente.

Les commandes ci-dessous s’exécutent sous root sur un hôte de confiance. La commande status affiche les alertes et se termine avec le code 2 si une action est nécessaire. Les alertes sont locales, dans le journal système. Contrôler les tâches en échec après chaque intervention.

    cd /opt/kcs-orbit/app/ops/backup
    python3 -B continuity.py status
    python3 -B continuity.py list
    python3 -B continuity.py list --cloud
    systemctl list-timers 'kcs-continuity-*'
    journalctl -u 'kcs-continuity-*' --since yesterday --no-pager
    cat /opt/kcs-orbit/backups/continuity-state/control-status.json

L’alerte de capacité commence sous 10 Gio, l’écriture s’arrête sous 5 Gio. Étendre le stockage avant cette limite. Les alertes last, cloud et drill signalent les points manquants ou trop anciens. Les contrôles de santé et d’intégrité vérifient les services, les restrictions des conteneurs et les modifications du proxy et des tâches toutes les quinze minutes. Après une modification volontaire, relire la différence puis actualiser la référence au moyen de python3 -B guards.py --record-reviewed-baseline. Ne jamais accepter automatiquement un changement inexpliqué.

Le dimanche à 03 h 15, un essai vérifie les fichiers puis recharge les bases dans PostgreSQL isolé, sans réseau, sans écriture dans les services actifs. Le dimanche à 04 h 15, la rotation locale est conditionnée par la copie du dernier point et un test récent réussi. Elle conserve au moins les huit derniers points, 30 jours, 12 semaines, 12 mois et un point par année. Aucune suppression distante automatique. Contrôler également le quota Drive.

## Clé et Google Drive

Réserver un compte de l’école protégé par authentification multifacteur. Utiliser Rclone avec la portée drive.file et le profil KCSRecovery, dans /etc/kcs-orbit/continuity/drive.conf, mode 0600. L’authentification est interactive. Depuis le poste d’administration, établir un tunnel SSH de 127.0.0.1 sur le port 53682 vers le même port local du serveur. Exécuter sur le serveur la création du profil avec rclone config, puis valider le lien local dans le navigateur du poste. Conserver le même identifiant client Rclone. Aucune clé ne doit être envoyée dans la messagerie. Le dossier de destination est KCS-Orbit-Recovery/restic-v1.

    systemctl start kcs-continuity-mirror.service
    python3 -B continuity.py list --cloud
    python3 -B continuity.py drill --cloud

Le premier transfert fait l’objet d’une relecture intégrale, renouvelée chaque semaine. Les autres contrôlent la structure et l’inventaire. Google Drive reste modifiable par le compte autorisé. Conserver périodiquement une copie indépendante hors ligne ou à rétention verrouillée, ainsi qu’une copie séparée de la clé de secours dans le coffre de l’école.

## Perte du serveur

1. Isoler le serveur défaillant. Préserver ses disques et suspendre les écritures, les envois de courriel et les traitements financiers. En cas de compromission, choisir un point antérieur à l’incident.
2. Préparer une machine saine avec Docker, Python 3.11 ou ultérieur, Restic compatible dépôt v2, Rclone, les outils PostgreSQL et l’image postgres:16-alpine. Rétablir le code de la version voulue et les accès au registre. Prévoir assez d’espace disque et de mémoire temporaire pour le point choisi.
3. Récupérer la clé de secours dans /etc/kcs-orbit/continuity/repo.key, root, mode 0600, dossier 0700. Reconnecter le même compte Drive et le même client. Ne jamais initialiser un nouveau dépôt à la place du dépôt perdu. Le mode cloud peut lire le dépôt distant directement.
4. Lister les points et relever l’identifiant complet de 64 caractères. Créer uniquement le dossier parent privé /srv/recovery. Remplacer ID_COMPLET par l’identifiant choisi. Pour une copie locale, omettre --cloud.

       python3 -B continuity.py list --cloud
       python3 -B continuity.py drill --cloud --id ID_COMPLET
       python3 -B continuity.py extract --cloud --id ID_COMPLET --target /srv/recovery/controle

5. Le répertoire de contrôle doit être neuf. Les fichiers vérifiés sont classés selon leurs chemins d’origine sous ce répertoire. Les exports sont sous dev/shm/kcs-continuity. Lire inventory.json pour associer chaque fichier au service et à la base. Recréer les rôles à partir des réglages protégés puis charger chaque dump dans une base vide, avec le compte propriétaire de l’application. Utiliser pg_restore --exit-on-error --no-owner --no-privileges. Les fichiers et réglages sont sensibles une fois extraits.
6. Pour un seul dossier perdu, restaurer d’abord une copie isolée, vérifier l’identité et les relations, puis réintégrer uniquement les éléments validés. Pour une reconstruction générale, rétablir les volumes et leurs droits, valider les autorisations, les totaux financiers, les bulletins, les pièces jointes et les files de messages avant de rouvrir. Révoquer les sessions et renouveler les accès concernés si l’origine est une intrusion. Ne jamais relancer les paiements ou les courriels déjà traités.
7. Après validation, reconnecter les services progressivement, créer un nouveau point et contrôler la copie externe. Détruire ensuite les extractions de travail selon les règles de l’école.

## Installation et retour arrière

Les unités kcs-continuity-* dans systemd sont destinées à la production KCS. Initialiser uniquement un dépôt neuf, vérifier une première sauvegarde et un drill, installer les unités et vérifier les droits des fichiers. Le marqueur /etc/kcs-orbit/continuity/enabled active également la nouvelle sauvegarde avant un déploiement. Désactiver l’ancienne minuterie générale seulement après vérification. La sauvegarde séparée Patrimoine reste indépendante.

Pour revenir au planificateur précédent, arrêter les nouvelles minuteries, attendre les tâches déjà lancées, retirer le marqueur et réactiver kcs-orbit-backup.timer. Conserver le dépôt Restic et sa clé. Les anciennes archives utilisent restore.sh vers un dossier neuf. Le retour arrière ne convertit pas les points Restic en archives tar.

## Vérifier la chaîne de reprise

La version 2 de l’inventaire enregistre le nombre de tables de chaque base. La copie échoue si une base principale manque ou ne contient aucune table utilisateur. La présence d’une base auxiliaire ne suffit pas. Lors d’un changement de nom planifié, mettre à jour PRIMARY_DB et vérifier aussi la lecture des points historiques avant la bascule. Un exercice compare les nombres de tables avant export et après restauration. Un changement de schéma en cours d’export exige un nouveau point après la migration. Ces nombres ne prouvent pas l’exactitude comptable des données.

TIMER_INACTIVE signale une minuterie arrêtée ou désactivée au démarrage. Vérifier les six minuteries depuis un poste indépendant, car un arrêt du serveur ou de la surveillance elle-même peut empêcher tout signal local.
