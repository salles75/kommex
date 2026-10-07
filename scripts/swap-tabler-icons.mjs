import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('apps/web');
const map = {
  AlertCircle: 'IconAlertCircle',
  AlertTriangle: 'IconAlertTriangle',
  ArrowDownToLine: 'IconArrowBarToDown',
  ArrowLeft: 'IconArrowLeft',
  ArrowLeftRight: 'IconArrowsLeftRight',
  ArrowRight: 'IconArrowRight',
  BadgePercent: 'IconPercentage',
  Ban: 'IconBan',
  Barcode: 'IconBarcode',
  Boxes: 'IconBoxMultiple',
  Building2: 'IconBuilding',
  CheckCircle: 'IconCircleCheck',
  CheckCircle2: 'IconCircleCheck',
  ChevronDown: 'IconChevronDown',
  ChevronRight: 'IconChevronRight',
  CircleDot: 'IconCircleDot',
  CircleHelp: 'IconHelp',
  ClipboardCheck: 'IconClipboardCheck',
  Clock: 'IconClock',
  Clock3: 'IconClockHour3',
  Eye: 'IconEye',
  EyeOff: 'IconEyeOff',
  FileUp: 'IconFileUpload',
  Inbox: 'IconInbox',
  LayoutDashboard: 'IconLayoutDashboard',
  LoaderCircle: 'IconLoader2',
  LogOut: 'IconLogout',
  MapPin: 'IconMapPin',
  Menu: 'IconMenu2',
  Moon: 'IconMoon',
  Package: 'IconPackage',
  PackageCheck: 'IconPackageExport',
  Pencil: 'IconPencil',
  Plus: 'IconPlus',
  Printer: 'IconPrinter',
  Save: 'IconDeviceFloppy',
  ScrollText: 'IconNotes',
  Search: 'IconSearch',
  ShoppingBasket: 'IconBasket',
  ShoppingCart: 'IconShoppingCart',
  Store: 'IconBuildingStore',
  Sun: 'IconSun',
  Trash2: 'IconTrash',
  Truck: 'IconTruck',
  Undo2: 'IconArrowBackUp',
  Users: 'IconUsers',
  Wallet: 'IconWallet',
  WalletCards: 'IconCreditCard',
  Warehouse: 'IconBuildingWarehouse',
  X: 'IconX',
  XCircle: 'IconCircleX',
};

const keys = Object.keys(map).sort((a, b) => b.length - a.length);

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (entry.name.endsWith('.tsx')) files.push(full);
  }
  return files;
}

let changed = 0;
for (const file of walk(root)) {
  let source = fs.readFileSync(file, 'utf8');
  if (!source.includes("from 'lucide-react'")) continue;
  source = source.replace(/from 'lucide-react'/g, "from '@tabler/icons-react'");
  for (const key of keys) {
    source = source.replace(new RegExp(`\\b${key}\\b`, 'g'), map[key]);
  }
  fs.writeFileSync(file, source);
  changed += 1;
  console.log(path.relative(process.cwd(), file));
}
console.log(`updated ${changed} files`);
