/* ===========================================================================
 * mockData.js — Jeu de donnees fictif, au format EXACT de l'API OMEGA.
 *
 * Active via OMEGA_MOCK=true. Permet de visualiser les frontends sans acces
 * au vrai OMEGA. Les 7 HIA portent desormais des donnees ; le rattachement se
 * fait par le mot-cle present dans DEPARTMENT_PATH (voir champ « key » des HIA
 * dans map.js : BEGIN, PERCY, SAINTE-ANNE, LAVERAN, LEGOUEST, CLERMONT, PICQUE).
 *
 * Modele : Cluster --FAIT TOURNER--> VM --FAIT TOURNER--> SI.
 * Les ASSET_ID sont des chaines (comme OMEGA). Les champs du mapping
 * d'affichage sont remplis : E_TYPE, E_APP_ROLE, E_EDITEURS, E_END_USERS,
 * JENKINS_FIELD_1, ENTRY_DATE, LAST_UPDATE, DEPARTMENT_PATH.
 * ======================================================================== */

/* Libelles ARTICLE_MODEL (avec espaces insecables U+00A0), definis ici pour
 * eviter toute dependance circulaire avec omegaClient.js. Doivent rester
 * identiques aux ARTICLE_MODELS exportes par omegaClient.js. */
const ARTICLE_MODELS = {
  cluster: 'Cluster\u00A0de\u00A0virtualisation',
  virtualServer: 'Serveur\u00A0virtuel',
  application: 'Application',
  instance: 'INSTANCE',
};

// --- Fabriques d'assets (format OMEGA) ------------------------------------

function cluster({ id, name, platform, entry, update, dept }) {
  return {
    HREF: `mock://assets/${id}`,
    ASSET_ID: id,
    ASSET_LABEL: '',
    ASSET_TAG: ` -`,
    NETWORK_IDENTIFIER: name,
    ENTRY_DATE: entry,
    LAST_UPDATE: update,
    INSTALLATION_DATE: entry,
    PURCHASE_DATE: '',
    SERIAL_NUMBER: ' -',
    DEPARTMENT_PATH: dept,
    JENKINS_FIELD_1: platform,
    DEPARTMENT: { DEPARTMENT_PATH: dept, DEPARTMENT_ID: '5' },
    CATALOG_ASSET: {
      ARTICLE_MODEL: ARTICLE_MODELS.cluster,
      CATALOG_ID: '10',
      UN_CLASSIFICATION_PATH: 'ACTIFS VIRTUELS/CLUSTER',
    },
  };
}

function vm({ id, name, os, entry, update, dept }) {
  return {
    HREF: `mock://assets/${id}`,
    ASSET_ID: id,
    ASSET_LABEL: '',
    ASSET_TAG: `VM-${id}`,
    NETWORK_IDENTIFIER: name,
    ENTRY_DATE: entry,
    LAST_UPDATE: update,
    INSTALLATION_DATE: entry,
    PURCHASE_DATE: '',
    SERIAL_NUMBER: ' -',
    DEPARTMENT_PATH: dept,
    JENKINS_FIELD_1: os,
    DEPARTMENT: { DEPARTMENT_PATH: dept, DEPARTMENT_ID: '5' },
    CATALOG_ASSET: {
      ARTICLE_MODEL: ARTICLE_MODELS.virtualServer,
      CATALOG_ID: '7',
      UN_CLASSIFICATION_PATH: 'ACTIFS VIRTUELS/SERVEUR',
    },
  };
}

function si({ id, name, type, role, editeur, users, zone, dept }) {
  return {
    HREF: `mock://assets/${id}`,
    ASSET_ID: id,
    ASSET_LABEL: '',
    ASSET_TAG: 'SAM',
    NETWORK_IDENTIFIER: name,
    ENTRY_DATE: '',
    LAST_UPDATE: '',
    INSTALLATION_DATE: '',
    PURCHASE_DATE: '',
    SERIAL_NUMBER: ' -',
    DEPARTMENT_PATH: dept,
    E_TYPE: type,
    E_APP_ROLE: role,
    E_EDITEURS: editeur,
    E_END_USERS: users ?? '',
    JENKINS_FIELD_2: zone ?? '',
    DEPARTMENT: { DEPARTMENT_PATH: dept, DEPARTMENT_ID: '5' },
    CATALOG_ASSET: {
      ARTICLE_MODEL: ARTICLE_MODELS.application,
      CATALOG_ID: '4',
      UN_CLASSIFICATION_PATH: 'ACTIFS VIRTUELS/SI',
    },
  };
}

/* ---------------------------------------------------------------------------
 * Definition des 7 HIA. Chaque HIA genere ses clusters, VMs, SI et les
 * relations FAIT TOURNER associees via buildSite(). Le DEPARTMENT_PATH contient
 * le mot-cle de rattachement attendu par map.js.
 *
 * Plages d'ASSET_ID par HIA (pour rester lisible et sans collision) :
 *   Begin 1xxx, Percy 2xxx, Sainte-Anne 3xxx, Laveran 4xxx,
 *   Legouest 5xxx, Clermont-Tonnerre 6xxx, Robert Picque 7xxx.
 * Dans chaque plage : clusters x0xx, VMs x1xx, instances x3xx.
 *
 * Chaine d'hebergement (relations OMEGA) :
 *   Cluster --FAIT TOURNER--> VM --HEBERGE--> Instance --INSTANCIE PAR--> SI
 * L'etablissement d'une instance est donne par son DEPARTMENT_PATH :
 *   HIA : DSINS/SIT/DIE/<nom du HIA>      Datacenter : DSINS/DATACENTER/<nom>
 * ------------------------------------------------------------------------ */

/* Catalogue de SI. IMPORTANT : un SI a UN SEUL ASSET_ID global, partage par
 * tous les sites. La presence multi-sites se deduit de ses INSTANCES (chacune
 * situee dans un etablissement), pas d'un asset SI par site. */
