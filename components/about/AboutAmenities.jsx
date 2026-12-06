
import styles from './AboutAmenities.module.css';
import ValueCard from '../values/ValueCard';

const createIcon = (paths) => `
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    ${paths}
  </svg>
`;

const amenities = [
  {
    id: 'landscaped-garden',
    title: 'Landscaped Garden',
    description:
      'Enjoy peaceful moments in landscaped gardens and green spaces close to home.',
    svg: createIcon(`
      <path d="M12 22v-7M5 15h14L12 3 5 15Z"/>
      <path d="M8 22h8"/>
    `),
  },
  {
    id: 'kids-play-area',
    title: 'Kids’ Play Area',
    description:
      'Dedicated play spaces with swings and recreational facilities for children.',
    svg: createIcon(`
      <path d="M3 21 8 3h8l5 18M6 10h12"/>
      <path d="M10 10v7m4-7v7M8 17h8v2H8z"/>
    `),
  },
  {
    id: 'swimming-pool',
    title: 'Swimming Pool',
    description:
      'Enjoy swimming and relaxation within the township.',
    svg: createIcon(`
      <path d="M2 18c3-4 5 4 10 0s7 4 10 0"/>
      <path d="M2 22c3-4 5 4 10 0s7 4 10 0"/>
      <path d="M7 14V4a2 2 0 0 1 4 0m4 10V4a2 2 0 0 1 4 0"/>
      <path d="M7 7h8M7 11h8"/>
    `),
  },
  {
    id: 'multipurpose-hall',
    title: 'Multipurpose Hall',
    description:
      'A community space for meetings, weddings and celebrations.',
    svg: createIcon(`
      <path d="M3 21V9l9-6 9 6v12H3Z"/>
      <path d="M9 21v-8h6v8M3 9h18"/>
    `),
  },
  {
    id: 'shopping-complex',
    title: 'Shopping Complex',
    description:
      'Convenient access to everyday household essentials.',
    svg: createIcon(`
      <path d="M4 8h16l1 13H3L4 8Z"/>
      <path d="M8 9V6a4 4 0 0 1 8 0v3"/>
    `),
  },
  {
    id: 'gated-community',
    title: 'Gated Community',
    description:
      'Boundary walls, fencing, guarded entrances and 24-hour security for residents.',
    svg: createIcon(`
      <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/>
      <path d="m9 12 2 2 4-4"/>
    `),
  },
  {
    id: 'vastu-compatible',
    title: 'Vastu Compatible',
    description:
      'Residential planning incorporates Vastu principles wherever possible.',
    svg: createIcon(`
      <circle cx="12" cy="12" r="9"/>
      <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>
      <path d="M12 1v2m0 18v2M1 12h2m18 0h2"/>
    `),
  },
  {
    id: 'water-supply',
    title: 'Water Supply',
    description:
      'Water supply through wells and rainwater harvesting to recharge natural sources.',
    svg: createIcon(`
      <path d="M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13Z"/>
      <path d="M8 15a4 4 0 0 0 4 4"/>
    `),
  },
  {
    id: 'power-backup',
    title: 'Power Backup',
    description:
      'Generator backup in common areas and inverter provisions for flats.',
    svg: createIcon(`
      <path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z"/>
    `),
  },
];

export default function AboutAmenities() {
  return (
    <section
      className={styles.section}
      id="township-amenities"
      aria-labelledby="amenities-heading"
    >
      <h2
        id="amenities-heading"
        className={styles.heading}
      >
        Township Amenities
      </h2>

      <p className={styles.disclaimer}>
        Amenities may vary by project, location and phase.
        Please confirm availability with the respective
        project team.
      </p>

      <div className={styles.grid}>
        {amenities.map((item, index) => (
          <ValueCard
            key={item.id}
            value={item}
            index={index}
          />
        ))}
      </div>
    </section>
  );
}
