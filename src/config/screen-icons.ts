// Sidebar icons per screen (Phosphor). Kept apart from ./screens.ts so the registry imports no component.
import type { Icon } from '@phosphor-icons/react';
import { CheckSquare, PaperPlaneTilt, Stamp, Book, CalendarBlank, ChartBar, Gear, GearSix, House, Path, Globe, Handshake, MapTrifold, Package, PlugsConnected, Scales, Truck, Warning, ClipboardText } from '@phosphor-icons/react/dist/ssr';
import type { ScreenId, Section } from './screens';

export const SCREEN_ICONS: Partial<Record<ScreenId, Icon>> = {
  home: House, tasks: CheckSquare, approvals: Stamp, myshipments: Truck, calendar: CalendarBlank, map: MapTrifold, requests: PaperPlaneTilt, shipments: Truck, shipment: Package, rfq: Scales,
  incidents: Warning, partners: Handshake, partner: Handshake, customs: ClipboardText, reports: ChartBar, admin: Gear,
  connectors: PlugsConnected, journal: Book,
};

/** Icon of each section in the one-level bar (Norma 3.4, COQUE.md § 2 quater). */
export const SECTION_ICONS: Record<Exclude<Section, 'base'>, Icon> = { shipping: Package, tracking: Path, network: Globe, admin: GearSix };