const SI_CATALOG = {
  // « zone » = Zone fonctionnelle (JENKINS_FIELD_2). Valeurs fictives ; « Téléphonie IP »
  // n'en a volontairement pas, pour tester le cas « non renseignee ».
  // « comment » = contenu fictif du champ COMMENT_ASSET (exerce aussi le nettoyage du HTML).
  'SIN-S': { id: '40001', type: 'SI métier', role: 'Local — HIA', editeur: 'Industriel A', users: 'Praticiens, secrétariat médical', zone: 'ZF_Santé', comment: 'Système d\'information de soins du SSA.\nContact fonctionnel : bureau SIN-S.' },
  HOPSIIA: { id: '40002', type: 'SI métier', role: 'National — SSA', editeur: 'Industriel B', users: 'Personnel hospitalier', zone: 'ZF_Santé', comment: 'Dossier patient hospitalier. Hébergé sur deux sites en production et un en qualification.' },
  PACS: { id: '40003', type: 'SI métier', role: 'Local — HIA', editeur: 'Industriel C', zone: 'ZF_Santé', comment: '<p>Archivage et diffusion des <b>images médicales</b>.</p><p>Astreinte : voir la fiche d\'exploitation.<br>Données volumineuses &amp; sensibles.</p>' },
  'ERP RH': { id: '40004', type: 'SI technique', role: 'National — SSA', editeur: 'Industriel D', users: 'Service RH', zone: 'ZF_Logistique', comment: 'Gestion des ressources humaines du SSA : dossiers du personnel, absences et paie.' },
  'GAP-Log': { id: '40005', type: 'SI technique', role: 'Local — HIA', editeur: 'Industriel E', zone: 'ZF_Logistique', comment: 'Gestion des approvisionnements et des stocks de l\'établissement.\nMise à jour des données chaque nuit.' },
  'Messagerie sécurisée': { id: '40006', type: 'SI technique', role: 'National — SSA', editeur: 'Industriel F', users: 'Ensemble des agents', zone: "ZF_Socle d'infostructure", comment: 'Messagerie sécurisée de l\'ensemble des agents.\nService critique : disponibilité 24 h/24.' },
  'Téléphonie IP': { id: '40007', type: 'SI technique', role: 'Local — HIA', editeur: 'Industriel G' },
  // --- SI supplementaires (enrichissement du POC, voir ENRICHISSEMENT plus bas) ---
  'SIL-Labo': { id: '40008', type: 'SI métier', role: 'Local — HIA', editeur: 'Industriel H', users: 'Biologistes, techniciens de laboratoire', zone: 'ZF_Santé', comment: 'Système d\'information de laboratoire : demandes d\'analyses et résultats de biologie.' },
  'Pharma-SSA': { id: '40009', type: 'SI métier', role: 'National — SSA', editeur: 'Industriel I', users: 'Pharmaciens, préparateurs', zone: 'ZF_Santé', comment: 'Gestion de la pharmacie : circuit du médicament, stocks et dispensation.' },
  'RIS-Imagerie': { id: '40010', type: 'SI métier', role: 'Local — HIA', editeur: 'Industriel C', users: 'Manipulateurs radio, radiologues', zone: 'ZF_Santé', comment: 'Planification des examens d\'imagerie et comptes rendus, couplé au PACS.' },
  'Annuaire AD': { id: '40011', type: 'SI technique', role: 'National — SSA', editeur: 'Industriel J', users: 'Ensemble des agents', zone: "ZF_Socle d'infostructure", comment: 'Annuaire des comptes et des postes de travail.\nAuthentification de l\'ensemble des applications.' },
  Supervision: { id: '40012', type: 'SI technique', role: 'National — SSA', editeur: 'Industriel K', users: 'Équipes d\'exploitation', zone: "ZF_Socle d'infostructure", comment: 'Supervision des serveurs, du réseau et des applications.\nAlertes transmises à l\'astreinte.' },
  'GED-Doc': { id: '40013', type: 'SI technique', role: 'National — SSA', editeur: 'Industriel L', zone: 'ZF_Logistique', comment: 'Gestion électronique des documents administratifs et des procédures qualité.' },
  'Urgences-SAU': { id: '40014', type: 'SI métier', role: 'Local — HIA', editeur: 'Industriel M', users: 'Urgentistes, infirmiers d\'accueil', zone: 'ZF_Santé', comment: 'Dossier patient des urgences : accueil, tri et orientation des patients.' },
};

// ASSET_ID global d'un SI a partir de son nom.
const siId = (name) => (SI_CATALOG[name] && SI_CATALOG[name].id) || `SI-${name}`;

/** Instance d'application (ARTICLE_MODEL « INSTANCE ») : un SI tel qu'il tourne sur un site. */
function instance({ id, name, dept }) {
  return {
    HREF: `mock://assets/${id}`,
    ASSET_ID: id,
    ASSET_LABEL: '',
    ASSET_TAG: 'INSTANCE',
    NETWORK_IDENTIFIER: name,
    ENTRY_DATE: '2023-01-01',
    LAST_UPDATE: '2026-10-01',
    INSTALLATION_DATE: '2023-01-01',
    PURCHASE_DATE: '',
    SERIAL_NUMBER: ' -',
    DEPARTMENT_PATH: dept,
    DEPARTMENT: { DEPARTMENT_PATH: dept, DEPARTMENT_ID: '5' },
    CATALOG_ASSET: {
      ARTICLE_MODEL: ARTICLE_MODELS.instance,
      CATALOG_ID: '12',
      UN_CLASSIFICATION_PATH: 'ACTIFS VIRTUELS/INSTANCE',
    },
  };
}

/**
 * DEPARTMENT_PATH d'une instance a partir de celui du site :
 *   HIA        : DSINS/SIT/DIE/<nom du HIA>
 *   Datacenter : DSINS/DATACENTER/<nom du datacenter>
 */
function instanceDept(siteDept) {
  const dc = siteDept.match(/DATACENTER (\w+)$/);
  if (dc) return `DSINS/DATACENTER/${dc[1]}`;
  return siteDept.replace('DSINS/PORTION CENTRALE/', 'DSINS/SIT/DIE/');
}

/**
 * Construit les assets et relations d'un HIA.
 * @param {object} def Definition du site.
 *   base   : prefixe numerique des ASSET_ID (ex. 1000 pour Begin)
 *   code   : trigramme utilise dans les noms (ex. BEG)
 *   dept   : DEPARTMENT_PATH (doit contenir le mot-cle de rattachement)
 *   clusters : [{ suffix, name, platform, entry, update }]
 *   vms      : [{ suffix, name, os, entry, update, cluster }]  cluster = suffix du cluster parent
 *   sis      : [{ name, vm, env? }]  une entree = UNE INSTANCE du SI « name », hebergee
 *              par la VM de suffixe « vm » (ou par PLUSIEURS VM si « vm » est un
 *              tableau : elles doivent toutes appartenir au MEME cluster). « env » (facultatif) distingue deux
 *              instances d'un meme SI sur un meme site (ex. PROD, PREPROD, QUAL).
 *              REGLE : toutes les instances d'un SI sur un site tournent sur des VMs
 *              d'un MEME cluster.
 *              Le SI n'a PAS de suffix : son ASSET_ID est global (siId(name)).
 *   duplicateSiLinks : (facultatif) l'instance renvoie deux fois le meme SI
 *              (cas signale cote OMEGA) : le code doit dedoublonner.
 *
 * buildSite ne cree PAS les assets SI (ils sont globaux, voir SIS plus bas) :
 * il produit les clusters, VMs, instances et les relations
 * FAIT TOURNER (cluster -> VM), HEBERGE (VM -> instance) et
 * INSTANCIE PAR (instance -> ID global du SI).
 */
