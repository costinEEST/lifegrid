import { addDays, addYears, daysBetween, parseIsoDate } from "./dates.js";

export function buildLifeGridGeometry({ birthDate, lifespan, today, width, height, mobile = false }) {
  const endDate = addYears(birthDate, lifespan);
  const total = Math.max(1, daysBetween(birthDate, endDate));
  const lived = Math.max(0, Math.min(total, daysBetween(birthDate, today)));
  const columns = mobile ? 53 : 366;
  const rows = Math.ceil(total / columns);
  const gap = mobile ? 0.35 : 1;
  const cell = Math.min((width - gap * (columns - 1)) / columns, (height - gap * (rows - 1)) / rows);
  const gridWidth = columns * cell + (columns - 1) * gap;
  const gridHeight = rows * cell + (rows - 1) * gap;
  return {
    birthDate,
    cell,
    columns,
    gap,
    gridHeight,
    gridWidth,
    height,
    lived,
    offsetX: (width - gridWidth) / 2,
    offsetY: (height - gridHeight) / 2,
    rows,
    total,
    width
  };
}

export function dayIndexAtPoint(geometry, x, y) {
  if (!geometry || x < geometry.offsetX || y < geometry.offsetY) return -1;
  const stride = geometry.cell + geometry.gap;
  const column = Math.floor((x - geometry.offsetX) / stride);
  const row = Math.floor((y - geometry.offsetY) / stride);
  if (column < 0 || column >= geometry.columns || row < 0 || row >= geometry.rows) return -1;
  const withinX = (x - geometry.offsetX) - column * stride;
  const withinY = (y - geometry.offsetY) - row * stride;
  if (withinX > geometry.cell || withinY > geometry.cell) return -1;
  const index = row * geometry.columns + column;
  return index < geometry.total ? index : -1;
}

export function dateForDayIndex(geometry, index) {
  if (!geometry || !Number.isInteger(index) || index < 0 || index >= geometry.total) return null;
  return addDays(geometry.birthDate, index);
}

export function pointForDayIndex(geometry, index) {
  if (!geometry || index < 0 || index >= geometry.total) return null;
  const stride = geometry.cell + geometry.gap;
  return {
    x: geometry.offsetX + (index % geometry.columns) * stride + geometry.cell / 2,
    y: geometry.offsetY + Math.floor(index / geometry.columns) * stride + geometry.cell / 2
  };
}

export function drawLifeGrid(canvas, birthDate, lifespan, today, { entryDates = new Set(), selectedIndex = -1 } = {}) {
  const mobile = canvas.clientWidth < 600;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(300, canvas.clientWidth);
  const height = Math.max(300, canvas.clientHeight);
  const geometry = buildLifeGridGeometry({ birthDate, lifespan, today, width, height, mobile });
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext("2d");
  context.scale(ratio, ratio);
  context.clearRect(0, 0, width, height);

  const colors = getComputedStyle(document.documentElement);
  const past = colors.getPropertyValue("--ink");
  const current = colors.getPropertyValue("--accent");
  const future = colors.getPropertyValue("--future");
  const journal = colors.getPropertyValue("--journal");
  const entryIndexes = new Set([...entryDates]
    .map(date => daysBetween(birthDate, date))
    .filter(index => index >= 0 && index < geometry.total));

  for (let index = 0; index < geometry.total; index += 1) {
    const x = geometry.offsetX + (index % geometry.columns) * (geometry.cell + geometry.gap);
    const y = geometry.offsetY + Math.floor(index / geometry.columns) * (geometry.cell + geometry.gap);
    context.fillStyle = index === geometry.lived
      ? current
      : entryIndexes.has(index)
        ? journal
        : index < geometry.lived ? past : future;
    context.fillRect(x, y, Math.max(1, geometry.cell), Math.max(1, geometry.cell));
    if (index === selectedIndex) {
      context.strokeStyle = current;
      context.lineWidth = 2;
      context.strokeRect(x - 1, y - 1, Math.max(2, geometry.cell + 2), Math.max(2, geometry.cell + 2));
    }
  }
  return geometry;
}

export function isValidBirthDate(birthDate, today) {
  if (!birthDate) return false;
  const birth = parseIsoDate(birthDate);
  return Number.isFinite(birth.valueOf()) && birthDate <= today;
}
