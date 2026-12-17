export function parseThaiFileName(filename) {
  const temp = /^(\d{2})(\d{2})(\d{2})\.pdf$/i.exec(String(filename).trim());
  if (!temp) return null;

  const day = Number(temp[1]);
  const month = Number(temp[2]);
  const year = 2500 + Number(temp[3]) - 543;

  const date = new Date(Date.UTC(year, month - 1, day));
  const valid = 
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  if (!valid) return null;

  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function publishAtFor(issueDate, hhmm = process.env.PUBLISH_TIME || "05:00") {
  const [y, m, d] = issueDate.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh - 7, mm));
}

export function todayInBangkok(now = new Date()) {
  return new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}