function buildSite(def) {
  const clusters = def.clusters.map((c) =>
    cluster({
      id: String(def.base + c.suffix),
      name: c.name,
      platform: c.platform,
      entry: c.entry,
      update: c.update,
      dept: def.dept,
    })
  );
  const vms = def.vms.map((v) =>
    vm({
      id: String(def.base + v.suffix),
      name: v.name,
      os: v.os,
      entry: v.entry,
      update: v.update,
      dept: def.dept,
    })
  );

  // Instances : une par entree de def.sis, situees dans l'etablissement (DEPARTMENT_PATH).
  const siteDept = instanceDept(def.dept);
  const siteInstances = def.sis.map((s, i) => ({
    id: String(def.base + 300 + i),
    name: `${s.name}-${def.code}${s.env ? `-${s.env}` : ''}`,
    siName: s.name,
    vms: [].concat(s.vm),
  }));
  const instances = siteInstances.map((x) => instance({ id: x.id, name: x.name, dept: siteDept }));

  // Relations : cluster -FAIT TOURNER-> VM -HEBERGE-> instance -INSTANCIE PAR-> SI (ID global).
  const links = {};
  def.clusters.forEach((c) => {
    const parentId = String(def.base + c.suffix);
    links[parentId] = def.vms
      .filter((v) => v.cluster === c.suffix)
      .map((v) => ({ id: String(def.base + v.suffix), relation: 'FAIT TOURNER' }));
  });
  def.vms.forEach((v) => {
    const parentId = String(def.base + v.suffix);
    links[parentId] = siteInstances
      .filter((x) => x.vms.includes(v.suffix))
      .map((x) => ({ id: x.id, relation: 'HEBERGE' }));
  });
  siteInstances.forEach((x) => {
    const siRef = { id: siId(x.siName), relation: 'INSTANCIE PAR' };
    links[x.id] = def.duplicateSiLinks ? [siRef, { ...siRef }] : [siRef];
  });

  // Noms de SI references par ce site (pour savoir quels SI globaux creer).
  const siNames = [...new Set(def.sis.map((s) => s.name))];

  return { clusters, vms, instances, links, siNames };
}

// Definitions des 7 HIA -----------------------------------------------------

