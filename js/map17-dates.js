// Map17: date presentation and date-only search. Raw dates remain unchanged.
function map17DateParts(value) {
  const m = String(value ?? '').trim().match(/^(\d{1,2})([.\/-])(\d{1,2})\2(\d{4}|\d{2})$/);
  if (!m) return null;
  const day = Number(m[1]), month = Number(m[3]);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return {day, month, year: m[4]};
}
function map17DisplayDate(value) {
  const p = map17DateParts(value);
  return p ? `${p.day}.${p.month}.${p.year.slice(-2)}` : String(value ?? '');
}
function map17ItemDate(item) {
  const html = String(item.rawDescriptionHtml ?? '');
  const m = html.match(/<b>\s*(?:תאריך|date)\s*:\s*<\/b>\s*([^<]*)/i);
  if (m) return m[1].trim();
  const props = item.props || {};
  return props.TheDate ?? props.Date ?? props.date ?? props['תאריך'] ?? '';
}
function map17DateMatches(query, value) {
  const q = map17DateParts(query), p = map17DateParts(value);
  if (!q || !p || q.day !== p.day || q.month !== p.month) return false;
  return q.year.length === 4 ? q.year === p.year : q.year === p.year.slice(-2);
}
// Loaded after the existing shared helpers, before main.js.
if (typeof formatPopupDate === 'function') formatPopupDate = map17DisplayDate;
if (typeof getLayerItemFields === 'function') {
  const map17OriginalFields = getLayerItemFields;
  window.getLayerItemFields = function(item) {
    const fields = map17OriginalFields(item);
    const date = map17ItemDate(item);
    if (map17DateParts(date)) fields.date = map17DisplayDate(date);
    return fields;
  };
}
if (typeof renderPlacesTable === 'function') {
  const map17OriginalTable = renderPlacesTable;
  renderPlacesTable = function() {
    map17OriginalTable();
    document.querySelectorAll('#placesTableBody tr td:first-child').forEach(cell => {
      cell.textContent = map17DisplayDate(cell.textContent);
    });
  };
}
function map17SearchLines(item) {
  const date = map17ItemDate(item);
  const display = map17DisplayDate(date);
  const lines = extractSearchLines(item.name, item.descriptionText);
  return lines.map(line => date && map17DateParts(date) ? line.replace(date, display) : line);
}
