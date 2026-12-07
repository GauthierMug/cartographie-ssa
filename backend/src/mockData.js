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
 * Dans chaque plage : clusters x0xx, VMs x1xx, SI x2xx.
 * ------------------------------------------------------------------------ */

/* Catalogue de SI. IMPORTANT : un SI a UN SEUL ASSET_ID global, partage par
 * tous les sites. La presence multi-sites se deduit de ses VMs (chacune sur un
 * cluster d'un site donne), pas d'un asset SI par site. */
const SI_CATALOG = {
  // « zone » = Zone fonctionnelle (JENKINS_FIELD_2). Valeurs fictives ; « Téléphonie IP »
  // n'en a volontairement pas, pour tester le cas « non renseignee ».
  'SIN-S': { id: '40001', type: 'SI métier', role: 'Local — HIA', editeur: 'Industriel A', users: 'Praticiens, secrétariat médical', zone: 'Dossier patient' },
  HOPSIIA: { id: '40002', type: 'SI métier', role: 'National — SSA', editeur: 'Industriel B', users: 'Personnel hospitalier', zone: 'Dossier patient' },
  PACS: { id: '40003', type: 'SI métier', role: 'Local — HIA', editeur: 'Industriel C', zone: 'Imagerie médicale' },
  'ERP RH': { id: '40004', type: 'SI technique', role: 'National — SSA', editeur: 'Industriel D', users: 'Service RH', zone: 'Ressources humaines' },
  'GAP-Log': { id: '40005', type: 'SI technique', role: 'Local — HIA', editeur: 'Industriel E', zone: 'Logistique' },
  'Messagerie sécurisée': { id: '40006', type: 'SI technique', role: 'National — SSA', editeur: 'Industriel F', users: 'Ensemble des agents', zone: 'Communication' },
  'Téléphonie IP': { id: '40007', type: 'SI technique', role: 'Local — HIA', editeur: 'Industriel G' },
};

// ASSET_ID global d'un SI a partir de son nom.
const siId = (name) => (SI_CATALOG[name] && SI_CATALOG[name].id) || `SI-${name}`;