const SITES = [
  {
    base: 1000,
    code: 'BEG',
    dept: 'DSINS/PORTION CENTRALE/HIA BEGIN',
    duplicateSiLinks: true,
    clusters: [
      { suffix: 1, name: 'CL-BEGIN-01', platform: 'VMware vSphere 8.0', entry: '2021-06-14', update: '2026-10-28' },
      { suffix: 2, name: 'CL-BEGIN-02', platform: 'VMware vSphere 7.0 U3', entry: '2020-03-02', update: '2026-09-15' },
    ],
    vms: [
      { suffix: 101, name: 'VM-BEG-SINS-01', os: 'Windows Server 2019', entry: '2022-01-10', update: '2026-10-20', cluster: 1 },
      { suffix: 102, name: 'VM-BEG-HOP-01', os: 'Windows Server 2022', entry: '2023-05-18', update: '2026-10-22', cluster: 1 },
      { suffix: 103, name: 'VM-BEG-PACS-01', os: 'RHEL 9', entry: '2023-09-18', update: '2026-08-30', cluster: 1 },
      { suffix: 104, name: 'VM-BEG-GAP-01', os: 'RHEL 8', entry: '2021-11-04', update: '2026-07-11', cluster: 2 },
      { suffix: 105, name: 'VM-BEG-MSG-01', os: 'Windows Server 2019', entry: '2022-02-28', update: '2026-10-01', cluster: 2 },
      // 2e VM de HOPSIIA-BEG : une meme instance tourne sur plusieurs VM du MEME cluster.
      { suffix: 107, name: 'VM-BEG-HOP-02', os: 'Windows Server 2022', entry: '2023-05-18', update: '2026-10-22', cluster: 1 },
      // VM de l'instance de PREPROD de SIN-S (meme cluster que la PROD).
      { suffix: 108, name: 'VM-BEG-SINS-PP-01', os: 'Windows Server 2019', entry: '2024-02-12', update: '2026-10-20', cluster: 1 },
      // VM sans instance : doit etre ignoree.
      { suffix: 106, name: 'VM-BEG-ORPH-01', os: 'RHEL 8', entry: '2022-05-05', update: '2026-06-01', cluster: 2 },
    ],
    sis: [
      // SIN-S a deux instances a Begin : PROD et PREPROD.
      { suffix: 201, name: 'SIN-S', vm: 101, env: 'PROD' },
      { suffix: 201, name: 'SIN-S', vm: 108, env: 'PREPROD' },
      { suffix: 202, name: 'HOPSIIA', vm: [102, 107] },
      { suffix: 203, name: 'PACS', vm: 103 },
      { suffix: 204, name: 'GAP-Log', vm: 104 },
      { suffix: 205, name: 'Messagerie sécurisée', vm: 105 },
    ],
  },
  {
    base: 2000,
    code: 'PCY',
    dept: 'DSINS/PORTION CENTRALE/HIA PERCY',
    clusters: [
      { suffix: 1, name: 'CL-PERCY-01', platform: 'VMware vSphere 8.0', entry: '2021-01-20', update: '2026-10-10' },
      { suffix: 2, name: 'CL-PERCY-02', platform: 'VMware vSphere 7.0 U3', entry: '2019-09-12', update: '2026-06-18' },
    ],
    vms: [
      { suffix: 101, name: 'VM-PCY-SINS-01', os: 'Windows Server 2019', entry: '2022-03-01', update: '2026-10-05', cluster: 1 },
      { suffix: 102, name: 'VM-PCY-HOP-01', os: 'Windows Server 2022', entry: '2023-02-14', update: '2026-09-28', cluster: 1 },
      { suffix: 103, name: 'VM-PCY-PACS-01', os: 'RHEL 9', entry: '2023-07-07', update: '2026-08-12', cluster: 2 },
      { suffix: 104, name: 'VM-PCY-ERP-01', os: 'Windows Server 2019', entry: '2021-05-30', update: '2026-07-22', cluster: 2 },
      // SIN-S-PCY tourne sur 3 VM du cluster CL-PERCY-01.
      { suffix: 105, name: 'VM-PCY-SINS-02', os: 'Windows Server 2019', entry: '2022-03-01', update: '2026-10-05', cluster: 1 },
      { suffix: 106, name: 'VM-PCY-SINS-03', os: 'Windows Server 2019', entry: '2022-03-01', update: '2026-10-05', cluster: 1 },
      // VM de l'instance de PREPROD de HOPSIIA (meme cluster que la PROD).
      { suffix: 107, name: 'VM-PCY-HOP-PP-01', os: 'Windows Server 2022', entry: '2024-04-02', update: '2026-09-28', cluster: 1 },
    ],
    sis: [
      { suffix: 201, name: 'SIN-S', vm: [101, 105, 106] },
      // HOPSIIA a deux instances a Percy : PROD et PREPROD.
      { suffix: 202, name: 'HOPSIIA', vm: 102, env: 'PROD' },
      { suffix: 202, name: 'HOPSIIA', vm: 107, env: 'PREPROD' },
      { suffix: 203, name: 'PACS', vm: 103 },
      { suffix: 204, name: 'ERP RH', vm: 104 },
    ],
  },
  {
    base: 3000,
    code: 'STA',
    dept: 'DSINS/PORTION CENTRALE/HIA SAINTE-ANNE',
    clusters: [
      { suffix: 1, name: 'CL-STANNE-01', platform: 'VMware vSphere 8.0', entry: '2022-04-11', update: '2026-10-15' },
    ],
    vms: [
      { suffix: 101, name: 'VM-STA-SINS-01', os: 'Windows Server 2019', entry: '2022-06-01', update: '2026-10-09', cluster: 1 },
      { suffix: 104, name: 'VM-STA-SINS-02', os: 'Windows Server 2019', entry: '2022-06-01', update: '2026-10-09', cluster: 1 },
      { suffix: 105, name: 'VM-STA-SINS-03', os: 'Windows Server 2019', entry: '2022-06-01', update: '2026-10-09', cluster: 1 },
      { suffix: 106, name: 'VM-STA-SINS-PP-01', os: 'Windows Server 2019', entry: '2024-01-15', update: '2026-10-09', cluster: 1 },
      { suffix: 102, name: 'VM-STA-HOP-01', os: 'Windows Server 2022', entry: '2023-04-19', update: '2026-09-20', cluster: 1 },
      { suffix: 107, name: 'VM-STA-HOP-02', os: 'Windows Server 2022', entry: '2023-04-19', update: '2026-09-20', cluster: 1 },
      { suffix: 108, name: 'VM-STA-HOP-QUAL-01', os: 'Windows Server 2022', entry: '2024-03-04', update: '2026-09-20', cluster: 1 },
      { suffix: 103, name: 'VM-STA-GAP-01', os: 'RHEL 8', entry: '2021-10-22', update: '2026-06-30', cluster: 1 },
    ],
    sis: [
      // SIN-S : PROD (3 VMs) + PREPROD (1 VM).
      { suffix: 201, name: 'SIN-S', vm: [101, 104, 105], env: 'PROD' },
      { suffix: 201, name: 'SIN-S', vm: 106, env: 'PREPROD' },
      // HOPSIIA : PROD (2 VMs) + QUAL (1 VM).
      { suffix: 202, name: 'HOPSIIA', vm: [102, 107], env: 'PROD' },
      { suffix: 202, name: 'HOPSIIA', vm: 108, env: 'QUAL' },
      { suffix: 203, name: 'GAP-Log', vm: 103 },
    ],
  },
  {
    base: 4000,
    code: 'LAV',
    dept: 'DSINS/PORTION CENTRALE/HIA LAVERAN',
    clusters: [
      { suffix: 1, name: 'CL-LAVERAN-01', platform: 'VMware vSphere 8.0', entry: '2021-08-03', update: '2026-10-12' },
      { suffix: 2, name: 'CL-LAVERAN-02', platform: 'VMware vSphere 8.0', entry: '2023-02-20', update: '2026-10-12' },
    ],
    vms: [
      { suffix: 101, name: 'VM-LAV-SINS-01', os: 'Windows Server 2019', entry: '2022-02-11', update: '2026-10-02', cluster: 1 },
      { suffix: 104, name: 'VM-LAV-SINS-02', os: 'Windows Server 2019', entry: '2022-02-11', update: '2026-10-02', cluster: 1 },
      { suffix: 105, name: 'VM-LAV-SINS-PP-01', os: 'Windows Server 2019', entry: '2024-05-06', update: '2026-10-02', cluster: 1 },
      { suffix: 102, name: 'VM-LAV-HOP-01', os: 'Windows Server 2022', entry: '2023-06-25', update: '2026-09-11', cluster: 1 },
      { suffix: 106, name: 'VM-LAV-HOP-02', os: 'Windows Server 2022', entry: '2023-06-25', update: '2026-09-11', cluster: 1 },
      { suffix: 107, name: 'VM-LAV-HOP-03', os: 'Windows Server 2022', entry: '2023-06-25', update: '2026-09-11', cluster: 1 },
      { suffix: 108, name: 'VM-LAV-HOP-04', os: 'Windows Server 2022', entry: '2023-06-25', update: '2026-09-11', cluster: 1 },
      { suffix: 103, name: 'VM-LAV-PACS-01', os: 'RHEL 9', entry: '2023-10-01', update: '2026-08-05', cluster: 2 },
      { suffix: 109, name: 'VM-LAV-PACS-PP-01', os: 'RHEL 9', entry: '2024-06-10', update: '2026-08-05', cluster: 2 },
    ],
    sis: [
      // SIN-S : PROD (2 VMs) + PREPROD (1 VM).
      { suffix: 201, name: 'SIN-S', vm: [101, 104], env: 'PROD' },
      { suffix: 201, name: 'SIN-S', vm: 105, env: 'PREPROD' },
      // HOPSIIA : une instance sur 4 VMs.
      { suffix: 202, name: 'HOPSIIA', vm: [102, 106, 107, 108] },
      // PACS : PROD + PREPROD sur le cluster CL-LAVERAN-02.
      { suffix: 203, name: 'PACS', vm: 103, env: 'PROD' },
      { suffix: 203, name: 'PACS', vm: 109, env: 'PREPROD' },
    ],
  },
  {
    base: 5000,
    code: 'LEG',
    dept: 'DSINS/PORTION CENTRALE/HIA LEGOUEST',
    clusters: [
      { suffix: 1, name: 'CL-LEGOUEST-01', platform: 'VMware vSphere 7.0 U3', entry: '2020-11-18', update: '2026-09-30' },
      { suffix: 2, name: 'CL-LEGOUEST-02', platform: 'VMware vSphere 8.0', entry: '2022-07-09', update: '2026-10-19' },
    ],
    vms: [
      { suffix: 101, name: 'VM-LEG-SINS-01', os: 'Windows Server 2019', entry: '2022-01-25', update: '2026-10-07', cluster: 1 },
      { suffix: 105, name: 'VM-LEG-SINS-02', os: 'Windows Server 2019', entry: '2022-01-25', update: '2026-10-07', cluster: 1 },
      { suffix: 106, name: 'VM-LEG-SINS-PP-01', os: 'Windows Server 2019', entry: '2024-02-01', update: '2026-10-07', cluster: 1 },
      { suffix: 102, name: 'VM-LEG-HOP-01', os: 'Windows Server 2022', entry: '2023-03-30', update: '2026-09-18', cluster: 1 },
      { suffix: 107, name: 'VM-LEG-HOP-02', os: 'Windows Server 2022', entry: '2023-03-30', update: '2026-09-18', cluster: 1 },
      { suffix: 108, name: 'VM-LEG-HOP-03', os: 'Windows Server 2022', entry: '2023-03-30', update: '2026-09-18', cluster: 1 },
      { suffix: 103, name: 'VM-LEG-GAP-01', os: 'RHEL 8', entry: '2021-12-12', update: '2026-07-01', cluster: 2 },
      { suffix: 109, name: 'VM-LEG-GAP-QUAL-01', os: 'RHEL 8', entry: '2024-04-15', update: '2026-07-01', cluster: 2 },
      { suffix: 104, name: 'VM-LEG-TEL-01', os: 'Windows Server 2019', entry: '2022-09-02', update: '2026-08-21', cluster: 2 },
      { suffix: 110, name: 'VM-LEG-TEL-02', os: 'Windows Server 2019', entry: '2022-09-02', update: '2026-08-21', cluster: 2 },
    ],
    sis: [
      // SIN-S : PROD (2 VMs) + PREPROD (1 VM).
      { suffix: 201, name: 'SIN-S', vm: [101, 105], env: 'PROD' },
      { suffix: 201, name: 'SIN-S', vm: 106, env: 'PREPROD' },
      // HOPSIIA : une instance sur 3 VMs.
      { suffix: 202, name: 'HOPSIIA', vm: [102, 107, 108] },
      // GAP-Log : PROD + QUAL sur CL-LEGOUEST-02.
      { suffix: 203, name: 'GAP-Log', vm: 103, env: 'PROD' },
      { suffix: 203, name: 'GAP-Log', vm: 109, env: 'QUAL' },
      // Telephonie IP : une instance sur 2 VMs.
      { suffix: 204, name: 'Téléphonie IP', vm: [104, 110] },
    ],
  },
  {
    base: 6000,
    code: 'CLT',
    dept: 'DSINS/PORTION CENTRALE/HIA CLERMONT-TONNERRE',
    clusters: [
      { suffix: 1, name: 'CL-CLERMONT-01', platform: 'VMware vSphere 8.0', entry: '2022-02-02', update: '2026-10-08' },
      { suffix: 2, name: 'CL-CLERMONT-02', platform: 'VMware vSphere 8.0', entry: '2023-09-12', update: '2026-10-08' },
    ],
    vms: [
      { suffix: 101, name: 'VM-CLT-SINS-01', os: 'Windows Server 2019', entry: '2022-05-05', update: '2026-09-25', cluster: 1 },
      { suffix: 103, name: 'VM-CLT-SINS-02', os: 'Windows Server 2019', entry: '2022-05-05', update: '2026-09-25', cluster: 1 },
      { suffix: 104, name: 'VM-CLT-SINS-03', os: 'Windows Server 2019', entry: '2022-05-05', update: '2026-09-25', cluster: 1 },
      { suffix: 105, name: 'VM-CLT-SINS-04', os: 'Windows Server 2019', entry: '2022-05-05', update: '2026-09-25', cluster: 1 },
      { suffix: 102, name: 'VM-CLT-HOP-01', os: 'Windows Server 2022', entry: '2023-08-08', update: '2026-09-02', cluster: 2 },
      { suffix: 106, name: 'VM-CLT-HOP-02', os: 'Windows Server 2022', entry: '2023-08-08', update: '2026-09-02', cluster: 2 },
      { suffix: 107, name: 'VM-CLT-HOP-PP-01', os: 'Windows Server 2022', entry: '2024-07-01', update: '2026-09-02', cluster: 2 },
    ],
    sis: [
      // SIN-S : une instance sur 4 VMs.
      { suffix: 201, name: 'SIN-S', vm: [101, 103, 104, 105] },
      // HOPSIIA : PROD (2 VMs) + PREPROD (1 VM) sur CL-CLERMONT-02.
      { suffix: 202, name: 'HOPSIIA', vm: [102, 106], env: 'PROD' },
      { suffix: 202, name: 'HOPSIIA', vm: 107, env: 'PREPROD' },
    ],
  },
  {
    base: 7000,
    code: 'RPQ',
    dept: 'DSINS/PORTION CENTRALE/HIA ROBERT PICQUE',
    clusters: [
      { suffix: 1, name: 'CL-PICQUE-01', platform: 'VMware vSphere 8.0', entry: '2021-03-16', update: '2026-10-14' },
      { suffix: 2, name: 'CL-PICQUE-02', platform: 'VMware vSphere 7.0 U3', entry: '2020-06-21', update: '2026-07-28' },
    ],
    vms: [
      { suffix: 101, name: 'VM-RPQ-SINS-01', os: 'Windows Server 2019', entry: '2022-04-14', update: '2026-10-03', cluster: 1 },
      { suffix: 106, name: 'VM-RPQ-SINS-02', os: 'Windows Server 2019', entry: '2022-04-14', update: '2026-10-03', cluster: 1 },
      { suffix: 107, name: 'VM-RPQ-SINS-PP-01', os: 'Windows Server 2019', entry: '2024-01-22', update: '2026-10-03', cluster: 1 },
      { suffix: 102, name: 'VM-RPQ-HOP-01', os: 'Windows Server 2022', entry: '2023-01-27', update: '2026-09-09', cluster: 1 },
      { suffix: 105, name: 'VM-RPQ-HOP-02', os: 'Windows Server 2022', entry: '2023-01-27', update: '2026-09-09', cluster: 1 },
      { suffix: 108, name: 'VM-RPQ-HOP-QUAL-01', os: 'Windows Server 2022', entry: '2024-03-18', update: '2026-09-09', cluster: 1 },
      { suffix: 103, name: 'VM-RPQ-PACS-01', os: 'RHEL 9', entry: '2023-11-11', update: '2026-08-17', cluster: 2 },
      { suffix: 109, name: 'VM-RPQ-PACS-02', os: 'RHEL 9', entry: '2023-11-11', update: '2026-08-17', cluster: 2 },
      { suffix: 110, name: 'VM-RPQ-PACS-03', os: 'RHEL 9', entry: '2023-11-11', update: '2026-08-17', cluster: 2 },
      { suffix: 104, name: 'VM-RPQ-GAP-01', os: 'RHEL 8', entry: '2021-09-19', update: '2026-06-24', cluster: 2 },
      { suffix: 111, name: 'VM-RPQ-GAP-PP-01', os: 'RHEL 8', entry: '2024-05-27', update: '2026-06-24', cluster: 2 },
    ],
    sis: [
      // SIN-S : PROD (2 VMs) + PREPROD (1 VM).
      { suffix: 201, name: 'SIN-S', vm: [101, 106], env: 'PROD' },
      { suffix: 201, name: 'SIN-S', vm: 107, env: 'PREPROD' },
      // HOPSIIA : PROD (2 VMs) + QUAL (1 VM).
      { suffix: 202, name: 'HOPSIIA', vm: [102, 105], env: 'PROD' },
      { suffix: 202, name: 'HOPSIIA', vm: 108, env: 'QUAL' },
      // PACS : une instance sur 3 VMs.
      { suffix: 203, name: 'PACS', vm: [103, 109, 110] },
      // GAP-Log : PROD + PREPROD sur CL-PICQUE-02.
      { suffix: 204, name: 'GAP-Log', vm: 104, env: 'PROD' },
      { suffix: 204, name: 'GAP-Log', vm: 111, env: 'PREPROD' },
    ],
  },
  // --- Datacenters (traites comme des etablissements) ---------------------
  {
    base: 8000,
    code: 'DC1',
    dept: 'DSINS/HEBERGEMENT/DATACENTER DC1',
    clusters: [
      { suffix: 1, name: 'CL-DC1-PROD-01', platform: 'VMware vSphere 8.0', entry: '2021-02-01', update: '2026-10-25' },
      { suffix: 2, name: 'CL-DC1-PROD-02', platform: 'VMware vSphere 8.0', entry: '2021-02-01', update: '2026-10-25' },
    ],
    vms: [
      { suffix: 101, name: 'VM-DC1-HOP-01', os: 'Windows Server 2022', entry: '2022-01-10', update: '2026-10-20', cluster: 1 },
      { suffix: 102, name: 'VM-DC1-ERP-01', os: 'Windows Server 2019', entry: '2022-03-15', update: '2026-10-18', cluster: 1 },
      { suffix: 103, name: 'VM-DC1-MSG-01', os: 'RHEL 9', entry: '2023-04-20', update: '2026-09-30', cluster: 2 },
      { suffix: 104, name: 'VM-DC1-SINS-01', os: 'Windows Server 2019', entry: '2022-07-07', update: '2026-10-11', cluster: 2 },
      // HOPSIIA-DC1 tourne sur 4 VM du cluster CL-DC1-PROD-01.
      { suffix: 105, name: 'VM-DC1-HOP-02', os: 'Windows Server 2022', entry: '2022-01-10', update: '2026-10-20', cluster: 1 },
      { suffix: 106, name: 'VM-DC1-HOP-03', os: 'Windows Server 2022', entry: '2022-01-10', update: '2026-10-20', cluster: 1 },
      { suffix: 107, name: 'VM-DC1-HOP-04', os: 'Windows Server 2022', entry: '2022-01-10', update: '2026-10-20', cluster: 1 },
    ],
    sis: [
      { suffix: 201, name: 'HOPSIIA', vm: [101, 105, 106, 107] },
      { suffix: 202, name: 'ERP RH', vm: 102 },
      { suffix: 203, name: 'Messagerie sécurisée', vm: 103 },
      { suffix: 204, name: 'SIN-S', vm: 104 },
    ],
  },
  {
    base: 9000,
    code: 'DC2',
    dept: 'DSINS/HEBERGEMENT/DATACENTER DC2',
    clusters: [
      { suffix: 1, name: 'CL-DC2-PROD-01', platform: 'VMware vSphere 8.0', entry: '2021-05-12', update: '2026-10-22' },
      // Second cluster de DC2 : n'heberge aucun SI (ignore par l'application).
      { suffix: 2, name: 'CL-DC2-QUAL-01', platform: 'VMware vSphere 7.0 U3', entry: '2020-10-05', update: '2026-08-14' },
    ],
    vms: [
      { suffix: 101, name: 'VM-DC2-HOP-01', os: 'Windows Server 2022', entry: '2022-02-18', update: '2026-10-09', cluster: 1 },
      { suffix: 102, name: 'VM-DC2-PACS-01', os: 'RHEL 9', entry: '2023-06-01', update: '2026-09-15', cluster: 1 },
      { suffix: 103, name: 'VM-DC2-HOP-QUAL-01', os: 'Windows Server 2022', entry: '2023-09-10', update: '2026-07-20', cluster: 1 },
    ],
    sis: [
      { suffix: 201, name: 'HOPSIIA', vm: 101, env: 'PROD' },
      { suffix: 202, name: 'PACS', vm: 102 },
      // HOPSIIA a deux instances a DC2 (PROD et QUAL), sur le MEME cluster :
      // toutes les instances d'un SI tournent sur le meme cluster d'un etablissement.
      { suffix: 201, name: 'HOPSIIA', vm: 103, env: 'QUAL' },
    ],
  },
  {
    base: 10000,
    code: 'DC3',
    dept: 'DSINS/HEBERGEMENT/DATACENTER DC3',
    clusters: [
      { suffix: 1, name: 'CL-DC3-PROD-01', platform: 'VMware vSphere 8.0', entry: '2022-03-30', update: '2026-10-16' },
      { suffix: 2, name: 'CL-DC3-PROD-02', platform: 'VMware vSphere 8.0', entry: '2023-05-15', update: '2026-10-16' },
    ],
    vms: [
      { suffix: 101, name: 'VM-DC3-SINS-01', os: 'Windows Server 2019', entry: '2022-08-22', update: '2026-10-04', cluster: 1 },
      { suffix: 103, name: 'VM-DC3-SINS-02', os: 'Windows Server 2019', entry: '2022-08-22', update: '2026-10-04', cluster: 1 },
      { suffix: 104, name: 'VM-DC3-SINS-03', os: 'Windows Server 2019', entry: '2022-08-22', update: '2026-10-04', cluster: 1 },
      { suffix: 105, name: 'VM-DC3-SINS-PP-01', os: 'Windows Server 2019', entry: '2024-02-19', update: '2026-10-04', cluster: 1 },
      { suffix: 102, name: 'VM-DC3-TEL-01', os: 'Windows Server 2019', entry: '2023-01-12', update: '2026-09-01', cluster: 2 },
      { suffix: 107, name: 'VM-DC3-TEL-02', os: 'Windows Server 2019', entry: '2023-01-12', update: '2026-09-01', cluster: 2 },
      { suffix: 106, name: 'VM-DC3-TEL-QUAL-01', os: 'Windows Server 2019', entry: '2024-04-08', update: '2026-09-01', cluster: 2 },
    ],
    sis: [
      // SIN-S : PROD (3 VMs) + PREPROD (1 VM).
      { suffix: 201, name: 'SIN-S', vm: [101, 103, 104], env: 'PROD' },
      { suffix: 201, name: 'SIN-S', vm: 105, env: 'PREPROD' },
      // Telephonie IP : PROD (2 VMs) + QUAL (1 VM) sur CL-DC3-PROD-02.
      { suffix: 202, name: 'Téléphonie IP', vm: [102, 107], env: 'PROD' },
      { suffix: 202, name: 'Téléphonie IP', vm: 106, env: 'QUAL' },
    ],
  },
];

