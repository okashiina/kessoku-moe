import CoverflowCarousel from '@components/home/CoverflowCarousel';
import SectionHeading from '@components/home/SectionHeading';
import styles from '@styles/Home.module.css';
import type { DramaSummary } from '@utility/drama';

import { dramaMeta } from './DramaCard';

/** A titled, horizontally scrolling poster rail. Renders nothing when empty. */
const DramaRow: React.FC<{
  title: string;
  shows: DramaSummary[];
  href?: string;
}> = ({ title, shows, href }) => {
  if (shows.length === 0) return null;
  return (
    <section className={styles.section}>
      <SectionHeading title={title} href={href} />
      <CoverflowCarousel
        ariaLabel={`${title}, J-dramas`}
        slides={shows.map((show) => ({
          src: show.poster || '',
          alt: show.name,
          title: show.name,
          subtitle: dramaMeta(show),
          href: `/drama/${show.id}`,
        }))}
      />
    </section>
  );
};

export default DramaRow;
