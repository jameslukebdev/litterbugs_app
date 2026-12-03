import { cleanupSize, needsTruck } from '@litterbugs/report-contract';
import { IoPersonOutline, IoPeopleOutline, IoPeople, IoTimeOutline, IoBagHandleOutline, IoCarOutline } from 'react-icons/io5';
import styles from './cleanup-size.module.css';

type Size = ReturnType<typeof cleanupSize>;
const icons = { 'person-outline': IoPersonOutline, 'people-outline': IoPeopleOutline, people: IoPeople };
export function SizeIcon({ size }: { size: Size }) {
  const Icon = icons[size.icon];
  return <Icon aria-hidden="true" />;
}

export function TruckTag({ items }: { items?: string[] }) {
  return <span className={styles.truck}><IoCarOutline aria-hidden="true" />{items?.length ? items.join(' · ') + ' · ' : ''}Truck</span>;
}

export function SizeFacts({ size, compact = false }: { size: Size; compact?: boolean }) {
  if (!compact) return <span className={styles.tiles}>
    <span title={size.range}><IoTimeOutline aria-hidden="true" /><b>{size.time}</b></span>
    <span><SizeIcon size={size} /><b>{size.people}</b><small>{size.people === '1' ? 'person' : 'people'}</small></span>
    <span><IoBagHandleOutline aria-hidden="true" /><b>{size.bags}</b><small>bags</small></span>
  </span>;
  return <span className={styles.inlineFacts}>
    <span title={size.range}><IoTimeOutline aria-hidden="true" />{size.time}</span>
    <span><SizeIcon size={size} />{size.people}</span>
    <span><IoBagHandleOutline aria-hidden="true" />{size.bags} bags</span>
  </span>;
}

export function CleanupSizePanel({ severity, litterTypes }: { severity?: string | null; litterTypes?: string[] | null }) {
  const size = cleanupSize(severity);
  return <section className={styles.panel} data-size={size.level} aria-label="What to expect">
    <div className={styles.top}><strong><SizeIcon size={size} />{size.name}</strong>{needsTruck({ litter_types: litterTypes }) && <TruckTag />}</div>
    <SizeFacts size={size} />
  </section>;
}