// --- ENRICHISSEMENT : SI supplementaires repartis sur plusieurs sites -------
// Chaque entree cree UNE instance d'un SI sur le site, et ses VMs (suffixes a
// partir de 150, sans collision avec les VMs existantes). Regles respectees :
// au plus 2 instances par SI et par site, au plus 4 VMs par instance, toutes les
// instances d'un SI sur un site sur le MEME cluster (« cluster » = suffixe).
//   { si, cluster, env?, vms: [tag, ...] }  -> VMs nommees VM-<code>-<tag>
const ENRICHISSEMENT = {
  BEG: [
    { si: 'SIL-Labo', cluster: 1, env: 'PROD', vms: ['LAB-01', 'LAB-02'] },
    { si: 'SIL-Labo', cluster: 1, env: 'PREPROD', vms: ['LAB-PP-01'] },
    { si: 'Pharma-SSA', cluster: 2, vms: ['PHA-01'] },
    { si: 'Supervision', cluster: 2, vms: ['SUP-01'] },
    { si: 'Urgences-SAU', cluster: 1, env: 'PROD', vms: ['SAU-01', 'SAU-02'] },
    { si: 'Urgences-SAU', cluster: 1, env: 'PREPROD', vms: ['SAU-PP-01'] },
  ],
  PCY: [
    { si: 'SIL-Labo', cluster: 1, vms: ['LAB-01'] },
    { si: 'RIS-Imagerie', cluster: 2, vms: ['RIS-01', 'RIS-02'] },
    { si: 'GED-Doc', cluster: 2, vms: ['GED-01'] },
    { si: 'Urgences-SAU', cluster: 1, vms: ['SAU-01'] },
  ],
  STA: [
    { si: 'SIL-Labo', cluster: 1, vms: ['LAB-01'] },
    { si: 'GED-Doc', cluster: 1, vms: ['GED-01', 'GED-02'] },
    { si: 'Urgences-SAU', cluster: 1, vms: ['SAU-01'] },
  ],
  LAV: [
    { si: 'SIL-Labo', cluster: 1, vms: ['LAB-01'] },
    { si: 'RIS-Imagerie', cluster: 2, vms: ['RIS-01'] },
  ],
  LEG: [
    { si: 'Pharma-SSA', cluster: 2, vms: ['PHA-01', 'PHA-02'] },
    { si: 'Urgences-SAU', cluster: 1, vms: ['SAU-01'] },
  ],
  CLT: [
    { si: 'Pharma-SSA', cluster: 1, vms: ['PHA-01'] },
    { si: 'GED-Doc', cluster: 2, vms: ['GED-01'] },
    { si: 'Urgences-SAU', cluster: 2, vms: ['SAU-01', 'SAU-02'] },
  ],
  RPQ: [
    { si: 'SIL-Labo', cluster: 1, vms: ['LAB-01'] },
    { si: 'RIS-Imagerie', cluster: 2, vms: ['RIS-01'] },
    { si: 'Urgences-SAU', cluster: 1, vms: ['SAU-01', 'SAU-02'] },
  ],
  DC1: [
    { si: 'Pharma-SSA', cluster: 1, env: 'PROD', vms: ['PHA-01', 'PHA-02'] },
    { si: 'Pharma-SSA', cluster: 1, env: 'QUAL', vms: ['PHA-QUAL-01'] },
    { si: 'Annuaire AD', cluster: 2, vms: ['AD-01', 'AD-02', 'AD-03'] },
    { si: 'Supervision', cluster: 2, vms: ['SUP-01'] },
  ],
  DC2: [
    { si: 'RIS-Imagerie', cluster: 1, vms: ['RIS-01'] },
    { si: 'Annuaire AD', cluster: 1, vms: ['AD-01', 'AD-02'] },
    { si: 'GED-Doc', cluster: 1, env: 'PROD', vms: ['GED-01'] },
    { si: 'GED-Doc', cluster: 1, env: 'QUAL', vms: ['GED-QUAL-01'] },
  ],
  DC3: [
    { si: 'Annuaire AD', cluster: 1, env: 'PROD', vms: ['AD-01', 'AD-02'] },
    { si: 'Annuaire AD', cluster: 1, env: 'PREPROD', vms: ['AD-PP-01'] },
    { si: 'Supervision', cluster: 2, vms: ['SUP-01', 'SUP-02'] },
  ],
};

