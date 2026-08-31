import { addYears, daysBetween } from "./dates.js";

export const POSTER_COLUMNS = 366;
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
  const rows = Math.max(1, Math.trunc(lifespan));
  const availableWidth = POSTER_WIDTH - GRID_LEFT - GRID_RIGHT;
  const availableHeight = POSTER_HEIGHT - GRID_TOP - GRID_BOTTOM;
  const cell = Math.min(
    (availableWidth - CELL_GAP * (POSTER_COLUMNS - 1)) / POSTER_COLUMNS,
    (availableHeight - CELL_GAP * (rows - 1)) / rows
  );
  const gridWidth = POSTER_COLUMNS * cell + (POSTER_COLUMNS - 1) * CELL_GAP;
  const gridHeight = rows * cell + (rows - 1) * CELL_GAP;
  const offsetX = (POSTER_WIDTH - gridWidth) / 2;
  const offsetY = GRID_TOP + (availableHeight - gridHeight) / 2;
  const livedDays = Math.max(0, daysBetween(birthDate, today));
  const paths = { past: "", current: "", future: "" };
  let lifeDay = 0;
  let total = 0;

  for (let row = 0; row < rows; row += 1) {
    const yearStart = addYears(birthDate, row);
    const yearEnd = addYears(birthDate, row + 1);
    const daysInLifeYear = daysBetween(yearStart, yearEnd);
    total += daysInLifeYear;

    for (let column = 0; column < daysInLifeYear; column += 1) {
      const status = lifeDay < livedDays ? "past" : lifeDay === livedDays ? "current" : "future";
      const x = offsetX + column * (cell + CELL_GAP);
      const y = offsetY + row * (cell + CELL_GAP);
      appendSquare(paths, status, x, y, cell);
      lifeDay += 1;
    }
  }

  return { paths, rows, columns: POSTER_COLUMNS, lived: Math.min(livedDays, total), total };
}

export function renderPoster(svg, birthDate, lifespan, today) {
  const { paths, lived, total } = buildPosterGrid(birthDate, lifespan, today);
  svg.setAttribute("viewBox", `0 0 ${POSTER_WIDTH} ${POSTER_HEIGHT}`);
  svg.querySelector('[data-poster-path="past"]').setAttribute("d", paths.past);
  svg.querySelector('[data-poster-path="current"]').setAttribute("d", paths.current);
  svg.querySelector('[data-poster-path="future"]').setAttribute("d", paths.future);
  svg.querySelector("[data-poster-summary]").textContent = `${lived.toLocaleString("en")} OF ${total.toLocaleString("en")} DAYS`;
  return { lived, total };
}
