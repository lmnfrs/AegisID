import {
  faArrowRight,
  faArrowsRotate,
  faCheck,
  faChevronDown,
  faGear,
  faHourglassHalf,
  faKey,
  faLaptop,
  faMagnifyingGlass,
  faMobileScreen,
  faPlus,
  faRightFromBracket,
  faShieldHalved,
  faTriangleExclamation,
  faCircleCheck,
  faGlobe,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import {
  faCalendar,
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
  laptop: faLaptop,
  mobile: faMobileScreen,
  add: faPlus,
  delete: faTrashCan,
  edit: faPenToSquare,
  copy: faCopy,
  calendar: faCalendar,

  // Status & Alerts
  check: faCheck,
  warning: faTriangleExclamation,
  expired: faHourglassHalf,

  verified: faCircleCheck,
  globe: faGlobe,
  close: faXmark,
} as const;