// Systeme d'exploitation fictif selon le type de VM.
const OS_BY_TAG = { LAB: 'RHEL 9', PHA: 'Windows Server 2022', RIS: 'RHEL 9', AD: 'Windows Server 2022', SUP: 'RHEL 9', GED: 'Windows Server 2019', SAU: 'Windows Server 2022' };

SITES.forEach((def) => {
  let suffix = 150;
  (ENRICHISSEMENT[def.code] || []).forEach((e) => {
    const vmSuffixes = e.vms.map((tag) => {
      def.vms.push({
        suffix,
        name: `VM-${def.code}-${tag}`,
        os: OS_BY_TAG[tag.split('-')[0]] || 'RHEL 9',
        entry: '2024-01-08',
        update: '2026-10-15',
        cluster: e.cluster,
      });
      return suffix++;
    });
    def.sis.push({ name: e.si, vm: vmSuffixes, ...(e.env ? { env: e.env } : {}) });
  });
});

// --- Agregation de tous les sites -----------------------------------------

const CLUSTERS = [];
const VMS = [];
const SIS = [];
const INSTANCES = [];
const LINKS = {};

// Noms de SI references par au moins un site (pour creer les SI globaux).
const referencedSiNames = new Set();

SITES.forEach((def) => {
  const { clusters, vms, instances, links, siNames } = buildSite(def);
  CLUSTERS.push(...clusters);
  VMS.push(...vms);
  INSTANCES.push(...instances);
  Object.assign(LINKS, links);
  siNames.forEach((n) => referencedSiNames.add(n));
});

