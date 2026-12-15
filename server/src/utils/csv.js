export function escapeCsvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[\t\r\n ]*[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

export function toCsvRow(values) {
  return `${values.map(escapeCsvCell).join(",")}\r\n`;
}
