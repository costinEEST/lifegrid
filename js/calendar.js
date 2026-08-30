import { addYears, daysBetween, parseIsoDate } from "./dates.js";

export function drawLifeGrid(canvas, birthDate, lifespan, today) {
  const endDate = addYears(birthDate, lifespan);
  const total = Math.max(1, daysBetween(birthDate, endDate));
  const lived = Math.max(0, Math.min(total, daysBetween(birthDate, today)));
  const mobile = canvas.clientWidth < 600;
  const columns = mobile ? 53 : 366;
  const rows = Math.ceil(total / columns);
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(300, canvas.clientWidth);
  const height = Math.max(300, canvas.clientHeight);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext("2d");
  context.scale(ratio, ratio);
  context.clearRect(0, 0, width, height);

  const gap = mobile ? 1.4 : 1;
  const cell = Math.min((width - gap * (columns - 1)) / columns, (height - gap * (rows - 1)) / rows);
  const gridWidth = columns * cell + (columns - 1) * gap;
  const offsetX = (width - gridWidth) / 2;
  const colors = getComputedStyle(document.documentElement);
  const past = colors.getPropertyValue("--ink");
  const current = colors.getPropertyValue("--accent");
  const future = colors.getPropertyValue("--future");

  for (let index = 0; index < total; index += 1) {
    const x = offsetX + (index % columns) * (cell + gap);
    const y = Math.floor(index / columns) * (cell + gap);
    context.fillStyle = index < lived ? past : index === lived ? current : future;
    context.fillRect(x, y, Math.max(1, cell), Math.max(1, cell));
  }
  return { lived, total };
}

export function isValidBirthDate(birthDate, today) {
  if (!birthDate) return false;
  const birth = parseIsoDate(birthDate);
  return Number.isFinite(birth.valueOf()) && birthDate <= today;
}
