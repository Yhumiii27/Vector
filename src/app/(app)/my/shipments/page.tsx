// My shipments (Norma 2.4, COQUE.md § 2 bis.3: the business entry « Mes expéditions »): the shipments the viewer coordinates or
// that carry one of their requests (`isMyShipment`), in progress first, with their next step, ETA and delay — computed on
// display from the shipping data, never stored. `?filter=all` adds the delivered, closed and cancelled ones.
import Link from 'next/link';
import { PageHeader } from '@/components/app/shell/page-header';
import { SectionCard } from '@/components/app/SectionCard';
import { EmptyState } from '@/components/app/EmptyState';
import { Segmented } from '@norma/charte/ds/Segmented';
import { Table, Td, Th } from '@norma/charte/ds/Table';
import { isOpenState, TRANSITION_LABEL } from '@/domain/shipment-state';
import { MODE_LABEL, type Mode, type ShipmentState } from '@/domain/vocab';
import { LateTag, ShipmentTag } from '@/features/shipping/tags';
import { isMyShipment, routeOf } from '@/features/shipping/view-helpers';
import s from '@/features/shipping/pages.module.css';
import { fmtDate } from '@/lib/format';
import { businessToday } from '@/server/clock';
import { loadWorld } from '@/server/dal/world';
import { getI18n, getViewer } from '@/server/session';

type SP = Record<string, string | string[] | undefined>;

export default async function MyShipmentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [{ t, lang }, viewer, today, sp] = await Promise.all([getI18n(), getViewer(), businessToday(), searchParams]);
  const w = await loadWorld(viewer, today);
  const mine = w.shipments.filter((v) => isMyShipment(v, viewer.userId)).sort((a, b) => (a.s.etd ?? '9999').localeCompare(b.s.etd ?? '9999') || a.s.ref.localeCompare(b.s.ref));
  const inProgress = (v: (typeof mine)[number]) => isOpenState(v.s.state as ShipmentState) || v.s.state === 'draft';
  const active = mine.filter(inProgress);
  const filter = sp.filter === 'all' ? 'all' : 'active';
  const list = filter === 'all' ? mine : active;
  return (
    <>
      <PageHeader
        screen="myshipments"
        crumbs={['Shipments']}
        toolbar={
          <div className={s.toolbar}>
            <Segmented value={filter} options={[
              { value: 'active', label: t('In progress and drafts'), count: active.length, href: '/my/shipments' },
              { value: 'all', label: t('All'), count: mine.length, href: '/my/shipments?filter=all' },
            ]} />
          </div>
        }
      />
      <SectionCard hint={t('Shipments you coordinate or that carry one of your requests')}>
        {list.length ? (
          <Table>
            <thead><tr><Th>{t('Shipment')}</Th><Th>{t('Route')}</Th><Th>{t('Mode')}</Th><Th>{t('State')}</Th><Th>{t('Next step')}</Th><Th>{t('ETD')}</Th><Th>{t('Current ETA')}</Th><Th>{t('Documents')}</Th></tr></thead>
            <tbody>
              {list.map((v) => (
                <tr key={v.s.id}>
                  <Td><Link href={`/shipments/${v.s.ref}`} className={s.ref}>{v.s.ref}</Link><div className={s.muted}>{v.s.title}</div></Td>
                  <Td>{routeOf(v)}</Td>
                  <Td nowrap>{t(MODE_LABEL[v.s.mode as Mode])}</Td>
                  <Td nowrap><ShipmentTag state={v.s.state} t={t} /> <LateTag days={v.late.forecastDays && v.late.atRisk ? v.late.forecastDays : null} t={t} /></Td>
                  <Td nowrap>{v.next ? t(TRANSITION_LABEL[v.next]) : '—'}</Td>
                  <Td nowrap>{fmtDate(v.s.atd ?? v.s.etd, lang)}</Td>
                  <Td nowrap>{fmtDate(v.s.ata ?? v.late.eta, lang)}</Td>
                  <Td nowrap>{v.missingDocs ? `${v.missingDocs} ${t('missing')}` : t('Complete')}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : <EmptyState>{t('You follow no shipment')}</EmptyState>}
      </SectionCard>
    </>
  );
}
