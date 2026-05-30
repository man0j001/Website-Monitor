import { diffLines, diffWords } from 'diff';
import type { PageResources, SeoResources } from '../capture/screenshot.js';

export interface ChangeDetail {
  type: 'added' | 'removed' | 'modified';
  description: string;
  oldValue?: string;
  newValue?: string;
}

export type CategoryKey =
  | '01_sitemap_status'
  | '02_sitemap_urls'
  | '03_robots_txt'
  | '04_meta_data'
  | '05_h1_tags'
  | '06_schema'
  | '07_internal_links'
  | '08_images'
  | '09_content_h2_to_p'
  | '10_header_footer';

export interface ChangeSummary {
  totalChanges: number;
  categories: Record<CategoryKey, ChangeDetail[]>;
}

export interface HtmlDiffChunk {
  type: 'added' | 'removed' | 'unchanged';
  value: string;
}

export interface HtmlComparisonResult {
  hasChanges: boolean;
  changeSummary: ChangeSummary;
}

function emptyCategories(): Record<CategoryKey, ChangeDetail[]> {
  return {
    '01_sitemap_status': [],
    '02_sitemap_urls': [],
    '03_robots_txt': [],
    '04_meta_data': [],
    '05_h1_tags': [],
    '06_schema': [],
    '07_internal_links': [],
    '08_images': [],
    '09_content_h2_to_p': [],
    '10_header_footer': [],
  };
}

function compareArrays(
  baseline: string[],
  current: string[],
  itemLabel: string,
): ChangeDetail[] {
  const changes: ChangeDetail[] = [];
  const baseSet = new Set(baseline);
  const currSet = new Set(current);

  for (const item of current) {
    if (!baseSet.has(item)) {
      changes.push({ type: 'added', description: `${itemLabel} added: ${item}`, newValue: item });
    }
  }
  for (const item of baseline) {
    if (!currSet.has(item)) {
      changes.push({ type: 'removed', description: `${itemLabel} removed: ${item}`, oldValue: item });
    }
  }

  return changes;
}

function compareImageArrays(
  baseline: Array<{ src: string; alt: string }>,
  current: Array<{ src: string; alt: string }>,
): ChangeDetail[] {
  const changes: ChangeDetail[] = [];
  const baseMap = new Map(baseline.map(i => [i.src, i.alt]));
  const currMap = new Map(current.map(i => [i.src, i.alt]));

  for (const [src, alt] of currMap) {
    const baseAlt = baseMap.get(src);
    if (baseAlt === undefined) {
      changes.push({ type: 'added', description: `Image added: ${src}${alt ? ` (alt: "${alt}")` : ''}`, newValue: src });
    } else if (baseAlt !== alt) {
      changes.push({ type: 'modified', description: `Image alt changed: ${src}`, oldValue: baseAlt, newValue: alt });
    }
  }
  for (const [src, alt] of baseMap) {
    if (!currMap.has(src)) {
      changes.push({ type: 'removed', description: `Image removed: ${src}${alt ? ` (alt: "${alt}")` : ''}`, oldValue: src });
    }
  }

  return changes;
}

function normalizeHtml(html: string): string {
  return html
    .replace(/\s(id|data-id|data-elementor-id|data-widget_type|data-element_type|data-settings|data-nonce|style)="[^"]*"/g, '') // strip dynamic attributes
    .replace(/\s(id|data-id|data-elementor-id|data-widget_type|data-element_type|data-settings|data-nonce|style)='[^']*'/g, '') // single-quoted
    .replace(/\s+/g, ' ')
    .trim();
}

// --- Category comparison functions ---

function compareSitemapStatus(baseSeo?: SeoResources, currSeo?: SeoResources): ChangeDetail[] {
  if (!baseSeo || !currSeo) return [];
  const changes: ChangeDetail[] = [];
  const base = baseSeo.sitemapStatus;
  const curr = currSeo.sitemapStatus;

  if (base.exists !== curr.exists) {
    changes.push({
      type: curr.exists ? 'added' : 'removed',
      description: curr.exists ? 'Sitemap.xml is now available' : 'Sitemap.xml is no longer available',
    });
  }
  if (base.statusCode !== curr.statusCode) {
    changes.push({
      type: 'modified',
      description: `Sitemap HTTP status changed: ${base.statusCode} → ${curr.statusCode}`,
      oldValue: String(base.statusCode),
      newValue: String(curr.statusCode),
    });
  }
  return changes;
}

