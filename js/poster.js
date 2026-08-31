import { addYears, daysBetween } from "./dates.js";

export const POSTER_WIDTH = 1414;
export const POSTER_HEIGHT = 1000;

const GRID_LEFT = 72;
const GRID_RIGHT = 72;
const GRID_TOP = 176;
const GRID_BOTTOM = 92;
const CELL_GAP = 0.65;

function appendSquare(paths, status, x, y, size) {
  paths[status] += `M${x.toFixed(2)} ${y.toFixed(2)}h${size.toFixed(2)}v${size.toFixed(2)}h-${size.toFixed(2)}Z`;
}

export function buildPosterGrid(birthDate, lifespan, today) {
  const lifeYears = Math.max(1, Math.trunc(lifespan));
  const total = Math.max(1, daysBetween(birthDate, addYears(birthDate, lifeYears)));
  const availableWidth = POSTER_WIDTH - GRID_LEFT - GRID_RIGHT;
  const availableHeight = POSTER_HEIGHT - GRID_TOP - GRID_BOTTOM;
  let layout = { columns: 1, rows: total, cell: 0 };

  for (let columns = 1; columns <= total; columns += 1) {
    const rows = Math.ceil(total / columns);
    const cell = Math.min(
      (availableWidth - CELL_GAP * (columns - 1)) / columns,
      (availableHeight - CELL_GAP * (rows - 1)) / rows
    );
    if (cell > layout.cell) layout = { columns, rows, cell };
  }

  const { columns, rows, cell } = layout;
  const gridWidth = columns * cell + (columns - 1) * CELL_GAP;
  const gridHeight = rows * cell + (rows - 1) * CELL_GAP;
  const offsetX = (POSTER_WIDTH - gridWidth) / 2;
  const offsetY = GRID_TOP + (availableHeight - gridHeight) / 2;
  const livedDays = Math.max(0, daysBetween(birthDate, today));
  const paths = { past: "", current: "", future: "", yearStart: "" };
  const yearStarts = new Set();

  for (let year = 0; year < lifeYears; year += 1) {
    yearStarts.add(daysBetween(birthDate, addYears(birthDate, year)));
  }

  for (let lifeDay = 0; lifeDay < total; lifeDay += 1) {
    const status = lifeDay < livedDays ? "past" : lifeDay === livedDays ? "current" : "future";
    const x = offsetX + (lifeDay % columns) * (cell + CELL_GAP);
    const y = offsetY + Math.floor(lifeDay / columns) * (cell + CELL_GAP);
    appendSquare(paths, status, x, y, cell);
    if (yearStarts.has(lifeDay)) appendSquare(paths, "yearStart", x, y, cell);
  }

  return { paths, rows, columns, cell, lived: Math.min(livedDays, total), total };
}

export function renderPoster(svg, birthDate, lifespan, today) {
  const { paths, lived, total, cell } = buildPosterGrid(birthDate, lifespan, today);
  svg.setAttribute("viewBox", `0 0 ${POSTER_WIDTH} ${POSTER_HEIGHT}`);
  svg.querySelector('[data-poster-path="past"]').setAttribute("d", paths.past);
  svg.querySelector('[data-poster-path="current"]').setAttribute("d", paths.current);
  svg.querySelector('[data-poster-path="future"]').setAttribute("d", paths.future);
  svg.querySelector('[data-poster-path="year-start"]').setAttribute("d", paths.yearStart);
  svg.querySelector("[data-poster-summary]").textContent = `${lived.toLocaleString("en")} OF ${total.toLocaleString("en")} DAYS`;
  return { lived, total, cell };
}
