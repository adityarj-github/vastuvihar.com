import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageLayout from '@/components/PageLayout';
import { BreadcrumbJsonLd } from '@/components/JsonLd';
import styles from './price-list-detail.module.css';
import { createPageMetadata } from '@/lib/metadata';
import { getPublicPriceList } from '@/lib/priceLists';
import { homeUnit, unitAreas, detailColumns, orderedPriceColumns, shopModelHeading, type PriceListUnit, mergeFlatLuxury, specificationGrades, type PriceListProject } from '@/lib/priceListTypes';
import DownloadPriceListButton from './DownloadPriceListButton';

// Lists are edited in the admin panel, so each request reads the current version.
export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ slug: string }>;
};

/** The lowest home price in rupees, ignoring shops, parking and per-sq.ft. rates. */
function lowestHomePrice(project: PriceListProject) {
  const prices = [...(project.bungalows || []), ...(project.flats || []), ...(project.flatTables || []).flatMap((table) => table.units)]
    .flatMap((unit) => [unit.deluxePrice, unit.luxuryPrice])
    .filter((price): price is string => Boolean(price) && !String(price).includes('/Sq.'))
    .map((price) => Number(price.replace(/,/g, '')))
    .filter((price) => Number.isFinite(price) && price > 0);

  return prices.length ? Math.min(...prices) : null;
}

export function generateMetadata({ params }: PageProps) {
  return params.then(async ({ slug }) => {
    const project = (await getPublicPriceList(slug))?.project;
    if (!project) return { title: 'Price list not found' };

    const lowest = lowestHomePrice(project);
    // 100000 rupees = 1 lakh. Rounded to 2 places, so 9,50,000 reads as 9.5.
    const from = lowest ? `₹${Number((lowest / 100000).toFixed(2))} Lakh` : null;

    return createPageMetadata({
      title: from ? `${project.projectName} Price List: From ${from}` : `${project.projectName} Price List`,
      description: `${project.projectName} prices valid ${project.effectiveDate}${from ? `, from ${from}` : ''}. See unit areas, prices and charges, the payment schedule and specifications.`,
      path: `/price-list/${slug}/`,
    });
  });
}

function formatPrice(value?: string) {
  if (!value) return '—';
  if (!/^[0-9][0-9,.]*$/.test(value.trim())) return value;
  return `₹${value}`;
}