// SI globaux : un seul asset par nom, ASSET_ID unique partage par tous les
// sites. Leur rattachement a un site se deduit de leurs VMs (pas du
// DEPARTMENT_PATH), on met donc une valeur nationale neutre.
const SI_DEPT = 'DSINS/PORTION CENTRALE';
referencedSiNames.forEach((name) => {
  const meta = SI_CATALOG[name] || {};
  SIS.push(
    si({
      id: siId(name),
      name,
      type: meta.type,
      role: meta.role,
      editeur: meta.editeur,
      users: meta.users,
      zone: meta.zone,
      dept: SI_DEPT,
    })
  );
});

// --- Cas limites (doivent etre ignores par l'application) -----------------
// Instance sans SI, hebergee par une VM de Begin.
INSTANCES.push(instance({ id: '1390', name: 'ORPHELINE-BEG', dept: 'DSINS/SIT/DIE/HIA BEGIN' }));
LINKS['1101'].push({ id: '1390', relation: 'HEBERGE' });
// Instance hors des sites de la carte.
INSTANCES.push(instance({ id: '1391', name: 'HOPSIIA-INCONNU', dept: 'DSINS/SIT/DIE/HIA INCONNU' }));
LINKS['1102'].push({ id: '1391', relation: 'HEBERGE' });
LINKS['1391'] = [{ id: siId('HOPSIIA'), relation: 'INSTANCIE PAR' }];
// Instance liee a un SI mais sans VM.
INSTANCES.push(instance({ id: '1392', name: 'PACS-SANS-VM', dept: 'DSINS/SIT/DIE/HIA BEGIN' }));
LINKS['1392'] = [{ id: siId('PACS'), relation: 'INSTANCIE PAR' }];
// SI sans aucune instance.
SIS.push(si({ id: '40099', name: 'Archives (sans instance)', type: 'SI métier', role: 'National — SSA', editeur: 'Industriel H', dept: SI_DEPT }));

