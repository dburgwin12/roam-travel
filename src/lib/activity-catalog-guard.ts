/** Conservative structural preflight for user-supplied excursion PDFs/OCR.
 * It does not fetch providers, inspect private data, or choose an activity from
 * a multi-offering catalog. Call before the existing single-activity parser;
 * when selection is required, leave all imported details/photos unfilled and
 * ask for one activity page or pasted details. */
export type ActivitySelectionReason = 'catalog-table'|'multiple-offerings'|'mixed-columns';
export type ActivitySelection = { needsSelection:false } | { needsSelection:true; reason:ActivitySelectionReason };

const CATALOG_HEADER=/^(?:daily tours|private tours|day tours|excursions? price list|activities(?:\s*(?:&|and)\s*excursions)?\s+price list|tour catalogue|tour catalog|activity catalogue|activity catalog)$/i;
const PRICE_HEADER=/\bprice\s*per\s*person\b/i;
const MONEY=/(?:[A-Z]{3}\s*|(?:US|CA|AU|NZ)\$\s*|[$€£]\s*)\d+(?:[.,]\d+)*/gi;
const TABLE_HEADER=/^\s*(?:activity|tour(?:\s+name)?)\b\s*:?[^:]{0,60}\bduration\b[^:]{0,60}\b(?:price|person|USD|EUR|currency)\b/i;
const CONTAMINATED_TITLE=/^(?:activity|tour|experience|title)(?:\s+name)?\s*[:–—-]\s*.+\b(?:TERMS\s*(?:&|AND)\s*CONDITIONS|CANCELLATION POLICY|PRICE LIST|DEPARTURE TIMES|WHAT(?:'S| IS) INCLUDED)\b/i;

export function activityCatalogNeedsSelection(text:string):ActivitySelection {
  const lines=text.slice(0,32000).split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const tableHeaders=lines.filter(line=>PRICE_HEADER.test(line)&&
    /\b(?:type of tour|included|duration|min\.?|max\.?|activity|tour name)\b/i.test(line)&&
    !/(?:[A-Z]{3}\s*|[$€£]\s*)\d/.test(line));
  if(lines.some(line=>TABLE_HEADER.test(line))||tableHeaders.length>=2)
    return {needsSelection:true,reason:'catalog-table'};

  const hasCatalogHeader=lines.some(line=>CATALOG_HEADER.test(line));
  const multiPriceRows=lines.filter(line=>[...line.matchAll(MONEY)].length>=2&&
    [...line.matchAll(/\bper person\b/gi)].length>=2);
  const pluralHeaders=lines.filter(line=>CATALOG_HEADER.test(line)).length;
  if(hasCatalogHeader&&(multiPriceRows.length>0||pluralHeaders>=2||tableHeaders.length>0))
    return {needsSelection:true,reason:'multiple-offerings'};

  const explicitTitles=lines.map(line=>/^(?:activity|tour|experience)(?:\s+name)?\s*[:–—-]\s*(.+)$/i.exec(line)?.[1])
    .filter((title):title is string=>Boolean(title)).map(title=>title.toLowerCase().replace(/\s+/g,' ').trim());
  if(new Set(explicitTitles).size>1)return {needsSelection:true,reason:'multiple-offerings'};
  if(lines.some(line=>CONTAMINATED_TITLE.test(line)))return {needsSelection:true,reason:'mixed-columns'};
  return {needsSelection:false};
}

/** Remove only common OCR icon artifacts on a standalone recognized heading.
 * Images can read a visit marker as "[8] Price", "@® Meeting point" or
 * "X Duration". Other prose is untouched. Do not turn amount tiers into a
 * single price; the existing importer decides whether its price is explicit. */
export function normalizedActivityOcrLabels(text:string):string {
  return text.split(/\r?\n/).map(line=>{
    const match=/^\s*(?:\[[A-Za-z0-9]{1,3}\]|[@®©•●◦◆◇✓✔★☆]+|[Xx])\s+(Price(?: per person)?|Meeting point|Duration|Departure time|Location)\s*$/i.exec(line);
    return match?match[1]:line;
  }).join('\n');
}

/** Safely trim a labeled duration that shares a PDF/OCR row with recognized
 * neighboring fields. Preserve a simple duration; do not infer it from a
 * departure-arrival interval or a prose itinerary. */
export function cleanActivityDuration(value:string|undefined):string|undefined {
  if(!value)return undefined;
  const duration=value.trim().split(/\s*(?:[\/|·•–—-]\s*)?(?:departure|arrival|starts?|ends?|kayaking level|physical level|meeting point|price(?: per person)?|capacity|tour type|guide)\s*:\s*/i)[0].trim();
  if(!duration||duration.length>120)return undefined;
  const shape=/^(?:approximately\s+|approx\.?\s+|~\s*)?\d{1,3}(?:[.,]\d{1,2})?(?:\s*[-–—]\s*\d{1,3}(?:[.,]\d{1,2})?)?\s*(?:hours?|hrs?\.?|minutes?|mins?\.?|days?|weeks?|h|m)(?:\s+\d{1,3}\s*(?:minutes?|mins?\.?|m))?(?:\s*\([^:]{1,65}\))?\.?$/i;
  return shape.test(duration)?duration:undefined;
}
