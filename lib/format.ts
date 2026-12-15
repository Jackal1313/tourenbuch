/** Zahlenformate fuer die Anzeige (deutsch). Rein. */
const nf1 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });

export const formatKm = (m: number | null | undefined) => (m == null ? "" : `${nf1.format(m / 1000)} km`);
export const formatMeters = (m: number | null | undefined) => (m == null ? "" : `${nf0.format(m)} m`);
export const formatNumber1 = (n: number | null | undefined) => (n == null ? "" : nf1.format(n));
export const formatTemp = (t: number | null | undefined) => (t == null ? "" : `${nf1.format(t)} °C`);