// Index global par ASSET_ID pour le detail et la construction des liens.
const BY_ID = new Map();
[...CLUSTERS, ...VMS, ...INSTANCES, ...SIS].forEach((a) => BY_ID.set(a.ASSET_ID, a));

// --- API interne consommee par omegaClient en mode mock -------------------

/** Liste des records correspondant a un ARTICLE_MODEL (comparaison tolerante). */
export function mockListByArticleModel(articleModel) {
  const norm = String(articleModel).replace(/\u00A0/g, ' ').trim().toLowerCase();
  if (norm === 'cluster de virtualisation') return CLUSTERS;
  if (norm === 'serveur virtuel') return VMS;
  if (norm === 'application') return SIS;
  if (norm === 'instance') return INSTANCES;
  return [];
}

/** Detail d'un asset. Renvoie null si inconnu. */
export function mockGetAsset(assetId) {
  return BY_ID.get(String(assetId)) || null;
}

/**
 * Reponse brute (JSON sous forme de texte) de .../configuration-items/{id}/comment_asset
 * pour un SI. COMMENT_ASSET est vide si le SI n'a pas de commentaire.
 */
export function mockGetAssetComment(assetId) {
  const meta = Object.values(SI_CATALOG).find((m) => m.id === String(assetId));
  // Meme structure que la vraie reponse OMEGA : HREF, COMMENT_ASSET, PARENT_HREF.
  return JSON.stringify({
    HREF: `mock://configuration-items/${assetId}/comment_asset`,
    COMMENT_ASSET: meta?.comment ?? '',
    PARENT_HREF: `mock://configuration-items/${assetId}`,
  });
}

/** Configuration-item d'un asset (meme ID que l'asset). Renvoie null si inconnu. */
export function mockGetConfigurationItem(assetId) {
  return BY_ID.get(String(assetId)) || null;
}

/** Enregistrements item-links (format OMEGA) ou l'asset est le PARENT_CI. */
export function mockItemLinks(assetId) {
  const id = String(assetId);
  const childLinks = LINKS[id] || [];
  const RELATION_IDS = { 'FAIT TOURNER': '263', HEBERGE: '264', 'INSTANCIE PAR': '265' };
  const parent = BY_ID.get(id);
  const summary = (a) =>
    a
      ? {
          ASSET_ID: a.ASSET_ID,
          ASSET_LABEL: a.ASSET_LABEL ?? '',
          ASSET_TAG: a.ASSET_TAG ?? ' -',
          NETWORK_IDENTIFIER: a.NETWORK_IDENTIFIER ?? '',
          ENTRY_DATE: a.ENTRY_DATE ?? '',
          INSTALLATION_DATE: a.INSTALLATION_DATE ?? '',
          SERIAL_NUMBER: a.SERIAL_NUMBER ?? ' -',
        }
      : { ASSET_ID: id };

  return childLinks.map(({ id: childId, relation }) => ({
    HREF: `mock://configuration-items/${childId}`,
    BLOCKING: '',
    CHILD_CI_ID: childId,
    PARENT_CI_ID: id,
    PARENT_HREF: `mock://configuration-items/${id}`,
    RELATION_TYPE_ID: RELATION_IDS[relation],
    RELATION_TYPE: { REFERENCE_FR: relation, REFERENCE_ID: RELATION_IDS[relation] },
    PARENT_CI: summary(parent),
    CHILD_CI: summary(BY_ID.get(childId)),
    USER_CHILD_CI: {},
    USER_PARENT_CI: {},
  }));
}
