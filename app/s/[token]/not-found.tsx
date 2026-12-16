/** Einheitliche Antwort fuer jeden ungueltigen, abgelaufenen oder widerrufenen Link. */
export default function PublicShareNotFound() {
  return (
    <div className="space-y-2 py-10 text-center">
      <h1 className="text-2xl font-semibold">Link nicht gefunden</h1>
      <p className="text-muted-foreground">Dieser Link ist ungültig, abgelaufen oder wurde widerrufen.</p>
    </div>
  );
}
