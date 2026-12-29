import {
  faArrowRight,
  faArrowsRotate,
  faCheck,
  faChevronDown,
  faGear,
  faKey,
  faMagnifyingGlass,
  faPlus,
  faRightFromBracket,
  faShieldHalved,
  faTriangleExclamation,
  faGlobe,
  faXmark,
  faArrowLeft,
  faBan,
  faCircleExclamation,
  faFilter,
  faLock,
  faServer,
  faUsers,
  faWaveSquare,
} from '@fortawesome/free-solid-svg-icons';

import {
  faCircleQuestion,
  faCircleUser,
  faCopy,
  faEnvelope,
  faFileLines,
  faPenToSquare,
  faTrashCan,
} from '@fortawesome/free-regular-svg-icons';


export const ICONS = {
  // Navigation & Topbar
  profile: faCircleUser,
  passkey: faKey,
  totp: faArrowsRotate,
  activity: faFileLines,
  settings: faGear,
  contact: faEnvelope,
  help: faCircleQuestion,
  logout: faRightFromBracket,
  chevronDown: faChevronDown,
  search: faMagnifyingGlass,
  adminShield: faShieldHalved,
  arrowRight: faArrowRight,

  // Devices & Actions 
  add: faPlus,
  delete: faTrashCan,
  edit: faPenToSquare,
  copy: faCopy,

  // Status & Alerts
  check: faCheck,
  warning: faTriangleExclamation,
  globe: faGlobe,
  close: faXmark,
  users: faUsers,
  services: faServer,
  auditLog: faWaveSquare,
  recoveryRequest: faCircleExclamation,
  filter: faFilter,
  arrowLeft: faArrowLeft,
  ban: faBan,
  lock: faLock,
} as const;