function compareSitemapUrls(baseSeo?: SeoResources, currSeo?: SeoResources): ChangeDetail[] {
  if (!baseSeo || !currSeo) return [];
  return compareArrays(baseSeo.sitemapStatus.urls, currSeo.sitemapStatus.urls, 'Sitemap URL');
}

function compareRobotsTxt(baseSeo?: SeoResources, currSeo?: SeoResources): ChangeDetail[] {
  if (!baseSeo || !currSeo) return [];
  const changes: ChangeDetail[] = [];
  const base = baseSeo.robotsTxt;
  const curr = currSeo.robotsTxt;

  if (base.exists !== curr.exists) {
    changes.push({
      type: curr.exists ? 'added' : 'removed',
      description: curr.exists ? 'Robots.txt is now available' : 'Robots.txt is no longer available',
    });
  } else if (base.content !== curr.content) {
    changes.push({
      type: 'modified',
      description: 'Robots.txt content changed',
      oldValue: base.content.substring(0, 500),
      newValue: curr.content.substring(0, 500),
    });
  }
  return changes;
}

function compareMetaData(
  baseRes: PageResources,
  currRes: PageResources,
): ChangeDetail[] {
  const changes: ChangeDetail[] = [];

  // Title
  if (baseRes.title !== currRes.title) {
    changes.push({
      type: 'modified', description: 'Title changed',
      oldValue: baseRes.title, newValue: currRes.title,
    });
  }

  // Meta tags
  const baseMetaMap = new Map(baseRes.meta.map(m => [m.name, m.content]));
  const currMetaMap = new Map(currRes.meta.map(m => [m.name, m.content]));
  for (const [name, content] of currMetaMap) {
    const baseContent = baseMetaMap.get(name);
    if (baseContent === undefined) {
      changes.push({ type: 'added', description: `Meta "${name}" added`, newValue: content });
    } else if (baseContent !== content) {
      changes.push({ type: 'modified', description: `Meta "${name}" changed`, oldValue: baseContent, newValue: content });
    }
  }
  for (const [name] of baseMetaMap) {
    if (!currMetaMap.has(name)) {
      changes.push({ type: 'removed', description: `Meta "${name}" removed`, oldValue: baseMetaMap.get(name) });
    }
  }

  return changes;
}

function compareH1Tags(baseRes: PageResources, currRes: PageResources): ChangeDetail[] {
  const base = baseRes.h1Tags || [];
  const curr = currRes.h1Tags || [];
  return compareArrays(base, curr, 'H1 tag');
}

function compareSchema(baseRes: PageResources, currRes: PageResources): ChangeDetail[] {
  const base = (baseRes.schemaJsonLd || []).map(s => { try { return JSON.stringify(JSON.parse(s)); } catch { return s; } });
  const curr = (currRes.schemaJsonLd || []).map(s => { try { return JSON.stringify(JSON.parse(s)); } catch { return s; } });

  const changes: ChangeDetail[] = [];
  const baseSet = new Set(base);
  const currSet = new Set(curr);

  for (const item of curr) {
    if (!baseSet.has(item)) {
      const label = item.substring(0, 120);
      changes.push({ type: 'added', description: `Schema block added: ${label}...`, newValue: item.substring(0, 500) });
    }
  }
  for (const item of base) {
    if (!currSet.has(item)) {
      const label = item.substring(0, 120);
      changes.push({ type: 'removed', description: `Schema block removed: ${label}...`, oldValue: item.substring(0, 500) });
    }
  }

  return changes;
}

function compareInternalLinks(baseRes: PageResources, currRes: PageResources): ChangeDetail[] {
  const base = (baseRes.internalLinks || []).map(l => l.href);
  const curr = (currRes.internalLinks || []).map(l => l.href);
  return compareArrays(base, curr, 'Internal link');
}