function DataTable({
  isShop = false,
  priceHeading,
  title,
  items,
}: {
  title: string;
  items: PriceListUnit[];
  isShop?: boolean;
  priceHeading?: string;
}) {
  if (!items?.length) return null;

  items = items.map(isShop ? unitAreas : homeUnit);
  const details = detailColumns(items);
  const hasSba = items.some(item => item.superBuiltUpArea);
  const hasModel = items.some((item) => item.model);
  const hasCarpet = items.some((item) => item.carpetArea);
  const hasBuiltUp = items.some((item) => item.builtUpArea);
  const hasLand = items.some((item) => item.landArea);
  const prices = orderedPriceColumns(items, undefined, priceHeading);

  return (
    <section className={styles.unitCard} data-shop={isShop ? "yes" : undefined}>
      <div className={styles.sectionTitleRow}>
        <h2 className={styles.headPrice}>{title}</h2>
        <span>{items.length.toString().padStart(2, '0')} options</span>
      </div>

      <div className={styles.tableShell}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Unit</th>
              {hasModel && <th scope="col">{isShop ? shopModelHeading(items, 'Model') : 'Model'}</th>}
              {hasCarpet && <th scope="col">Carpet Area</th>}
              {hasBuiltUp && <th scope="col">Built-up Area</th>}
              {hasSba && <th scope="col">S.B.A.</th>}
              {hasLand && <th scope="col">Land Area</th>}
              {details.map(field => <th scope="col" key={field.label}>{field.label}</th>)}
              {prices.map((field, i) => <th scope="col" key={i}>{field.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <tr key={`${item.name}-${index}`}>
                <th scope="row">{item.name}</th>
                {hasModel && <td>{item.model || '—'}</td>}
                {hasCarpet && (
                  <td>
                    {item.carpetArea ? (
                      <>
                        {item.carpetArea} {/^\s*[\d,.]+\s*$/.test(item.carpetArea) && <span className={styles.areaUnit}>sq.ft.</span>}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                )}
                {hasBuiltUp && (
                  <td>
                    {item.builtUpArea ? (
                      <>
                        {item.builtUpArea} {/^\s*[\d,.]+\s*$/.test(item.builtUpArea) && <span className={styles.areaUnit}>sq.ft.</span>}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                )}
                {hasSba && <td>{item.superBuiltUpArea || '—'} {item.superBuiltUpArea && /^[\d,.]+$/.test(item.superBuiltUpArea) && <span className={styles.areaUnit}>sq.ft.</span>}</td>}
                {hasLand && (
                  <td>
                    {item.landArea ? (
                      <>
                        {item.landArea} {/^\s*[\d,.]+\s*$/.test(item.landArea) && <span className={styles.areaUnit}>sq.ft.</span>}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                )}
                {details.map(field => <td key={field.label}>{field.get(item) || '—'}</td>)}
                {prices.map((field, i) => (
                  <td className={styles.priceCell} key={i}>{formatPrice(field.get(item))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default async function PriceListDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const found = await getPublicPriceList(slug);

  if (!found) notFound();
  const { project, pdfTemplate } = found;

  const unitTables = [
    project.bungalows?.length ? <DataTable key="bungalows" title="Bungalows" items={project.bungalows} /> : null,
    project.flats?.length ? <DataTable key="flats" title="Flats" items={project.flats} priceHeading={project.flatPriceHeading} /> : null,
    ...(project.flatTables || [])
      .filter((table) => table.units?.length)
      .map((table, index) => (
        <DataTable key={`flat-table-${index}`} title={table.title || 'Flats'} items={table.units} priceHeading={table.priceHeading} />
      )),
    project.shops?.length ? <DataTable isShop key="shops" title="Shops" items={project.shops} /> : null,
    project.parking?.length ? (
      <section key="parking" className={styles.unitCard}>
        <div className={styles.sectionTitleRow}>
          <h2 className={styles.headPrice}>Parking</h2>
          <span>{project.parking.length.toString().padStart(2, '0')} options</span>
        </div>
        <div className={styles.tableShell}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Size</th>
                <th scope="col">Price</th>
              </tr>
            </thead>
            <tbody>
              {project.parking.map((item, index) => (
                <tr key={`${item.name}-${index}`}>
                  <th scope="row">{item.name}</th>
                  <td>{item.size || '—'}</td>
                  <td className={styles.priceCell}>{formatPrice(item.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    ) : null,
  ].filter(Boolean);

  const specs = mergeFlatLuxury(project.specifications || []);
  const grades = specificationGrades(specs);
  const specMid = Math.ceil(specs.length / 2);
  const specColumns = !grades.length ? [] : specs.length > 1 && grades.length < 3 ? [specs.slice(0, specMid), specs.slice(specMid)] : specs.length ? [specs] : [];

  return (
    <PageLayout route="price-list-detail">
      <main className={styles.page}>
        <section className={styles.hero}>
          <div className={styles.heroInner}>
            <h1>{project.projectName}</h1>
            <span className={styles.date}>Effective: {project.effectiveDate}</span>

            <div className={styles.heroBottom}>
              <nav className={styles.breadcrumbs} aria-label="Breadcrumb">
                <Link href="/">Home</Link>
                <span aria-hidden="true" />
                <Link href="/price-list">Price List</Link>
                <span aria-hidden="true" />
                <strong>{project.projectName}</strong>
              </nav>
            </div>
          </div>
          <div className={styles.heroCurve} />
        </section>

        <section className={styles.projectIntro}>
          <div className={styles.container}>
            <div className={styles.contactGrid}>
              <div className={styles.infoItem}><span>Office</span><strong>{project.officeAddress}</strong></div>
              <div className={styles.infoItem}><span>Site</span><strong>{project.siteAddress}</strong></div>
              <div className={styles.infoItem}><span>Phone</span><strong>{project.contactPhones}</strong></div>
              <div className={styles.infoItem}>
                <span>Email</span>
                {project.email ? <a href={`mailto:${project.email}`}>{project.email}</a> : <strong>—</strong>}
              </div>
            </div>

            <div className={styles.introActions}>
              <DownloadPriceListButton project={project} template={pdfTemplate} className={styles.downloadButton} />
              <a className={styles.callButton} href={`tel:${project.contactPhones.split(/[\/,]/)[0].trim()}`}>Call project team</a>
              {project.email ? <a className={styles.emailButton} href={`mailto:${project.email}`}>Send email</a> : null}
            </div>
          </div>
        </section>

        <div className={styles.container}>
          {unitTables.length ? (
            <div className={`${styles.unitGrid} ${unitTables.length === 1 ? styles.unitGridSingle : ''}`}>
              {unitTables}
            </div>
          ) : null}

          <section className={styles.paymentSection}>
            <div className={styles.sectionTitleRow}>
              <h2 className={styles.headPrice}>Payment schedule</h2>
            </div>

            <div className={styles.scheduleGrid}>
              {project.paymentSchedules.map((schedule, index) => (
                <article className={styles.scheduleCard} key={`${schedule.title}-${index}`}>
                  <div className={styles.scheduleNumber}>{(index + 1).toString().padStart(2, '0')}</div>
                  <h3>{schedule.title}</h3>
                  <ol>
                    {schedule.steps.map((step, stepIndex) => (
                      <li key={`${step}-${stepIndex}`}>
                        <span>{(stepIndex + 1).toString().padStart(2, '0')}</span>
                        <p>{step.replace(/^\(\d+\)\s*/, '')}</p>
                      </li>
                    ))}
                  </ol>
                </article>
              ))}
            </div>
          </section>

          {specColumns.length || (specs.length && project.specificationNote) ? (
            <section className={styles.dataSection}>
              <div className={styles.sectionTitleRow}>
                <h2 className={styles.headPrice}>Specifications</h2>
              </div>

              <div className={`${styles.specGrid} ${specColumns.length === 1 ? styles.specGridSingle : ''}`}>
                {specColumns.map((rows, colIndex) => (
                  <div className={styles.tableShell} style={{overflowX: "auto"}} key={`spec-col-${colIndex}`}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th scope="col">Particular</th>
                          {grades.map(g => <th key={g.key} scope="col">{g.label}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((item, index) => (
                          <tr key={`${item.particular}-${colIndex}-${index}`}>
                            <th scope="row">{item.particular}</th>
                            {grades.map(g => <td key={g.key}>{item[g.key]?.trim() || '—'}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>

              {project.specificationNote ? <p className={styles.specNote}>{project.specificationNote}</p> : null}
            </section>
          ) : null}

          {project.shopSpecifications?.length ? (
            <section className={styles.dataSection}>
              <div className={styles.sectionTitleRow}>
                <h2 className={styles.headPrice}>Shop specifications</h2>
              </div>

              <div className={styles.tableShell}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Particular</th>
                      <th scope="col">Specification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {project.shopSpecifications.map((item, index) => (
                      <tr key={`${item.particular}-${index}`}>
                        <th scope="row">{item.particular}</th>
                        <td>{item.deluxe || item.luxury || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          <section className={styles.notesSection}>
            <div className={styles.notesCard}>
              <h2>Notes & terms</h2>

              <div className={styles.notesList}>
                {project.notes.map((note, index) => (
                  <div className={styles.noteItem} key={`${note}-${index}`}>
                    <span>{(index + 1).toString().padStart(2, '0')}</span>
                    <p>{note.replace(/^\(?\(?\d+\)?\s*/, '')}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      </main>
      <BreadcrumbJsonLd items={[{ name: 'Price List', path: '/price-list/' }, { name: project.projectName }]} />
    </PageLayout>
  );
}