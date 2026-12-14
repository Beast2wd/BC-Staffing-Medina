import { LayoutGrid, Flame, Truck, GraduationCap, Map, FolderOpen, ShieldCheck, Radio, Stethoscope, Users, ClipboardCheck, Building2, Wrench, BarChart3, CalendarDays, Boxes } from 'lucide-react';

export const MODULE_ICONS = {
  'layout-grid': LayoutGrid, flame: Flame, truck: Truck, 'graduation-cap': GraduationCap, map: Map,
  'folder-open': FolderOpen, 'shield-check': ShieldCheck, radio: Radio, stethoscope: Stethoscope, users: Users,
  'clipboard-check': ClipboardCheck, building: Building2, wrench: Wrench, chart: BarChart3, calendar: CalendarDays, boxes: Boxes,
};
export const moduleIcon = (k) => MODULE_ICONS[k] || LayoutGrid;