function compareH2Content(baseRes: PageResources, currRes: PageResources): ChangeDetail[] {
  const changes: ChangeDetail[] = [];
  const base = baseRes.h2Content || [];
  const curr = currRes.h2Content || [];

  const baseMap = new Map(base.map(b => [b.h2, b.paragraphs.join('\n')]));
  const currMap = new Map(curr.map(c => [c.h2, c.paragraphs.join('\n')]));

  for (const [h2, paragraphs] of currMap) {
    const baseParagraphs = baseMap.get(h2);
    if (baseParagraphs === undefined) {
      changes.push({ type: 'added', description: `Section added: "${h2}"`, newValue: paragraphs.substring(0, 200) });
    } else if (baseParagraphs !== paragraphs) {
      changes.push({
        type: 'modified', description: `Section "${h2}" content changed`,
        oldValue: baseParagraphs.substring(0, 200), newValue: paragraphs.substring(0, 200),
      });
    }
  }
  for (const [h2] of baseMap) {
    if (!currMap.has(h2)) {
      changes.push({ type: 'removed', description: `Section removed: "${h2}"`, oldValue: baseMap.get(h2)?.substring(0, 200) });
    }
  }

  return changes;
}

function compareHeaderFooter(baseRes: PageResources, currRes: PageResources): ChangeDetail[] {
  const changes: ChangeDetail[] = [];
  const baseHeader = normalizeHtml(baseRes.headerHtml || '');
  const currHeader = normalizeHtml(currRes.headerHtml || '');
  const baseFooter = normalizeHtml(baseRes.footerHtml || '');
  const currFooter = normalizeHtml(currRes.footerHtml || '');

  if (baseHeader !== currHeader) {
    if (!baseHeader && currHeader) {
      changes.push({ type: 'added', description: 'Header section added' });
    } else if (baseHeader && !currHeader) {
      changes.push({ type: 'removed', description: 'Header section removed' });
    } else {
      changes.push({
        type: 'modified', description: 'Header content changed',
        oldValue: baseHeader.substring(0, 300), newValue: currHeader.substring(0, 300),
      });
    }
  }

  if (baseFooter !== currFooter) {
    if (!baseFooter && currFooter) {
      changes.push({ type: 'added', description: 'Footer section added' });
    } else if (baseFooter && !currFooter) {
      changes.push({ type: 'removed', description: 'Footer section removed' });
    } else {
      changes.push({
        type: 'modified', description: 'Footer content changed',
        oldValue: baseFooter.substring(0, 300), newValue: currFooter.substring(0, 300),
      });
    }
  }

  return changes;
}

// --- Main comparison function ---

export function compareHtml(
  currentHtml: string,
  baselineHtml: string,
  currentResources: PageResources,
  baselineResources: PageResources,
  currentText: string,
  baselineText: string,
  currentSeo?: SeoResources,
  baselineSeo?: SeoResources,
): HtmlComparisonResult {
  const categories = emptyCategories();

  categories['01_sitemap_status'] = compareSitemapStatus(baselineSeo, currentSeo);
  categories['02_sitemap_urls'] = compareSitemapUrls(baselineSeo, currentSeo);
  categories['03_robots_txt'] = compareRobotsTxt(baselineSeo, currentSeo);
  categories['04_meta_data'] = compareMetaData(baselineResources, currentResources);
  categories['05_h1_tags'] = compareH1Tags(baselineResources, currentResources);
  categories['06_schema'] = compareSchema(baselineResources, currentResources);
  categories['07_internal_links'] = compareInternalLinks(baselineResources, currentResources);
  categories['08_images'] = compareImageArrays(baselineResources.images, currentResources.images);
  categories['09_content_h2_to_p'] = compareH2Content(baselineResources, currentResources);
  categories['10_header_footer'] = compareHeaderFooter(baselineResources, currentResources);

  const totalChanges = Object.values(categories).reduce((sum, arr) => sum + arr.length, 0);

  return {
    hasChanges: totalChanges > 0,
    changeSummary: { totalChanges, categories },
  };
}

export function computeHtmlDiff(baselineHtml: string, currentHtml: string): HtmlDiffChunk[] {
  const diffs = diffLines(baselineHtml, currentHtml);
  return diffs.map(part => ({
    type: part.added ? 'added' as const : part.removed ? 'removed' as const : 'unchanged' as const,
    value: part.value,
  }));
}
