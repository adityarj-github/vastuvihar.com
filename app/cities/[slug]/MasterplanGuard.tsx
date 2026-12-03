'use client';

import { useEffect, useRef, type ReactNode } from 'react';

const selector = 'img[src*="/masterplan/"], img[src*="%2Fmasterplan%2F"], img[srcset*="%2Fmasterplan%2F"], img[srcset*="/masterplan/"]';
const headingSelector = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
const planTitle = /\bmaster[\s-]*plan\b/i;
const fallback = /(?:the\s+plan\s+for\s+this\s+phase\s+has\s+not\s+been\s+uploaded\s+yet|coming\s*soon|comming\s*soon|not\s+available|not\s+uploaded)/i;

export default function MasterplanGuard({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const mark = (node: HTMLElement, hide: boolean) => {
      if (hide) node.setAttribute('data-vv-plan-hidden', 'true');
      else node.removeAttribute('data-vv-plan-hidden');
    };
    const scan = () => {
      const images = Array.from(root.querySelectorAll<HTMLImageElement>(selector));
      const isReady = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;
      const isFailed = (img: HTMLImageElement) => img.complete && img.naturalWidth === 0;
      // Never collapse a pending image: lazy loading requires layout.
      images.forEach(img => { if (img.loading === 'lazy') img.loading = 'eager'; });
      images.forEach(img => {
        img.dataset.vvPlanState = isReady(img) ? 'ready' : isFailed(img) ? 'failed' : 'pending';
      });
      const hidden = new Set<HTMLElement>();
      root.querySelectorAll<HTMLElement>(headingSelector).forEach(heading => {
        if (!planTitle.test(heading.textContent || '')) return;
        // Find the smallest dedicated block containing the heading and its plan.
        // Never climb into a container with unrelated headings.
        let section: HTMLElement | null = heading.parentElement;
        let dedicated: HTMLElement | null = null;
        while (section && section !== root) {
          const otherHeading = Array.from(section.querySelectorAll(headingSelector))
            .some(h => h !== heading && !planTitle.test(h.textContent || ''));
          if (otherHeading) break;
          const hasPlan = !!section.querySelector(selector);
          const hasFallback = fallback.test(section.textContent || '');
          if (hasPlan || hasFallback) { dedicated = section; break; }
          section = section.parentElement;
        }
        if (dedicated) {
          const plans = Array.from(dedicated.querySelectorAll<HTMLImageElement>(selector));
          if (plans.length ? plans.every(isFailed) : fallback.test(dedicated.textContent || '')) {
            hidden.add(dedicated);
          }
        } else if (!images.length || images.every(isFailed)) {
          hidden.add(heading);
        }
      });
      // Exact fallback text is safe to suppress even outside a heading block.
      root.querySelectorAll<HTMLElement>('p,span,div,strong').forEach(el => {
        if (el.children.length) return;
        const value = (el.textContent || '').trim();
        if (/^the\s+plan\s+for\s+this\s+phase\s+has\s+not\s+been\s+uploaded\s+yet[.!]?$/i.test(value) ||
            (planTitle.test(value) && fallback.test(value) && value.length < 150)) hidden.add(el);
      });
      root.querySelectorAll<HTMLElement>('[data-vv-plan-hidden]').forEach(el => {
        if (!hidden.has(el)) mark(el, false);
      });
      hidden.forEach(el => mark(el, true));
    };
    const observer = new MutationObserver(scan);
    observer.observe(root, { childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ['src', 'srcset'] });
    root.addEventListener('load', scan, true);
    root.addEventListener('error', scan, true);
    scan();
    return () => {
      observer.disconnect();
      root.removeEventListener('load', scan, true);
      root.removeEventListener('error', scan, true);
    };
  }, []);
  return (
    <div ref={ref} className="vv-masterplan-guard" style={{ display: 'contents' }}>
      <style>{`
        .vv-masterplan-guard :is(${selector}) { visibility: hidden; }
        .vv-masterplan-guard :is(${selector})[data-vv-plan-state="ready"] { visibility: visible; }
        .vv-masterplan-guard [data-vv-plan-hidden="true"] { display: none !important; }
      `}</style>
      {children}
    </div>
  );
}
