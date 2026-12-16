export function toCSV(rows) {
  if (!rows.length) return "";
  const columns = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const safeValue = value => {
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    const text = typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "");
    return /^[\t\r\n ]*[=+\-@]/.test(text) ? `'${text}` : text;
  };
  const quote = value => `"${safeValue(value).replaceAll('"', '""')}"`;
  return [columns.map(quote).join(","), ...rows.map(row => columns.map(column => quote(row[column])).join(","))].join("\r\n");
}

export function downloadCSV(filename, rows) {
  const blob = new Blob(["\ufeff", toCSV(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
