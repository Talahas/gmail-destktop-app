// CSS, das Postfach in Gmail einfügt. Die Regeln greifen nur, solange Postfach über
// Attribute am <html>-Element signalisiert, dass es gerade etwas umwandelt bzw. ausfüllt.
module.exports = [
  // Gmail-Menüs unsichtbar halten, solange Postfach sie in native Menüs umwandelt
  'html[data-postfach-expect] [role="menu"]:not([data-postfach-keep])',
  '{ opacity: 0 !important; pointer-events: none !important; transition: none !important; }',
  // neues Entwurfsfenster unsichtbar, solange Postfach es aus einem E-Mail-Link ausfüllt
  'html[data-postfach-composing] :is([role="dialog"], .AD):has(input[name="subjectbox"]):not([data-postfach-keep-compose])',
  '{ opacity: 0 !important; transition: none !important; }',
  // Adressvorschläge beim automatischen Eintragen des Empfängers.
  // Achtung: In Gmail steckt das „An“-Feld selbst in einem role="listbox" (Empfänger-Chips).
  // Nur Listen ohne Eingabefeld ausblenden – sonst lässt sich das Feld nicht anklicken.
  'html[data-postfach-composing] [role="listbox"]:not(:has(input)):not([aria-multiselectable="true"])',
  '{ visibility: hidden !important; }',
].join(' ');