/**
 * Construit les assets et relations d'un HIA.
 * @param {object} def Definition du site.
 *   base   : prefixe numerique des ASSET_ID (ex. 1000 pour Begin)
 *   code   : trigramme utilise dans les noms (ex. BEG)
 *   dept   : DEPARTMENT_PATH (doit contenir le mot-cle de rattachement)
 *   clusters : [{ suffix, name, platform, entry, update }]
 *   vms      : [{ suffix, name, os, entry, update, cluster }]  cluster = suffix du cluster parent
 *   sis      : [{ name, vm }]  vm = suffix de la VM parente ; name doit exister dans SI_CATALOG.
 *              Le SI n'a PAS de suffix : son ASSET_ID est global (siId(name)).
 *
 * buildSite ne cree PAS les assets SI (ils sont globaux, voir SIS plus bas) :
 * il ne produit que clusters, VMs et les relations FAIT TOURNER vers l'ID
 * global du SI.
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

  // Relations FAIT TOURNER : cluster -> VMs, puis VM -> SI (ID global du SI).
  const links = {};
  def.clusters.forEach((c) => {
    const parentId = String(def.base + c.suffix);
    links[parentId] = def.vms
      .filter((v) => v.cluster === c.suffix)
      .map((v) => String(def.base + v.suffix));
  });
  def.vms.forEach((v) => {
    const parentId = String(def.base + v.suffix);
    links[parentId] = def.sis
      .filter((s) => s.vm === v.suffix)
      .map((s) => siId(s.name));
  });

  // Noms de SI references par ce site (pour savoir quels SI globaux creer).
  const siNames = [...new Set(def.sis.map((s) => s.name))];

  return { clusters, vms, links, siNames };
}

// Definitions des 7 HIA -----------------------------------------------------

const SITES = [
  {
    base: 1000,
    code: 'BEG',
    dept: 'DSINS/PORTION CENTRALE/HIA BEGIN',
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
    ],
    sis: [
      { suffix: 201, name: 'SIN-S', vm: 101 },
      { suffix: 202, name: 'HOPSIIA', vm: 102 },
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
    ],
    sis: [
      { suffix: 201, name: 'SIN-S', vm: 101 },
      { suffix: 202, name: 'HOPSIIA', vm: 102 },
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
      { suffix: 102, name: 'VM-STA-HOP-01', os: 'Windows Server 2022', entry: '2023-04-19', update: '2026-09-20', cluster: 1 },
      { suffix: 103, name: 'VM-STA-GAP-01', os: 'RHEL 8', entry: '2021-10-22', update: '2026-06-30', cluster: 1 },
    ],
    sis: [
      { suffix: 201, name: 'SIN-S', vm: 101 },
      { suffix: 202, name: 'HOPSIIA', vm: 102 },
      { suffix: 203, name: 'GAP-Log', vm: 103 },
    ],
  },
  {
    base: 4000,
    code: 'LAV',
    dept: 'DSINS/PORTION CENTRALE/HIA LAVERAN',
    clusters: [
      { suffix: 1, name: 'CL-LAVERAN-01', platform: 'VMware vSphere 8.0', entry: '2021-08-03', update: '2026-10-12' },
    ],
    vms: [
      { suffix: 101, name: 'VM-LAV-SINS-01', os: 'Windows Server 2019', entry: '2022-02-11', update: '2026-10-02', cluster: 1 },
      { suffix: 102, name: 'VM-LAV-HOP-01', os: 'Windows Server 2022', entry: '2023-06-25', update: '2026-09-11', cluster: 1 },
      { suffix: 103, name: 'VM-LAV-PACS-01', os: 'RHEL 9', entry: '2023-10-01', update: '2026-08-05', cluster: 1 },
    ],
    sis: [
      { suffix: 201, name: 'SIN-S', vm: 101 },
      { suffix: 202, name: 'HOPSIIA', vm: 102 },
      { suffix: 203, name: 'PACS', vm: 103 },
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
      { suffix: 102, name: 'VM-LEG-HOP-01', os: 'Windows Server 2022', entry: '2023-03-30', update: '2026-09-18', cluster: 1 },
      { suffix: 103, name: 'VM-LEG-GAP-01', os: 'RHEL 8', entry: '2021-12-12', update: '2026-07-01', cluster: 2 },
      { suffix: 104, name: 'VM-LEG-TEL-01', os: 'Windows Server 2019', entry: '2022-09-02', update: '2026-08-21', cluster: 2 },
    ],
    sis: [
      { suffix: 201, name: 'SIN-S', vm: 101 },
      { suffix: 202, name: 'HOPSIIA', vm: 102 },
      { suffix: 203, name: 'GAP-Log', vm: 103 },
      { suffix: 204, name: 'Téléphonie IP', vm: 104 },
    ],
  },
  {
    base: 6000,
    code: 'CLT',
    dept: 'DSINS/PORTION CENTRALE/HIA CLERMONT-TONNERRE',
    clusters: [
      { suffix: 1, name: 'CL-CLERMONT-01', platform: 'VMware vSphere 8.0', entry: '2022-02-02', update: '2026-10-08' },
    ],
    vms: [
      { suffix: 101, name: 'VM-CLT-SINS-01', os: 'Windows Server 2019', entry: '2022-05-05', update: '2026-09-25', cluster: 1 },
      { suffix: 102, name: 'VM-CLT-HOP-01', os: 'Windows Server 2022', entry: '2023-08-08', update: '2026-09-02', cluster: 1 },
    ],
    sis: [
      { suffix: 201, name: 'SIN-S', vm: 101 },
      { suffix: 202, name: 'HOPSIIA', vm: 102 },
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
      { suffix: 102, name: 'VM-RPQ-HOP-01', os: 'Windows Server 2022', entry: '2023-01-27', update: '2026-09-09', cluster: 1 },
      { suffix: 103, name: 'VM-RPQ-PACS-01', os: 'RHEL 9', entry: '2023-11-11', update: '2026-08-17', cluster: 2 },
      { suffix: 104, name: 'VM-RPQ-GAP-01', os: 'RHEL 8', entry: '2021-09-19', update: '2026-06-24', cluster: 2 },
    ],
    sis: [
      { suffix: 201, name: 'SIN-S', vm: 101 },
      { suffix: 202, name: 'HOPSIIA', vm: 102 },
      { suffix: 203, name: 'PACS', vm: 103 },
      { suffix: 204, name: 'GAP-Log', vm: 104 },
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
    ],
    sis: [
      { suffix: 201, name: 'HOPSIIA', vm: 101 },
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
      { suffix: 2, name: 'CL-DC2-QUAL-01', platform: 'VMware vSphere 7.0 U3', entry: '2020-10-05', update: '2026-08-14' },
    ],
    vms: [
      { suffix: 101, name: 'VM-DC2-HOP-01', os: 'Windows Server 2022', entry: '2022-02-18', update: '2026-10-09', cluster: 1 },
      { suffix: 102, name: 'VM-DC2-PACS-01', os: 'RHEL 9', entry: '2023-06-01', update: '2026-09-15', cluster: 1 },
      { suffix: 103, name: 'VM-DC2-HOP-QUAL-01', os: 'Windows Server 2022', entry: '2023-09-10', update: '2026-07-20', cluster: 2 },
    ],
    sis: [
      { suffix: 201, name: 'HOPSIIA', vm: 101 },
      { suffix: 202, name: 'PACS', vm: 102 },
      // HOPSIIA (qualification) sur un second cluster : SI porte par 2 clusters.
      { suffix: 201, name: 'HOPSIIA', vm: 103 },
    ],
  },
  {
    base: 10000,
    code: 'DC3',
    dept: 'DSINS/HEBERGEMENT/DATACENTER DC3',
    clusters: [
      { suffix: 1, name: 'CL-DC3-PROD-01', platform: 'VMware vSphere 8.0', entry: '2022-03-30', update: '2026-10-16' },
    ],
    vms: [
      { suffix: 101, name: 'VM-DC3-SINS-01', os: 'Windows Server 2019', entry: '2022-08-22', update: '2026-10-04', cluster: 1 },
      { suffix: 102, name: 'VM-DC3-TEL-01', os: 'Windows Server 2019', entry: '2023-01-12', update: '2026-09-01', cluster: 1 },
    ],
    sis: [
      { suffix: 201, name: 'SIN-S', vm: 101 },
      { suffix: 202, name: 'Téléphonie IP', vm: 102 },
    ],
  },
];

// --- Agregation de tous les sites -----------------------------------------

const CLUSTERS = [];
const VMS = [];
const SIS = [];
const LINKS = {};

// Noms de SI references par au moins un site (pour creer les SI globaux).
const referencedSiNames = new Set();

SITES.forEach((def) => {
  const { clusters, vms, links, siNames } = buildSite(def);
  CLUSTERS.push(...clusters);
  VMS.push(...vms);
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

// Index global par ASSET_ID pour le detail et la construction des liens.
const BY_ID = new Map();
[...CLUSTERS, ...VMS, ...SIS].forEach((a) => BY_ID.set(a.ASSET_ID, a));

// --- API interne consommee par omegaClient en mode mock -------------------

/** Liste des records correspondant a un ARTICLE_MODEL (comparaison tolerante). */
export function mockListByArticleModel(articleModel) {
  const norm = String(articleModel).replace(/\u00A0/g, ' ').trim().toLowerCase();
  if (norm === 'cluster de virtualisation') return CLUSTERS;
  if (norm === 'serveur virtuel') return VMS;
  if (norm === 'application') return SIS;
  return [];
}

/** Detail d'un asset. Renvoie null si inconnu. */
export function mockGetAsset(assetId) {
  return BY_ID.get(String(assetId)) || null;
}

/** Configuration-item d'un asset (meme ID que l'asset). Renvoie null si inconnu. */
export function mockGetConfigurationItem(assetId) {
  return BY_ID.get(String(assetId)) || null;
}

/** Enregistrements item-links (format OMEGA) ou l'asset est le PARENT_CI. */
export function mockItemLinks(assetId) {
  const id = String(assetId);
  const childIds = LINKS[id] || [];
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

  return childIds.map((childId) => ({
    HREF: `mock://configuration-items/${childId}`,
    BLOCKING: '',
    CHILD_CI_ID: childId,
    PARENT_CI_ID: id,
    PARENT_HREF: `mock://configuration-items/${id}`,
    RELATION_TYPE_ID: '263',
    RELATION_TYPE: { REFERENCE_FR: 'FAIT TOURNER', REFERENCE_ID: '263' },
    PARENT_CI: summary(parent),
    CHILD_CI: summary(BY_ID.get(childId)),
    USER_CHILD_CI: {},
    USER_PARENT_CI: {},
  }));
}
